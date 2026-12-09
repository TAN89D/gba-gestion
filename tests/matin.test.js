import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../worker.js';
import { morningItem, morningPush } from '../server/team.js';
import { demoCompany } from '../src/demoData.js';

// Point du matin : la situation de l'entreprise, chaque jour à 7 h, sur le téléphone de la direction.
const KEY = 'cle-de-test-avec-plus-de-trente-deux-caracteres';
const MIGRATIONS = ['0001_workspace.sql', '0002_team.sql', '0003_entries.sql', '0004_requests.sql', '0005_presence.sql', '0006_companies.sql', '0007_limits.sql', '0008_push.sql', '0009_audit.sql', '0010_abonnement.sql', '0011_avis_paiement.sql'];
function makeEnv(extra = {}) {
  const db = new DatabaseSync(':memory:');
  for (const f of MIGRATIONS) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  const wrap = (sql, args = []) => ({
    bind: (...a) => wrap(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  });
  return { db, DB: { prepare: (sql) => wrap(sql) }, BACKUP_TOKEN: KEY, ASSETS: { fetch: async () => new Response('page') }, SIGNUP: '1', ...extra };
}
async function raw(env, method, path, body, cookie) {
  const headers = new Headers();
  if (cookie) headers.set('Cookie', cookie);
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  return worker.fetch(new Request('https://sobara.example' + path, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }), env);
}
const cookieOf = (res) => res.headers.getSetCookie()[0].split(';')[0];
const FCM = (k) => 'https://fcm.googleapis.com/fcm/send/' + k;
function fakeFetch() {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => { calls.push(String(url)); return new Response(null, { status: 201 }); };
  return { calls, restore: () => { globalThis.fetch = original; } };
}
async function company(env, name) {
  const res = await raw(env, 'POST', '/api/companies', { company: name, name: 'Patron ' + name, pin: '2468' });
  const body = await res.json();
  const cookie = cookieOf(res);
  const data = { ...demoCompany(new Date('2026-11-06T09:00:00Z')), settings: { ...demoCompany().settings, company: name } };
  assert.equal((await raw(env, 'PUT', '/api/workspace', { revision: 1, data, companyId: body.user.companyId }, cookie)).status, 200);
  return { cookie, ...body };
}

test('élément « Point du matin » : direction seulement, à partir de 7 h, une fois par jour', () => {
  const data = demoCompany(new Date('2026-11-06T09:00:00Z'));
  const boss = { role: 'direction' };
  assert.equal(morningItem(data, boss, new Date('2026-12-09T06:59:00Z')), null, 'pas avant 7 h');
  const item = morningItem(data, boss, new Date('2026-12-09T07:00:30Z'));
  assert.equal(item.id, 'matin-2026-12-09');
  assert.equal(item.title, 'Point du matin');
  assert.match(item.text.replace(/\s/g, ' '), /^En caisse .* F · on vous doit .* F/);
  assert.equal(morningItem(data, { role: 'gestionnaire' }, new Date('2026-12-09T08:00:00Z')), null, 'jamais les montants globaux pour les autres rôles');
  assert.equal(morningItem(data, boss, new Date('2026-12-09T09:00:00Z'), '2026-12-09T08:00:00Z'), null, 'déjà vu ce matin');
  assert.equal(morningItem(null, boss, new Date('2026-12-09T09:00:00Z')), null);
});

test('envoi de 7 h : chaque direction abonnée, jamais l’équipe ni les entreprises bloquées ou en attente', async () => {
  const env = makeEnv();
  const a = await company(env, 'Alpha BTP');
  const b = await company(env, 'Beta BTP');
  const c = await company(env, 'Gamma BTP');
  // Les données de démonstration dépassent l'essai : A et B ont payé, C non.
  env.db.prepare("UPDATE companies SET paid_until='2099-01-01' WHERE id IN (?,?)").run(a.user.companyId, b.user.companyId);
  // Un chef de chantier de l'entreprise A, abonné lui aussi.
  const made = await (await raw(env, 'POST', '/api/users', { name: 'Chef', role: 'chef' }, a.cookie)).json();
  const inv = await (await raw(env, 'POST', `/api/users/${made.user.id}/invite`, undefined, a.cookie)).json();
  const chef = cookieOf(await raw(env, 'POST', '/api/auth/invite/redeem', { token: inv.token, pin: '1357' }));
  for (const [cookie, k] of [[a.cookie, 'a'], [b.cookie, 'b'], [c.cookie, 'c'], [chef, 'chef']]) assert.equal((await raw(env, 'POST', '/api/push/subscribe', { endpoint: FCM(k) }, cookie)).status, 201);
  // B attend l'accord, C est bloquée pour impayé.
  env.db.prepare('UPDATE companies SET approved_at=NULL WHERE id=?').run(b.user.companyId);
  env.db.prepare("UPDATE companies SET trial_over_at='2026-01-01' WHERE id=?").run(c.user.companyId);
  const net = fakeFetch();
  try { assert.equal(await morningPush(env), 1); } finally { net.restore(); }
  assert.deepEqual(net.calls, [FCM('a')]);
});

test('cloche de la direction : le point du matin arrive en premier, avec les chiffres de son entreprise', async () => {
  const env = makeEnv();
  const a = await company(env, 'Delta BTP');
  const items = (await (await raw(env, 'GET', '/api/notifications', undefined, a.cookie)).json()).items;
  const hour = new Date().getUTCHours();
  if (hour >= 7) {
    assert.equal(items[0].kind, 'morning');
    assert.match(items[0].text.replace(/\s/g, ' '), /En caisse 17 905 000 F/);
  } else assert.ok(!items.some((x) => x.kind === 'morning'), 'avant 7 h, pas encore de point du matin');
});

test('tâche planifiée : le point du matin part à 7 h, pas avec la remise à zéro de la démo', async () => {
  const env = makeEnv();
  const a = await company(env, 'Eta BTP');
  assert.equal((await raw(env, 'POST', '/api/push/subscribe', { endpoint: FCM('eta') }, a.cookie)).status, 201);
  const waits = [];
  const ctx = { waitUntil: (p) => waits.push(p) };
  const net = fakeFetch();
  try {
    await worker.scheduled({ cron: '0 3 * * *' }, env, ctx);
    await Promise.all(waits);
    assert.equal(net.calls.length, 0);
    await worker.scheduled({ cron: '0 7 * * *' }, env, ctx);
    await Promise.all(waits);
    assert.deepEqual(net.calls, [FCM('eta')]);
  } finally { net.restore(); }
});
