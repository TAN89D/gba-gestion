import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../worker.js';
import { newPayments } from '../server/team.js';
import { demoCompany } from '../src/demoData.js';
import { receiptPdf, statementPdf } from '../src/payslip.js';
import { viewFor } from '../src/permissions.js';

// Chaque paiement prévient l'ouvrier payé (cloche + téléphone) ; reçu et relevé en PDF.
const MIGRATIONS = ['0001_workspace.sql', '0002_team.sql', '0003_entries.sql', '0004_requests.sql', '0005_presence.sql', '0006_companies.sql', '0007_limits.sql', '0008_push.sql', '0009_audit.sql', '0010_abonnement.sql', '0011_avis_paiement.sql'];
function makeEnv() {
  const db = new DatabaseSync(':memory:');
  for (const f of MIGRATIONS) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  const wrap = (sql, args = []) => ({
    bind: (...a) => wrap(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  });
  return { db, DB: { prepare: (sql) => wrap(sql) }, BACKUP_TOKEN: 'cle-de-test-avec-plus-de-trente-deux-caracteres', ASSETS: { fetch: async () => new Response('page') }, SIGNUP: '1' };
}
async function raw(env, method, path, body, cookie) {
  const headers = new Headers();
  if (cookie) headers.set('Cookie', cookie);
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  return worker.fetch(new Request('https://sobara.example' + path, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }), env);
}
const cookieOf = (res) => res.headers.getSetCookie()[0].split(';')[0];
const FCM = (k) => 'https://fcm.googleapis.com/fcm/send/' + k;

test('nouveaux paiements : seulement ceux qui n’existaient pas, jamais au premier envoi', () => {
  const s = demoCompany(new Date('2026-11-06T09:00:00Z'));
  const after = { ...s, teamPayments: [...s.teamPayments, { id: 'tp-new', taskId: 't-seydou', employeeId: 'e-seydou', amount: 300000 }] };
  assert.deepEqual(newPayments(s, after).map((p) => p.id), ['tp-new']);
  assert.deepEqual(newPayments(null, after), []);
  assert.deepEqual(newPayments(s, s), []);
});

test('payer un ouvrier prévient son téléphone et sa cloche, pas ceux des autres', async () => {
  const env = makeEnv();
  const res = await raw(env, 'POST', '/api/companies', { company: 'Avis BTP', name: 'Patron', pin: '2468' });
  const boss = cookieOf(res); const { user } = await res.json();
  env.db.prepare("UPDATE companies SET paid_until='2099-01-01' WHERE id=?").run(user.companyId);
  const data = demoCompany(new Date('2026-11-06T09:00:00Z'));
  assert.equal((await raw(env, 'PUT', '/api/workspace', { revision: 1, data, companyId: user.companyId }, boss)).status, 200);
  const account = async (name, employeeId, pin) => {
    const made = await (await raw(env, 'POST', '/api/users', { name, role: 'ouvrier', employeeId }, boss)).json();
    const inv = await (await raw(env, 'POST', `/api/users/${made.user.id}/invite`, undefined, boss)).json();
    return cookieOf(await raw(env, 'POST', '/api/auth/invite/redeem', { token: inv.token, pin }));
  };
  const seydou = await account('Seydou Sangaré', 'e-seydou', '1357');
  const moussa = await account('Moussa Diarra', 'e-moussa', '9753');
  for (const [c, k] of [[seydou, 's'], [moussa, 'm']]) assert.equal((await raw(env, 'POST', '/api/push/subscribe', { endpoint: FCM(k) }, c)).status, 201);
  const calls = []; const original = globalThis.fetch;
  globalThis.fetch = async (url) => { calls.push(String(url)); return new Response(null, { status: 201 }); };
  try {
    const next = { ...data, teamPayments: [...data.teamPayments, { id: 'tp-seydou', taskId: 't-seydou', employeeId: 'e-seydou', projectId: 'p-boutique', accountId: 'main', amount: 300000, method: 'Wave', date: '2026-12-09' }] };
    assert.equal((await raw(env, 'PUT', '/api/workspace', { revision: 2, data: next, companyId: user.companyId }, boss)).status, 200);
  } finally { globalThis.fetch = original; }
  assert.deepEqual(calls, [FCM('s')]);
  const items = (await (await raw(env, 'GET', '/api/notifications', undefined, seydou)).json()).items;
  const pay = items.find((x) => x.kind === 'payment');
  assert.match(pay.title.replace(/\s/g, ' '), /Paiement reçu : 300 000 F/);
  assert.match(pay.text, /Wave/);
  const other = (await (await raw(env, 'GET', '/api/notifications', undefined, moussa)).json()).items;
  assert.ok(!other.some((x) => x.kind === 'payment'));
});

test('reçu et relevé : de vrais fichiers PDF', () => {
  const s = demoCompany(new Date('2026-11-06T09:00:00Z'));
  const r = receiptPdf(s, ['tp-1']);
  const head = String.fromCharCode(...r.bytes.slice(0, 8));
  assert.equal(head, '%PDF-1.4');
  assert.equal(r.total, 600000);
  assert.match(r.filename, /^Recu-Moussa-Diarra-\d{4}-\d{2}-\d{2}\.pdf$/);
  const text = String.fromCharCode(...r.bytes);
  assert.match(text, /600 000 F/);
  assert.match(text, /%%EOF$/);
  const st = statementPdf(s, 'e-moussa', () => 0);
  assert.match(String.fromCharCode(...st.bytes), /RELEV\xc9 OUVRIER/);
  assert.throws(() => receiptPdf(s, ['inconnu']), /introuvable/);
});

test('le chef de chantier voit sa propre paie, jamais celle des autres', () => {
  const s = demoCompany(new Date('2026-11-06T09:00:00Z'));
  s.tasks.push({ id: 't-chef', employeeId: 'e-adama', projectId: 'p-villa', description: 'Direction des travaux', agreedAmount: 500000, status: 'En cours' });
  s.teamPayments.push({ id: 'tp-chef', taskId: 't-chef', employeeId: 'e-adama', projectId: 'p-villa', accountId: 'main', amount: 200000, date: '2026-12-01' });
  const v = viewFor(s, { role: 'chef', employeeId: 'e-adama', projectIds: ['p-villa'] });
  assert.deepEqual(v.myTasks.map((t) => [t.id, t.agreedAmount]), [['t-chef', 500000]]);
  assert.deepEqual(v.myPayments.map((p) => p.id), ['tp-chef']);
  assert.ok(!v.tasks.some((t) => 'agreedAmount' in t), 'toujours aucun montant sur les tâches des autres');
});

test('lien de suivi client : marche aussi avec un jeton long plein de « _ »', async () => {
  const env = makeEnv();
  const res = await raw(env, 'POST', '/api/companies', { company: 'Suivi BTP', name: 'Patron', pin: '2468' });
  const boss = cookieOf(res); const { user } = await res.json();
  const data = demoCompany(new Date('2026-11-06T09:00:00Z'));
  const token = 'ab_cd_ef_gh_ij_kl_mn_op_qr_st_uv_w';
  data.projects[1].shareToken = token;
  assert.equal((await raw(env, 'PUT', '/api/workspace', { revision: 1, data, companyId: user.companyId }, boss)).status, 200);
  const view = await raw(env, 'GET', '/api/suivi/' + token);
  assert.equal(view.status, 200);
  assert.equal((await view.json()).project.name, data.projects[1].name);
  assert.equal((await raw(env, 'GET', '/api/suivi/ab_cd_ef_gh_ij_kl_mn_op_qr_st_uv_x')).status, 404);
});
