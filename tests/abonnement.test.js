import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../worker.js';
import { apply } from '../src/domain.js';
import { accessOf, TRIAL_LIMIT, GRACE_DAYS } from '../server/team.js';

// Abonnement SoBara : accord obligatoire, essai jusqu'à 1 000 000 FCFA facturés,
// 7 jours de lecture seule, puis blocage ; paiement enregistré par l'administrateur.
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
  return { db, DB: { prepare: (sql) => wrap(sql) }, BACKUP_TOKEN: KEY, ASSETS: { fetch: async () => new Response('page') }, SIGNUP: '1', APPROVAL: '1', ...extra };
}
async function raw(env, method, path, body, cookie, extra = {}) {
  const headers = new Headers(extra);
  if (cookie) headers.set('Cookie', cookie);
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  return worker.fetch(new Request('https://sobara.example' + path, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }), env);
}
const cookieOf = (res) => res.headers.getSetCookie()[0].split(';')[0];
const OP = { Authorization: 'Bearer ' + KEY };
const admin = (env, id, body) => raw(env, 'POST', '/api/admin/companies/' + id, body, null, OP);
const me = async (env, cookie) => (await (await raw(env, 'GET', '/api/me', undefined, cookie)).json()).user.access;

async function signup(env, company, extra = {}) {
  const res = await raw(env, 'POST', '/api/companies', { company, name: 'Patron ' + company, pin: '2468', ...extra });
  assert.equal(res.status, 201, await res.clone().text());
  return { cookie: cookieOf(res), ...(await res.json()) };
}
// Données de l'entreprise avec une facture du montant voulu.
function withInvoice(data, amount, id = 'f1') {
  let s = data.clients.length ? data : apply(data, { type: 'save', table: 'clients', data: { id: 'c1', name: 'Client' } });
  return apply(s, { type: 'invoice', data: { id, clientId: 'c1', lines: [{ description: 'Travaux', quantity: 1, unitPrice: amount }] } });
}
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

test('règles de l’abonnement : essai, grâce de 7 jours, blocage, payé', () => {
  const now = new Date('2026-12-10T12:00:00Z');
  const c = { id: 'x', active: 1, approved_at: '2026-12-01', billed_total: 0 };
  assert.equal(accessOf(null).state, 'paid', 'l’entreprise d’origine n’a pas d’abonnement');
  assert.equal(accessOf({ ...c, active: 0 }, now).state, 'blocked');
  assert.equal(accessOf({ ...c, approved_at: null }, now).state, 'pending');
  assert.equal(accessOf(c, now).state, 'trial');
  const grace = accessOf({ ...c, trial_over_at: '2026-12-08T09:00:00Z' }, now);
  assert.deepEqual([grace.state, grace.graceEnds, grace.daysLeft], ['grace', '2026-12-15', 5]);
  assert.equal(accessOf({ ...c, trial_over_at: '2026-12-02T09:00:00Z' }, now).state, 'locked');
  assert.equal(accessOf({ ...c, trial_over_at: '2026-12-02', paid_until: '2026-12-10' }, now).state, 'paid', 'payé jusqu’à aujourd’hui inclus');
  assert.equal(accessOf({ ...c, paid_until: '2026-12-09' }, now).state, 'grace', 'échéance dépassée : délai de grâce');
  assert.equal(accessOf({ ...c, paid_until: '2026-11-30' }, now).state, 'locked');
  assert.equal(TRIAL_LIMIT, 1000000);
  assert.equal(GRACE_DAYS, 7);
});

test('inscription : l’entreprise attend l’accord, ne peut rien faire, puis travaille une fois autorisée', async () => {
  const env = makeEnv();
  const a = await signup(env, 'Alpha BTP');
  assert.equal(a.user.access.state, 'pending');
  assert.equal((await me(env, a.cookie)).state, 'pending', '/api/me reste ouvert pour afficher l’attente');
  assert.equal((await raw(env, 'GET', '/api/workspace', undefined, a.cookie)).status, 403);
  assert.equal((await raw(env, 'POST', '/api/users', { name: 'X', role: 'ouvrier' }, a.cookie)).status, 403);
  // Sans la clé privée, impossible de s'autoriser soi-même.
  assert.equal((await raw(env, 'POST', '/api/admin/companies/' + a.user.companyId, { approve: true }, a.cookie)).status, 401);
  const ok = await admin(env, a.user.companyId, { approve: true });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).company.access.state, 'trial');
  assert.equal((await me(env, a.cookie)).state, 'trial');
  assert.equal((await raw(env, 'GET', '/api/workspace', undefined, a.cookie)).status, 200);
  // Sans APPROVAL, l'essai commence tout de suite (sites de test).
  const open = makeEnv({ APPROVAL: undefined });
  assert.equal((await signup(open, 'Beta BTP')).user.access.state, 'trial');
});

test('essai jusqu’à 1 000 000 FCFA facturés, puis lecture seule 7 jours, puis blocage ; le paiement rouvre tout', async () => {
  const env = makeEnv({ APPROVAL: undefined });
  const a = await signup(env, 'Gamma BTP');
  const id = a.user.companyId;
  let data = withInvoice(a.workspace.data, 1000000);
  assert.equal((await raw(env, 'PUT', '/api/workspace', { revision: 1, data, companyId: id }, a.cookie)).status, 200);
  let access = await me(env, a.cookie);
  assert.deepEqual([access.state, access.billed], ['trial', 1000000], '1 000 000 tout juste : encore dans l’essai');

  data = withInvoice(data, 1, 'f2');
  assert.equal((await raw(env, 'PUT', '/api/workspace', { revision: 2, data, companyId: id }, a.cookie)).status, 200, 'l’envoi qui dépasse la limite est accepté');
  access = await me(env, a.cookie);
  assert.deepEqual([access.state, access.billed, access.daysLeft], ['grace', 1000001, 7]);
  // Lecture seule : on lit, on ne modifie plus.
  assert.equal((await raw(env, 'GET', '/api/workspace', undefined, a.cookie)).status, 200);
  const blocked = await raw(env, 'PUT', '/api/workspace', { revision: 3, data, companyId: id }, a.cookie);
  assert.equal(blocked.status, 402);
  assert.match((await blocked.json()).error, /lecture seule/);
  assert.equal((await raw(env, 'POST', '/api/users', { name: 'X', role: 'ouvrier' }, a.cookie)).status, 402);

  // 8 jours plus tard : blocage complet (sauf /api/me pour afficher l'écran de paiement).
  env.db.prepare('UPDATE companies SET trial_over_at=? WHERE id=?').run(day(-8) + 'T08:00:00Z', id);
  assert.equal((await me(env, a.cookie)).state, 'locked');
  assert.equal((await raw(env, 'GET', '/api/workspace', undefined, a.cookie)).status, 402);
  assert.equal((await raw(env, 'GET', '/api/entries', undefined, a.cookie)).status, 402);

  // Le client paie : l'administrateur ajoute 1 mois.
  const paid = await (await admin(env, id, { addMonths: 1, note: 'Orange Money 15 000 F' })).json();
  assert.equal(paid.company.access.state, 'paid');
  assert.equal(paid.company.note, 'Orange Money 15 000 F');
  assert.ok(paid.company.paidUntil > day(27));
  assert.equal((await raw(env, 'PUT', '/api/workspace', { revision: 3, data, companyId: id }, a.cookie)).status, 200);
  // Un second paiement prolonge à partir de l'échéance, pas d'aujourd'hui.
  const again = await (await admin(env, id, { addMonths: 1 })).json();
  assert.ok(again.company.paidUntil > day(55));
});

test('une facture annulée ne compte pas dans l’essai', async () => {
  const env = makeEnv({ APPROVAL: undefined });
  const a = await signup(env, 'Delta BTP');
  let data = withInvoice(a.workspace.data, 2000000);
  data = { ...data, invoices: data.invoices.map((i) => ({ ...i, void: true })) };
  assert.equal((await raw(env, 'PUT', '/api/workspace', { revision: 1, data, companyId: a.user.companyId }, a.cookie)).status, 200);
  assert.deepEqual([(await me(env, a.cookie)).state, (await me(env, a.cookie)).billed], ['trial', 0]);
});

test('chaque entreprise est indépendante : le blocage de l’une ne touche pas l’autre', async () => {
  const env = makeEnv({ APPROVAL: undefined });
  const a = await signup(env, 'Epsilon BTP');
  const b = await signup(env, 'Zeta BTP');
  const data = withInvoice(a.workspace.data, 5000000);
  assert.equal((await raw(env, 'PUT', '/api/workspace', { revision: 1, data, companyId: a.user.companyId }, a.cookie)).status, 200);
  env.db.prepare('UPDATE companies SET trial_over_at=? WHERE id=?').run(day(-30), a.user.companyId);
  assert.equal((await me(env, a.cookie)).state, 'locked');
  assert.equal((await me(env, b.cookie)).state, 'trial');
  assert.equal((await raw(env, 'GET', '/api/workspace', undefined, b.cookie)).status, 200);
  // L'équipe d'une entreprise bloquée est bloquée aussi.
  env.db.prepare('UPDATE companies SET trial_over_at=NULL WHERE id=?').run(a.user.companyId);
  const made = await (await raw(env, 'POST', '/api/users', { name: 'Ouvrier', role: 'ouvrier' }, a.cookie)).json();
  const inv = await (await raw(env, 'POST', `/api/users/${made.user.id}/invite`, undefined, a.cookie)).json();
  const worker_ = cookieOf(await raw(env, 'POST', '/api/auth/invite/redeem', { token: inv.token, pin: '1357' }));
  env.db.prepare('UPDATE companies SET trial_over_at=? WHERE id=?').run(day(-30), a.user.companyId);
  assert.equal((await raw(env, 'GET', '/api/entries', undefined, worker_)).status, 402);
});

test('Google : l’adresse donnée à l’inscription ouvre le compte de direction, une seule entreprise par adresse', async () => {
  const env = makeEnv({ APPROVAL: undefined });
  const a = await signup(env, 'Eta BTP', { email: 'Patron@Gmail.com' });
  assert.equal(a.user.email, 'patron@gmail.com');
  assert.equal((await raw(env, 'POST', '/api/companies', { company: 'Theta', name: 'Y', pin: '1234', email: 'patron@gmail.com' })).status, 409);
  assert.equal((await raw(env, 'POST', '/api/companies', { company: 'Theta', name: 'Y', pin: '1234', email: 'pas-une-adresse' })).status, 400);
});

test('console d’administration : liste avec état, total facturé et responsables ; contrôles des valeurs', async () => {
  const env = makeEnv();
  const a = await signup(env, 'Iota BTP', { phone: '+223 70 00 00 00', email: 'iota@gmail.com' });
  assert.equal((await raw(env, 'GET', '/api/admin/companies')).status, 401);
  const list = await (await raw(env, 'GET', '/api/admin/companies', undefined, null, OP)).json();
  assert.equal(list.limit, 1000000);
  const c = list.companies[0];
  assert.deepEqual([c.name, c.bosses, c.emails, c.approved, c.access.state, c.users], ['Iota BTP', 'Patron Iota BTP', 'iota@gmail.com', false, 'pending', 1]);
  assert.equal((await admin(env, a.user.companyId, {})).status, 400);
  assert.equal((await admin(env, a.user.companyId, { addMonths: 0 })).status, 400);
  assert.equal((await admin(env, a.user.companyId, { paidUntil: '2026-02-30' })).status, 400);
  assert.equal((await admin(env, a.user.companyId, { approve: 'oui' })).status, 400);
  const set = await (await admin(env, a.user.companyId, { approve: true, paidUntil: day(10) })).json();
  assert.equal(set.company.access.state, 'paid');
});
