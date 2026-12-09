import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../worker.js';
import { apply } from '../src/domain.js';

// Corrections de l'audit SoBara : suspension d'une entreprise, code de secours, photos et vocaux dans R2.
const KEY = 'cle-de-test-avec-plus-de-trente-deux-caracteres';
const MIGRATIONS = ['0001_workspace.sql', '0002_team.sql', '0003_entries.sql', '0004_requests.sql', '0005_presence.sql', '0006_companies.sql', '0007_limits.sql', '0008_push.sql', '0009_audit.sql', '0010_abonnement.sql', '0011_avis_paiement.sql'];
function fakeR2() {
  const files = new Map();
  return { files, put: async (k, v) => { files.set(k, String(v)); }, get: async (k) => (files.has(k) ? { text: async () => files.get(k) } : null), delete: async (k) => { files.delete(k); } };
}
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
async function raw(env, method, path, body, cookie, extra = {}) {
  const headers = new Headers(extra);
  if (cookie) headers.set('Cookie', cookie);
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  return worker.fetch(new Request('https://sobara.example' + path, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }), env);
}
const cookieOf = (res) => res.headers.getSetCookie()[0].split(';')[0];
const OP = { Authorization: 'Bearer ' + KEY };
const PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const AUDIO = 'data:audio/webm;codecs=opus;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYEC';

async function signup(env, company) {
  const res = await raw(env, 'POST', '/api/companies', { company, name: 'Patron ' + company, pin: '2468' });
  assert.equal(res.status, 201);
  return { cookie: cookieOf(res), ...(await res.json()) };
}
async function withSite(env, who) {
  const data = apply(apply(who.workspace.data, { type: 'save', table: 'clients', data: { id: 'c1', name: 'Client' } }),
    { type: 'save', table: 'projects', data: { id: 'p1', name: 'Chantier', clientId: 'c1', contractAmount: 1000000, budget: 0 } });
  assert.equal((await raw(env, 'PUT', '/api/workspace', { revision: 1, data, companyId: who.user.companyId }, who.cookie)).status, 200);
}

test('suspension : réservée à la clé privée, coupe sessions, code PIN et invitations, puis réactivation', async () => {
  const env = makeEnv();
  const a = await signup(env, 'Alpha BTP');
  const b = await signup(env, 'Beta BTP');
  // Personne sans la clé privée ne voit ni ne suspend les entreprises.
  assert.equal((await raw(env, 'GET', '/api/admin/companies', undefined, a.cookie)).status, 401);
  assert.equal((await raw(env, 'POST', '/api/admin/companies/' + b.user.companyId, { active: false }, a.cookie)).status, 401);
  const list = await (await raw(env, 'GET', '/api/admin/companies', undefined, null, OP)).json();
  assert.deepEqual(list.companies.map((c) => [c.name, c.active, c.users]).sort(), [['Alpha BTP', true, 1], ['Beta BTP', true, 1]]);
  // Invitation préparée avant la suspension.
  const made = await (await raw(env, 'POST', '/api/users', { name: 'Ouvrier', role: 'ouvrier' }, a.cookie)).json();
  const inv = await (await raw(env, 'POST', `/api/users/${made.user.id}/invite`, undefined, a.cookie)).json();

  assert.equal((await raw(env, 'POST', '/api/admin/companies/' + a.user.companyId, { active: 'non' }, null, OP)).status, 400);
  assert.equal((await raw(env, 'POST', '/api/admin/companies/inconnue', { active: false }, null, OP)).status, 404);
  assert.equal((await raw(env, 'POST', '/api/admin/companies/' + a.user.companyId, { active: false }, null, OP)).status, 200);
  assert.equal((await raw(env, 'GET', '/api/me', undefined, a.cookie)).status, 401, 'la session ouverte est coupée');
  const pin = await raw(env, 'POST', '/api/auth/pin', { secret: a.deviceSecret, pin: '2468' });
  assert.equal(pin.status, 403);
  assert.match((await pin.json()).error, /suspendu/);
  assert.equal((await raw(env, 'POST', '/api/auth/invite/redeem', { token: inv.token, pin: '1357' })).status, 403);
  assert.equal((await raw(env, 'POST', '/api/auth/recover', { code: a.recoveryCode, pin: '1111' })).status, 403);
  // L'autre entreprise n'est pas touchée.
  assert.equal((await raw(env, 'GET', '/api/me', undefined, b.cookie)).status, 200);

  assert.equal((await raw(env, 'POST', '/api/admin/companies/' + a.user.companyId, { active: true }, null, OP)).status, 200);
  const back = await raw(env, 'POST', '/api/auth/pin', { secret: a.deviceSecret, pin: '2468' });
  assert.equal(back.status, 200, 'après réactivation, le même téléphone et le même code fonctionnent');
  assert.equal((await raw(env, 'GET', '/api/me', undefined, cookieOf(back))).status, 200);
});

test('code de secours : donné à l’inscription, redonne l’accès sur un nouveau téléphone, sert une seule fois', async () => {
  const env = makeEnv();
  const a = await signup(env, 'Gamma BTP');
  assert.match(a.recoveryCode, /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM users WHERE recovery_hash LIKE ?').get('%' + a.recoveryCode + '%').n, 0, 'le code n’est jamais stocké en clair');
  assert.equal((await raw(env, 'POST', '/api/auth/recover', { code: 'ABCD-EFGH-JKMN', pin: '1111' })).status, 401);
  assert.equal((await raw(env, 'POST', '/api/auth/recover', { code: 'court', pin: '1111' })).status, 400);
  assert.equal((await raw(env, 'POST', '/api/auth/recover', { code: a.recoveryCode, pin: '11' })).status, 400);
  // Saisie en minuscules et sans tirets : acceptée.
  const res = await raw(env, 'POST', '/api/auth/recover', { code: a.recoveryCode.toLowerCase().replace(/-/g, ' '), pin: '1111' });
  assert.equal(res.status, 200);
  const r = await res.json();
  assert.equal(r.user.role, 'direction');
  assert.equal(r.user.companyId, a.user.companyId);
  assert.notEqual(r.recoveryCode, a.recoveryCode, 'un nouveau code remplace celui qui a servi');
  assert.equal((await raw(env, 'GET', '/api/workspace', undefined, cookieOf(res))).status, 200);
  // Ancien téléphone, ancienne session et ancien code : coupés.
  assert.equal((await raw(env, 'GET', '/api/me', undefined, a.cookie)).status, 401);
  assert.equal((await raw(env, 'POST', '/api/auth/pin', { secret: a.deviceSecret, pin: '2468' })).status, 401);
  assert.equal((await raw(env, 'POST', '/api/auth/recover', { code: a.recoveryCode, pin: '1111' })).status, 401);
  // Le nouveau téléphone se reconnecte avec son nouveau code à 4 chiffres.
  assert.equal((await raw(env, 'POST', '/api/auth/pin', { secret: r.deviceSecret, pin: '1111' })).status, 200);
});

test('code de secours : seule la direction en crée un nouveau, et il ne sert jamais à un autre rôle', async () => {
  const env = makeEnv();
  const a = await signup(env, 'Delta BTP');
  const made = await (await raw(env, 'POST', '/api/users', { name: 'Gestion', role: 'gestionnaire' }, a.cookie)).json();
  const inv = await (await raw(env, 'POST', `/api/users/${made.user.id}/invite`, undefined, a.cookie)).json();
  const gest = cookieOf(await raw(env, 'POST', '/api/auth/invite/redeem', { token: inv.token, pin: '1357' }));
  assert.equal((await raw(env, 'POST', '/api/auth/recovery-code', {}, gest)).status, 403);
  assert.equal((await raw(env, 'POST', '/api/auth/recovery-code', {}, null)).status, 401);
  const fresh = await (await raw(env, 'POST', '/api/auth/recovery-code', {}, a.cookie)).json();
  assert.notEqual(fresh.recoveryCode, a.recoveryCode);
  assert.equal((await raw(env, 'POST', '/api/auth/recover', { code: a.recoveryCode, pin: '1111' })).status, 401, 'l’ancien code ne marche plus');
  assert.equal((await raw(env, 'POST', '/api/auth/recover', { code: fresh.recoveryCode, pin: '1111' })).status, 200);
});

test('photos et vocaux : rangés dans R2 quand il est branché, la base ne garde que l’adresse', async () => {
  const MEDIA = fakeR2();
  const env = makeEnv({ MEDIA });
  const a = await signup(env, 'Epsilon BTP');
  await withSite(env, a);
  const photo = await raw(env, 'POST', '/api/entries', { kind: 'photo', projectId: 'p1', photo: PHOTO, note: 'Dalle' }, a.cookie);
  assert.equal(photo.status, 201);
  const p = (await photo.json()).entry;
  assert.equal(p.hasPhoto, true);
  const inc = (await (await raw(env, 'POST', '/api/entries', { kind: 'incident', projectId: 'p1', audio: AUDIO }, a.cookie)).json()).entry;
  assert.equal(inc.hasAudio, true);
  const rows = env.db.prepare('SELECT photo,audio,photo_key,audio_key,media_bytes FROM entries ORDER BY created_at').all();
  assert.ok(rows.every((r) => r.photo === null && r.audio === null), 'rien de lourd dans la base');
  assert.equal(MEDIA.files.size, 2);
  assert.equal(rows[0].media_bytes, PHOTO.length);
  assert.ok(rows[0].photo_key.startsWith(a.user.companyId + '/'));
  assert.equal((await (await raw(env, 'GET', `/api/entries/${p.id}/photo`, undefined, a.cookie)).json()).photo, PHOTO);
  assert.equal((await (await raw(env, 'GET', `/api/entries/${inc.id}/audio`, undefined, a.cookie)).json()).audio, AUDIO);
  // Une autre entreprise ne peut pas lire ces fichiers.
  const other = await signup(env, 'Zeta BTP');
  assert.equal((await raw(env, 'GET', `/api/entries/${p.id}/photo`, undefined, other.cookie)).status, 404);
});

test('photos sans R2 : tout reste dans la base comme avant', async () => {
  const env = makeEnv();
  const a = await signup(env, 'Eta BTP');
  await withSite(env, a);
  const p = (await (await raw(env, 'POST', '/api/entries', { kind: 'photo', projectId: 'p1', photo: PHOTO }, a.cookie)).json()).entry;
  const row = env.db.prepare('SELECT photo,photo_key FROM entries WHERE id=?').get(p.id);
  assert.equal(row.photo, PHOTO);
  assert.equal(row.photo_key, null);
  assert.equal((await (await raw(env, 'GET', `/api/entries/${p.id}/photo`, undefined, a.cookie)).json()).photo, PHOTO);
});
