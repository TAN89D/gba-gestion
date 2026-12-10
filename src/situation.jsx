// Accueil du dirigeant : toute la situation sur un seul écran, sans ouvrir de rubrique.
// Six grands chiffres (touchez-en un pour le détail), puis tous les chantiers en cours.
import React, { useMemo, useState } from 'react';
import { TrendUp, TrendDown, Wallet, HandCoins, Receipt, Hammer, ListChecks, CaretDown, CaretRight, Warning } from '@phosphor-icons/react';
import { money } from './domain.js';
import { overview } from './overview.js';

// Grands montants lisibles d'un coup d'œil : 1,2 M ; 350 000 F.
function big(v) {
  const x = Math.round(Number(v) || 0), a = Math.abs(x);
  if (a >= 1000000) return (Math.round(x / 100000) / 10).toLocaleString('fr-FR') + ' M';
  return x.toLocaleString('fr-FR') + ' F';
}

function Tile({ id, open, setOpen, Icon, tone, label, value, sub, children }) {
  const on = open === id;
  return <div className={'sit-tile ' + tone + (on ? ' on' : '')}>
    <button type="button" aria-expanded={on} onClick={() => setOpen(on ? '' : id)}>
      <span className="sit-label"><Icon size={20} weight="bold" />{label}</span>
      <strong title={money(value)}>{big(value)}</strong>
      {sub && <small>{sub}</small>}
      {children && <CaretDown className="sit-caret" size={16} />}
    </button>
  </div>;
}

function Lines({ rows, empty }) {
  if (!rows.length) return <p className="subtle">{empty}</p>;
  return <ul className="sit-lines">{rows.map(([l, v, hint]) => <li key={l}><span>{l}{hint && <small>{hint}</small>}</span><b>{money(v)}</b></li>)}</ul>;
}

export function Situation({ s, nav }) {
  const o = useMemo(() => overview(s), [s]);
  const [open, setOpen] = useState('');
  const detail = {
    earned: <><p className="subtle">Ce que chaque chantier en cours devrait rapporter une fois fini et payé : son contrat moins son budget de dépenses (ou ce qu’il a déjà coûté, si c’est plus).</p><Lines rows={o.earned.plannedSites.map((x) => [x.name, x.amount, x.noBudget ? 'Pas de budget saisi : seulement les coûts déjà engagés' : null].filter((v) => v !== null))} empty="Aucun chantier en cours avec un montant de contrat." /></>,
    owed: <><Lines rows={o.owedToMe.debtors.map((x) => [x.name, x.amount])} empty="Aucun client ne vous doit d’argent." />{o.owedToMe.lateCount > 0 && <button className="text" onClick={() => nav('alerts')}>{o.owedToMe.lateCount} facture(s) en retard <CaretRight size={14} /></button>}</>,
    owe: <Lines rows={[...o.iOwe.workerList.map((x) => [x.name, x.amount, 'Ouvrier · tâche terminée']), ...o.iOwe.supplierList.map((x) => [x.name, x.amount, 'Fournisseur · livré'])]} empty="Vous ne devez rien à personne pour le moment." />,
    spend: <Lines rows={[['Ouvriers : tâches en cours ou à faire', o.toSpend.workers], ['Fournisseurs : commandes pas encore livrées', o.toSpend.suppliers], ['Reste dans les budgets des chantiers', o.toSpend.budgetLeft, 'Pour information']]} />,
  };
  const tiles = [
    ['earned', o.earned.planned >= 0 ? TrendUp : TrendDown, o.earned.planned >= 0 ? 'good' : 'bad', 'Marge prévue', o.earned.planned, 'Contrats moins budgets des chantiers en cours'],
    ['cash', Wallet, 'neutral', 'En caisse', o.cash, 'Toutes caisses confondues'],
    ['owed', HandCoins, o.owedToMe.late ? 'warn' : 'neutral', 'On me doit', o.owedToMe.total, o.owedToMe.late ? `dont ${big(o.owedToMe.late)} en retard` : 'Factures à encaisser'],
    ['owe', Receipt, o.iOwe.total ? 'bad' : 'neutral', 'Je dois', o.iOwe.total, o.iOwe.total ? `Travail fini et livraisons reçues, pas encore payés` : 'Rien à payer maintenant'],
    ['spend', Hammer, 'neutral', 'À dépenser', o.toSpend.total, 'Travaux et commandes en cours'],
  ];
  const shown = tiles.find((t) => t[0] === open);
  return <section className="situation" aria-label="Situation de l’entreprise">
    <h2>Ma situation aujourd’hui</h2>
    <div className="sit-grid">
      {tiles.map(([id, Icon, tone, label, value, sub]) => <Tile key={id} id={id} open={open} setOpen={setOpen} Icon={Icon} tone={tone} label={label} value={value} sub={sub}>{detail[id] ? true : null}</Tile>)}
      <div className="sit-tile neutral">
        <button type="button" onClick={() => nav('tasks')}>
          <span className="sit-label"><ListChecks size={20} weight="bold" />Avancement moyen</span>
          <strong>{o.progress} %</strong>
          <small>des chantiers · tâches : {o.tasks.done} finie(s), {o.tasks.running} en cours{o.tasks.late ? ` · ${o.tasks.late} en retard` : ''}</small>
        </button>
      </div>
    </div>
    {shown && detail[open] && <div className="sit-detail" role="region" aria-label={shown[3]}><b>{shown[3]} : {money(shown[4])}</b>{detail[open]}</div>}
    <div className="section-head"><h2>Mes chantiers ({o.sites.length})</h2><button className="text" onClick={() => nav('projects')}>Liste complète <CaretRight /></button></div>
    {!o.sites.length && <p className="subtle">Aucun chantier en cours.</p>}
    <div className="sit-sites">{o.sites.map((x) => <button key={x.id} type="button" className={'sit-site' + (x.flags.length ? ' alert' : '')} onClick={() => nav('projects', x.id)}>
      <span className="sit-site-head"><b>{x.name}</b><em>{x.progress} %</em></span>
      <span className="pbar"><i style={{ width: Math.min(100, x.progress) + '%' }} /></span>
      <span className="sit-site-nums">
        <span><small>Encaissé</small>{big(x.received)}</span>
        <span><small>À encaisser</small>{big(x.toCollect)}</span>
        <span><small>Dépensé</small>{big(x.cost)}</span>
        <span><small>Budget</small>{x.budget ? x.budgetUsed + ' %' : '—'}</span>
      </span>
      <small className="sit-site-meta">{x.client}{x.tasks ? ` · tâches ${x.tasksDone}/${x.tasks}` : ''}</small>
      {x.flags.length > 0 && <span className="sit-flags">{x.flags.map((f) => <span key={f}><Warning size={14} weight="fill" />{f}</span>)}</span>}
    </button>)}</div>
  </section>;
}
