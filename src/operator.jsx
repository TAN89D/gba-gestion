// Console d'administration de SoBara (adresse /operateur), réservée au propriétaire du service.
// Elle s'ouvre avec la clé privée BACKUP_TOKEN, gardée seulement le temps de l'onglet.
// On y autorise les nouvelles entreprises, on enregistre les paiements et on suspend un compte.
import React, { useEffect, useMemo, useState } from 'react';
import { BRAND } from './brand.js';

const KEY = 'sobara-operateur';
const STATE = {
  pending: ['À autoriser', 'warn'], trial: ['Essai', 'ok'], paid: ['Payé', 'ok'],
  grace: ['Lecture seule', 'warn'], locked: ['Bloqué (impayé)', 'bad'], blocked: ['Suspendu', 'bad'],
};
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('fr-FR') + ' F';
const fmtDay = (d) => (d ? new Date(String(d).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('fr-FR', { timeZone: 'UTC' }) : '—');

export function Operator() {
  const [key, setKey] = useState(() => sessionStorage.getItem(KEY) || '');
  const [typed, setTyped] = useState('');
  const [list, setList] = useState(null);
  const [limit, setLimit] = useState(1000000);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState('');
  const call = async (path, options = {}, k = key) => {
    const res = await fetch(path, { ...options, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + k } });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { const e = Error(d.error || 'Erreur ' + res.status); e.status = res.status; throw e; }
    return d;
  };
  const load = async (k = key) => {
    try {
      const d = await call('/api/admin/companies', {}, k);
      setList(d.companies); setLimit(d.limit); setError('');
      sessionStorage.setItem(KEY, k); setKey(k);
    } catch (e) {
      if (e.status === 401 || e.status === 503) { sessionStorage.removeItem(KEY); setKey(''); }
      setError(e.message);
    }
  };
  useEffect(() => { if (key) load(key); }, []);
  const change = async (c, body, ask) => {
    if (ask && !confirm(ask)) return;
    setBusy(c.id);
    try {
      const d = await call('/api/admin/companies/' + c.id, { method: 'POST', body: JSON.stringify(body) });
      setList((l) => l.map((x) => (x.id === c.id ? d.company : x))); setError('');
    } catch (e) { setError(e.message); }
    setBusy('');
  };
  const shown = useMemo(() => (list || []).filter((c) => (filter === 'all' || c.access.state === filter) && (!search || (c.name + ' ' + c.bosses + ' ' + c.phone + ' ' + c.emails).toLowerCase().includes(search.toLowerCase()))), [list, filter, search]);
  const counts = useMemo(() => (list || []).reduce((n, c) => ({ ...n, [c.access.state]: (n[c.access.state] || 0) + 1 }), {}), [list]);

  if (!key || !list) return <main className="demo-gate welcome">
    <img className="demo-logo" src={BRAND.logo} alt="" />
    <h1>Administration {BRAND.name}</h1>
    <form className="welcome-box member-form" onSubmit={(e) => { e.preventDefault(); load(typed); setTyped(''); }}>
      <label>Clé privée<input type="password" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
      <p className="subtle">La clé n’est gardée que dans cet onglet.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary wide" type="submit" disabled={!typed && !key}>Ouvrir</button>
    </form>
  </main>;

  return <main className="operator">
    <header className="row-between"><h1>Entreprises {BRAND.name}</h1><button className="text" onClick={() => { sessionStorage.removeItem(KEY); setKey(''); setList(null); }}>Fermer</button></header>
    <p className="subtle">Essai gratuit jusqu’à {fmt(limit)} de factures, puis 7 jours en lecture seule, puis blocage. Enregistrez ici chaque paiement reçu.</p>
    <div className="chips operator-filters">
      {[['all', 'Toutes', list.length], ...Object.entries(STATE).map(([k, [l]]) => [k, l, counts[k] || 0])].map(([k, l, n]) => <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{l} ({n})</button>)}
    </div>
    <input className="operator-search" type="search" placeholder="Rechercher une entreprise, un nom, un numéro…" value={search} onChange={(e) => setSearch(e.target.value)} />
    {error && <p className="error" role="alert">{error}</p>}
    {!shown.length && <p className="subtle">Aucune entreprise.</p>}
    {shown.map((c) => {
      const [label, tone] = STATE[c.access.state] || [c.access.state, 'ok'];
      const wait = busy === c.id;
      return <article key={c.id} className="team-member operator-card">
        <div className="row-between"><b>{c.name}</b><span className={'operator-tag ' + tone}>{label}</span></div>
        <small>{c.bosses || '—'}{c.phone ? ' · ' + c.phone : ''}{c.emails ? ' · ' + c.emails : ''}</small>
        <small>Inscrite le {fmtDay(c.createdAt)} · {c.users} compte(s) · dernière activité {fmtDay(c.updatedAt)}</small>
        <small>Facturé : <b>{fmt(c.billed)}</b>{c.access.state === 'trial' ? ` (${Math.min(100, Math.round(c.billed * 100 / limit))} % de l’essai)` : ''} · Payé jusqu’au : <b>{fmtDay(c.paidUntil)}</b>{c.access.state === 'grace' ? ` · coupé le ${fmtDay(c.access.graceEnds)}` : ''}</small>
        {c.note && <small>Note : {c.note}</small>}
        <div className="chips">
          {!c.approved && <button className="primary" disabled={wait} onClick={() => change(c, { approve: true })}>Autoriser</button>}
          <button disabled={wait} onClick={() => change(c, { addMonths: 1 }, `Paiement reçu de ${c.name} : ajouter 1 mois ?`)}>+1 mois payé</button>
          <button disabled={wait} onClick={() => change(c, { addMonths: 12 }, `Paiement reçu de ${c.name} : ajouter 12 mois ?`)}>+12 mois payés</button>
          <button disabled={wait} onClick={() => { const d = prompt('Payé jusqu’au (AAAA-MM-JJ), vide pour retirer :', c.paidUntil || ''); if (d !== null) change(c, { paidUntil: d.trim() }); }}>Date de fin…</button>
          <button disabled={wait} onClick={() => { const n = prompt('Note (paiement, contact…) :', c.note || ''); if (n !== null) change(c, { note: n }); }}>Note…</button>
          {c.active
            ? <button className="danger" disabled={wait} onClick={() => change(c, { active: false }, `Suspendre ${c.name} ? Toute l’équipe est déconnectée immédiatement.`)}>Suspendre</button>
            : <button disabled={wait} onClick={() => change(c, { active: true })}>Réactiver</button>}
        </div>
      </article>;
    })}
  </main>;
}
