import React, { useState, useRef, useEffect } from 'react';
import { Microphone, Stop, CheckCircle, WhatsappLogo, UserPlus, HardHat, Truck, Receipt, Download, NotePencil, Copy, Phone, Plus, Wallet, CaretRight, FilePdf, ShareNetwork, FileXls, DownloadSimple } from '@phosphor-icons/react';
import { uid, money, today, active, find, balance, due, sum } from './domain.js';
import { owedToWorker, workerPaymentActions, owedToSupplier, workerFile } from './quickLogic.js';
import { parseVoice, describe } from './voice.js';
import { api, inviteUrl, qrImage } from './team.jsx';
import { DEMO } from './brand.js';
import { receiptPdf, statementPdf } from './payslip.js';
import { sharePdf, shareFile } from './pdf.js';
import { KINDS, period, paymentRows, totalsOf, paymentsCsv, paymentsPdf, exportName, periodText } from './exportPay.js';

// Les trois gestes les plus fréquents du patron, en un seul écran chacun,
// et la commande vocale qui les ouvre déjà remplis.
export const QUICK_TITLES = { exportPay: 'Exporter les paiements', payWorker: 'Payer un ouvrier', paySupplier: 'Payer un fournisseur', teammate: 'Ajouter un équipier', voice: 'Dites ce que vous voulez faire' };

const n = (x) => Number(x) || 0;
const mainBox = (s) => s.accounts.find((a) => !a.holderId && !a.projectId) || s.accounts[0];
function Choice({ value, options, onChange }) {
  return <div className="q-choice">{options.map((o) => <button type="button" key={o} className={value === o ? 'on' : ''} onClick={() => onChange(o)}>{o}</button>)}</div>;
}
function Money({ label, value, onChange, autoFocus }) {
  return <label className="q-money">{label}<input inputMode="numeric" autoFocus={autoFocus} placeholder="0" value={value ? Number(value).toLocaleString('fr-FR') : ''} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} /><span>F</span></label>;
}
function Box({ s, value, onChange, amount }) {
  const left = balance(s, value);
  return <><label>Caisse d’où sort l’argent<select value={value} onChange={(e) => onChange(e.target.value)}>{s.accounts.filter((a) => !a.void && !a.closed).map((a) => <option key={a.id} value={a.id}>{a.name} — {money(balance(s, a.id))}</option>)}</select></label>{value && n(amount) > left && <p className="q-plan warn">Attention : cette caisse n’a que {money(left)}. Elle passera en négatif.</p>}</>;
}
function Site({ s, value, onChange, label = 'Chantier', optional }) {
  return <label>{label}<select value={value} onChange={(e) => onChange(e.target.value)}>{optional && <option value="">{optional}</option>}{s.projects.filter((p) => !p.void && (p.status !== 'Terminé' || p.id === value)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>;
}
const METHODS = ['Espèces', 'Orange Money', 'Wave', 'Moov Money'];

export function PayWorker({ s, data, act, done }) {
  const [d, setD] = useState({ employeeId: '', amount: '', projectId: '', accountId: mainBox(s)?.id || '', method: 'Espèces', note: '', ...data });
  const [err, setErr] = useState('');
  const [paidIds, setPaidIds] = useState(null);
  const set = (k, v) => setD((p) => ({ ...p, [k]: v }));
  const worker = find(s, 'employees', d.employeeId);
  const owed = worker ? owedToWorker(s, worker.id) : null;
  let plan = [];
  try { plan = d.employeeId && n(d.amount) > 0 && d.accountId ? workerPaymentActions(s, d) : []; } catch { plan = []; }
  const save = (e) => {
    e.preventDefault();
    try { const actions = workerPaymentActions(s, d); for (const a of actions) if (!act(a)) return; setPaidIds(actions.filter((a) => a.type === 'teamPayment').map((a) => a.data.id)); } catch (x) { setErr(x.message); }
  };
  if (paidIds) return <PaidScreen s={s} ids={paidIds} worker={worker} done={done} />;
  if (!s.employees.length) return <p className="info">Ajoutez d’abord un équipier (bouton « Ajouter » puis « Un équipier »).</p>;
  return <form onSubmit={save} className="q-form">
    <label>Qui payez-vous ?<select value={d.employeeId} onChange={(e) => set('employeeId', e.target.value)}><option value="">Choisir l’ouvrier…</option>{s.employees.filter((x) => !x.void).map((x) => { const o = owedToWorker(s, x.id); return <option key={x.id} value={x.id}>{x.name}{o.now ? ' — on lui doit ' + money(o.now) : ''}</option>; })}</select></label>
    {owed && <div className="q-facts"><span>On lui doit maintenant <b>{money(owed.now)}</b></span>{owed.later > 0 && <span>Travaux en cours : <b>{money(owed.later)}</b> à payer à la fin</span>}{owed.now > 0 && <button type="button" onClick={() => set('amount', String(owed.now))}>Tout payer : {money(owed.now)}</button>}</div>}
    <Money label="Combien ?" value={d.amount} onChange={(v) => set('amount', v)} />
    <Site s={s} value={d.projectId} onChange={(v) => set('projectId', v)} optional="Tous ses chantiers" />
    <Box s={s} value={d.accountId} amount={d.amount} onChange={(v) => set('accountId', v)} />
    <Choice value={d.method} options={METHODS} onChange={(v) => set('method', v)} />
    <label>Pour quoi ? (facultatif)<input value={d.note} placeholder="Avance, journée, prime…" onChange={(e) => set('note', e.target.value)} /></label>
    {plan.length > 0 && <div className="q-plan"><b>Ce qui sera enregistré</b>{plan.filter((a) => a.type === 'teamPayment').map((a) => { const t = find(s, 'tasks', a.data.taskId) || plan.find((x) => x.data.id === a.data.taskId)?.data; return <span key={a.data.id}>{money(a.data.amount)} · {t?.description} · {find(s, 'projects', t?.projectId)?.name}</span>; })}</div>}
    {err && <p className="error" role="alert">{err}</p>}
    <button className="primary wide big" type="submit"><CheckCircle size={22} />Enregistrer le paiement</button>
  </form>;
}

export function PaySupplier({ s, data, act, done }) {
  const [d, setD] = useState({ supplierId: '', newName: '', amount: '', projectId: '', accountId: mainBox(s)?.id || '', method: 'Espèces', description: '', ...data });
  const [err, setErr] = useState('');
  const set = (k, v) => setD((p) => ({ ...p, [k]: v }));
  const sup = find(s, 'suppliers', d.supplierId);
  const owed = sup ? owedToSupplier(s, sup.id) : 0;
  const save = (e) => {
    e.preventDefault(); setErr('');
    let supplierId = d.supplierId;
    if (supplierId === 'new') {
      if (!d.newName.trim()) return setErr('Écrivez le nom du fournisseur.');
      supplierId = uid();
      if (!act({ type: 'save', table: 'suppliers', data: { id: supplierId, name: d.newName.trim() } })) return;
    }
    if (!supplierId) return setErr('Choisissez le fournisseur.');
    if (!(n(d.amount) > 0)) return setErr('Indiquez le montant payé.');
    const name = supplierId === 'new' ? d.newName : (find(s, 'suppliers', supplierId)?.name || d.newName);
    if (act({ type: 'save', table: 'expenses', data: { id: uid(), amount: Math.round(n(d.amount)), description: d.description.trim() || 'Paiement ' + name, scope: d.projectId ? 'Chantier' : 'Entreprise', projectId: d.projectId, accountId: d.accountId, category: 'Matériaux', method: d.method, supplierId, date: today() } })) done();
  };
  return <form onSubmit={save} className="q-form">
    <label>Quel fournisseur ?<select value={d.supplierId} onChange={(e) => set('supplierId', e.target.value)}><option value="">Choisir…</option>{(s.suppliers || []).filter((x) => !x.void).map((x) => { const o = owedToSupplier(s, x.id); return <option key={x.id} value={x.id}>{x.name}{o ? ' — livré non payé ' + money(o) : ''}</option>; })}<option value="new">+ Nouveau fournisseur</option></select></label>
    {d.supplierId === 'new' && <label>Nom du fournisseur<input autoFocus value={d.newName} onChange={(e) => set('newName', e.target.value)} /></label>}
    {owed > 0 && <div className="q-facts"><span>Livré et pas encore payé : <b>{money(owed)}</b></span><button type="button" onClick={() => set('amount', String(owed))}>Tout payer : {money(owed)}</button></div>}
    <Money label="Combien ?" value={d.amount} onChange={(v) => set('amount', v)} />
    <label>Pour quoi ? (facultatif)<input value={d.description} placeholder="Ciment, fer, sable…" onChange={(e) => set('description', e.target.value)} /></label>
    <Site s={s} value={d.projectId} onChange={(v) => set('projectId', v)} optional="Pas de chantier précis" />
    <Box s={s} value={d.accountId} amount={d.amount} onChange={(v) => set('accountId', v)} />
    <Choice value={d.method} options={METHODS} onChange={(v) => set('method', v)} />
    {err && <p className="error" role="alert">{err}</p>}
    <button className="primary wide big" type="submit"><CheckCircle size={22} />Enregistrer le paiement</button>
  </form>;
}

const JOBS = ['Ouvrier', 'Maçon', 'Manœuvre', 'Chef de chantier', 'Ferrailleur', 'Électricien', 'Plombier', 'Peintre'];
export function Teammate({ s, data, act, done }) {
  const [d, setD] = useState({ name: '', phone: '', role: 'Ouvrier', projectId: '', work: '', agreedAmount: '', ...data });
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState(null);
  const set = (k, v) => setD((p) => ({ ...p, [k]: v }));
  const save = (e) => {
    e.preventDefault(); setErr('');
    if (!d.name.trim()) return setErr('Écrivez son nom.');
    if (n(d.agreedAmount) > 0 && !d.projectId) return setErr('Choisissez le chantier du travail convenu.');
    const id = uid();
    if (!act({ type: 'save', table: 'employees', data: { id, name: d.name.trim(), phone: d.phone.trim(), role: d.role, specialty: '' } })) return;
    if (d.projectId && (n(d.agreedAmount) > 0 || d.work.trim())) act({ type: 'save', table: 'tasks', data: { id: uid(), employeeId: id, projectId: d.projectId, description: d.work.trim() || d.role + ' – ' + (find(s, 'projects', d.projectId)?.name || ''), agreedAmount: Math.round(n(d.agreedAmount)), status: 'En cours', startDate: today() } });
    setSaved({ ...d, id });
  };
  if (saved) return <GiveApp person={saved} done={done} />;
  return <form onSubmit={save} className="q-form">
    <label>Son nom<input autoFocus required value={d.name} onChange={(e) => set('name', e.target.value)} placeholder="Ex. Ibrahima Sow" /></label>
    <label>Son téléphone<input type="tel" inputMode="tel" value={d.phone} onChange={(e) => set('phone', e.target.value)} placeholder="Ex. 76 00 00 00" /></label>
    <b className="q-label">Son métier</b>
    <Choice value={d.role} options={JOBS} onChange={(v) => set('role', v)} />
    {s.projects.length > 0 && <Site s={s} value={d.projectId} onChange={(v) => set('projectId', v)} label="Sur quel chantier ? (facultatif)" optional="Pas encore" />}
    {d.projectId && <><label>Travail convenu (facultatif)<input value={d.work} placeholder="Ex. Coffrage de la dalle" onChange={(e) => set('work', e.target.value)} /></label><Money label="Prix convenu pour ce travail (facultatif)" value={d.agreedAmount} onChange={(v) => set('agreedAmount', v)} /></>}
    {err && <p className="error" role="alert">{err}</p>}
    <button className="primary wide big" type="submit"><UserPlus size={22} />Ajouter à l’équipe</button>
  </form>;
}

// Après l'ajout : proposer de lui donner l'application, par WhatsApp ou QR code.
function GiveApp({ person, done }) {
  const [state, setState] = useState('ask');
  const [link, setLink] = useState('');
  const [err, setErr] = useState('');
  const first = person.name.split(' ')[0];
  const give = async () => {
    setState('busy'); setErr('');
    try {
      const role = person.role === 'Chef de chantier' ? 'chef' : 'ouvrier';
      const made = await api('/api/users', { method: 'POST', body: { name: person.name, role, employeeId: person.id, projectIds: person.projectId ? [person.projectId] : [] } });
      const inv = await api(`/api/users/${made.user.id}/invite`, { method: 'POST' });
      setLink(inviteUrl(inv.token)); setState('link');
    } catch (x) { setErr(x.status === 401 || x.status === 403 ? 'Il faut être connecté en ligne avec le compte de la direction. Ouvrez Paramètres › Équipe & accès.' : x.message); setState('ask'); }
  };
  const phone = String(person.phone || '').replace(/\D/g, '');
  const text = `Bonjour ${first}, voici ton accès à l’application du chantier. Ouvre ce lien une seule fois sur ton téléphone : ${link}`;
  return <div className="q-form q-done">
    <p className="q-ok"><CheckCircle size={40} weight="fill" /><b>{person.name} est dans l’équipe.</b></p>
    {state !== 'link' && <>
      <p>Voulez-vous lui donner l’application sur son téléphone ? Il pourra noter ses dépenses et voir son chantier.</p>
      {DEMO ? <p className="info">Dans la démonstration, l’envoi d’accès est désactivé. Dans la vraie application, vous recevez ici un lien à lui envoyer par WhatsApp.</p>
        : <button className="primary wide big" disabled={state === 'busy'} onClick={give}><WhatsappLogo size={22} />{state === 'busy' ? 'Préparation…' : 'Oui, lui envoyer l’accès'}</button>}
      {err && <p className="error" role="alert">{err}</p>}
      <button className="secondary wide" onClick={done}>Non, plus tard</button>
    </>}
    {state === 'link' && <>
      <a className="primary wide big" href={(phone ? 'https://wa.me/' + phone : 'https://wa.me/') + '?text=' + encodeURIComponent(text)} target="_blank" rel="noreferrer"><WhatsappLogo size={22} />Envoyer par WhatsApp</a>
      <p className="subtle">Ou faites-lui scanner ce code (valable 7 jours, une seule fois) :</p>
      <img className="q-qr" src={qrImage(link)} alt={'Code d’accès de ' + person.name} />
      <button className="secondary wide" onClick={() => navigator.clipboard?.writeText(link)}><Copy size={18} />Copier le lien</button>
      <button className="text wide" onClick={done}>Terminé</button>
    </>}
  </div>;
}

// Petite estimation de catégorie à partir des mots dits.
function categoryOf(text) {
  const t = String(text || '').toLowerCase();
  if (/gasoil|essence|carburant/.test(t)) return 'Carburant';
  if (/transport|taxi|camion|livraison/.test(t)) return 'Transport';
  if (/repas|nourriture|manger|eau/.test(t)) return 'Nourriture / divers';
  if (/location|louer/.test(t)) return 'Location matériel';
  return 'Matériaux';
}
// Ouvre le bon formulaire, rempli avec ce qui a été compris.
export function openFromVoice(r, s, open) {
  const box = mainBox(s)?.id || '';
  const amount = r.amount ? String(r.amount) : '';
  switch (r.kind) {
    case 'expense': return open('expenses', { amount, description: r.description, scope: r.projectId ? 'Chantier' : 'Entreprise', projectId: r.projectId, accountId: box, category: categoryOf(r.said) });
    case 'payWorker': return open('payWorker', { employeeId: r.employeeId, amount, projectId: r.projectId });
    case 'paySupplier': return open('paySupplier', { supplierId: r.supplierId, amount, projectId: r.projectId });
    case 'teammate': return open('teammate', { name: r.name, role: r.role, projectId: r.projectId });
    case 'project': return open('projects', { name: r.name, ...(r.clientId ? { clientId: r.clientId } : {}) });
    case 'note': return open('journal', { projectId: r.projectId || s.projects.find((p) => p.status !== 'Terminé')?.id || '', note: r.note, kind: 'Avancement', date: today() });
    case 'received': { const inv = active(s.invoices).find((i) => i.clientId === r.clientId && due(s, i) > 0); return inv ? open('payment', { invoiceId: inv.id, amount: amount || String(due(s, inv)), accountId: box }) : open('start'); }
    default: return null;
  }
}

const Recognition = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
export const canListen = !!Recognition;
export function Voice({ s, open, close }) {
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const [err, setErr] = useState('');
  const rec = useRef(null);
  const listen = () => {
    if (!Recognition) return;
    setErr(''); setText('');
    const r = new Recognition();
    r.lang = 'fr-FR'; r.interimResults = true; r.maxAlternatives = 1; r.continuous = false;
    r.onresult = (e) => setText(Array.from(e.results).map((x) => x[0].transcript).join(' '));
    r.onerror = (e) => setErr(e.error === 'not-allowed' ? 'Autorisez le micro pour cette application, puis réessayez.' : e.error === 'no-speech' ? 'Je n’ai rien entendu. Touchez le micro et parlez.' : e.error === 'network' ? 'La reconnaissance de la voix demande Internet.' : 'Le micro n’a pas marché. Vous pouvez écrire la phrase.');
    r.onend = () => setListening(false);
    rec.current = r; setListening(true);
    try { r.start(); } catch { setListening(false); }
  };
  useEffect(() => () => rec.current?.abort?.(), []);
  useEffect(() => { if (Recognition) listen(); }, []);
  const result = text.trim() ? parseVoice(text, s) : null;
  return <div className="q-form q-voice">
    {Recognition ? <button type="button" className={'q-mic' + (listening ? ' on' : '')} onClick={() => listening ? rec.current?.stop() : listen()} aria-label={listening ? 'Arrêter' : 'Parler'}>{listening ? <Stop size={44} weight="fill" /> : <Microphone size={44} weight="fill" />}</button>
      : <p className="info">Ce téléphone ne permet pas la dictée ici. Écrivez la phrase, ou utilisez le micro du clavier.</p>}
    <p className="subtle center">{listening ? 'Je vous écoute…' : 'Touchez le micro et parlez.'}</p>
    <label>Ce que j’ai compris<textarea rows="2" value={text} onChange={(e) => { setErr(''); setText(e.target.value); }} placeholder="Ex. dépense 50 000 ciment chantier villa" /></label>
    {err && <p className="error" role="alert">{err}</p>}
    {result && <p className={'q-plan' + (result.kind === 'unknown' ? ' warn' : '')}>{describe(result, s)}</p>}
    {result && result.kind !== 'unknown' && <button className="primary wide big" onClick={() => openFromVoice(result, s, open)}><CheckCircle size={22} />Continuer</button>}
    <div className="q-examples"><b>Exemples</b>
      <span><Receipt size={16} />« dépense 50 000 ciment chantier villa »</span>
      <span><HardHat size={16} />« payer Moussa 20 000 »</span>
      <span><Truck size={16} />« payer la quincaillerie 300 000 »</span>
      <span><UserPlus size={16} />« nouvel ouvrier Ibrahima Sow »</span>
      <span><Download size={16} />« Mme Coulibaly a payé 2 millions »</span>
      <span><NotePencil size={16} />« note la dalle est coulée chantier villa »</span>
    </div>
    <button type="button" className="text wide" onClick={close}>Annuler</button>
  </div>;
}

export function Quick({ kind, s, data, act, done, open, close }) {
  if (kind === 'payWorker') return <PayWorker s={s} data={data} act={act} done={done} />;
  if (kind === 'paySupplier') return <PaySupplier s={s} data={data} act={act} done={done} />;
  if (kind === 'teammate') return <Teammate s={s} data={data} act={act} done={done} />;
  if (kind === 'exportPay') return <ExportPay s={s} data={data} />;
  return <Voice s={s} open={open} close={close} />;
}

// Fiche complète d'un membre de l'équipe : tout ce qui le concerne sur un seul écran.
const day = (d) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '');
export function WorkerFile({ s, x, nav, open }) {
  const f = workerFile(s, x.id, (id) => balance(s, id));
  const t = f.totals;
  const tel = String(x.phone || '').replace(/[^\d+]/g, '');
  const statusClass = (st) => st === 'Terminé' ? 'done' : st === 'En cours' ? 'run' : 'todo';
  return <div className="wf">
    <div className="wf-head"><div><h2>{x.name}</h2><p className="subtle">{[x.role, x.specialty].filter(Boolean).join(' · ') || 'Équipe'}</p></div>
      {tel && <div className="wf-contact"><a className="icon-link" href={'tel:' + tel} aria-label="Appeler"><Phone size={22} /></a><a className="icon-link" href={'https://wa.me/' + tel.replace('+', '')} target="_blank" rel="noreferrer" aria-label="WhatsApp"><WhatsappLogo size={22} /></a></div>}</div>

    <div className="wf-tiles">
      <div className="wf-tile paid"><small>Déjà payé</small><b>{money(t.paid)}</b><span>{f.payments.length} paiement{f.payments.length > 1 ? 's' : ''}</span></div>
      <div className={'wf-tile ' + (t.owedNow ? 'owe' : '')}><small>À payer maintenant</small><b>{money(t.owedNow)}</b><span>travaux terminés</span></div>
      <div className="wf-tile"><small>À payer plus tard</small><b>{money(t.later)}</b><span>travaux en cours</span></div>
      <div className="wf-tile"><small>Total convenu</small><b>{money(t.agreed)}</b><span>{f.tasks.length} tâche{f.tasks.length > 1 ? 's' : ''}, {t.todo} à finir</span></div>
    </div>

    <div className="q-big"><button className="primary" onClick={() => open('payWorker', { employeeId: x.id, amount: t.owedNow ? String(t.owedNow) : '' })}><Wallet size={22} />Payer {x.name.split(' ')[0]}</button><button className="secondary" onClick={() => open('tasks', { employeeId: x.id })}><Plus size={22} />Nouvelle tâche</button><button className="secondary" onClick={() => sendStatement(s, x).catch(() => {})}><FilePdf size={22} />Envoyer son relevé PDF</button><button className="secondary" onClick={() => open('exportPay', { kind: 'workers', personId: x.id })}><FileXls size={22} />Exporter ses paiements</button></div>

    <section><h3>Ses chantiers ({f.sites.length})</h3>
      {!f.sites.length && <p className="subtle">Aucun chantier pour l’instant. Touchez « Nouvelle tâche » pour l’affecter.</p>}
      {f.sites.map((p) => <button key={p.id} className="wf-site" onClick={() => nav('projects', p.id)}>
        <span className="wf-site-head"><b>{p.name}</b>{p.manages && <em className="tag">Chef · tient la caisse</em>}{p.status === 'Terminé' && <em className="tag">Terminé</em>}</span>
        <span className="wf-nums"><span>Convenu<b>{money(p.agreed)}</b></span><span>Payé<b>{money(p.paid)}</b></span><span>Reste<b className={p.left ? 'owe' : ''}>{money(p.left)}</b></span></span>
        <small>{p.tasks ? p.tasksDone + ' tâche(s) finie(s) sur ' + p.tasks : 'Gère le chantier'}</small><CaretRight size={18} />
      </button>)}
    </section>

    {f.boxes.length > 0 && <section><h3>Caisses qu’il tient</h3>{f.boxes.map((b) => <button key={b.id} className="wf-row" onClick={() => nav('accounts', b.id)}><span><b>{b.name}</b><small>Argent qu’il a en main</small></span><b>{money(b.balance)}</b></button>)}</section>}

    <section><h3>Ses tâches ({f.tasks.length})</h3>
      {!f.tasks.length && <p className="subtle">Aucune tâche.</p>}
      {f.tasks.map((k) => <button key={k.id} className="wf-row" onClick={() => nav('tasks', k.id)}>
        <span><b>{k.description}</b><small>{k.project}{k.expectedEndDate ? ' · fin prévue ' + day(k.expectedEndDate) : ''}</small><small>Convenu {money(k.agreed)} · payé {money(k.paid)}</small></span>
        <span className="wf-right"><em className={'wf-st ' + statusClass(k.status)}>{k.status}</em>{k.left > 0 && <b className={k.status === 'Terminé' ? 'owe' : ''}>reste {money(k.left)}</b>}</span>
      </button>)}
    </section>

    <section><h3>Paiements reçus ({f.payments.length})</h3>
      {!f.payments.length && <p className="subtle">Aucun paiement pour l’instant.</p>}
      {f.payments.length > 0 && <p className="subtle">Touchez un paiement pour envoyer son reçu PDF.</p>}
      {f.payments.map((y) => <button key={y.id} className="wf-row" onClick={() => sendReceipt(s, [y.id], x).catch(() => {})}>
        <span><b>{day(y.date)}</b><small>{y.task} · {y.project}</small><small>{y.method}</small></span><span className="wf-right"><b className="paid">{money(y.amount)}</b><small className="wf-pdf"><FilePdf size={16} />Reçu</small></span>
      </button>)}
      {f.payments.length > 0 && <p className="wf-total">Total reçu : <b>{money(t.paid)}</b></p>}
    </section>

    <div className="chips"><button onClick={() => open('employees', x)}>Modifier sa fiche</button></div>
  </div>;
}

// Envoi d'un reçu ou d'un relevé : la feuille de partage du téléphone (WhatsApp, e-mail…), sinon téléchargement.
export async function sendReceipt(s, ids, worker) {
  const r = receiptPdf(s, ids);
  const first = (worker?.name || r.name || '').split(' ')[0];
  return sharePdf(r.bytes, r.filename, `Bonjour ${first}, voici ton reçu de paiement de ${money(r.total)}.`);
}
export async function sendStatement(s, worker) {
  const r = statementPdf(s, worker.id, (id) => balance(s, id));
  return sharePdf(r.bytes, r.filename, `Bonjour ${worker.name.split(' ')[0]}, voici ton relevé : ce que tu as reçu et ce qui reste à payer.`);
}
function PaidScreen({ s, ids, worker, done }) {
  const [msg, setMsg] = useState('');
  const total = sum(active(s.teamPayments).filter((p) => ids.includes(p.id)));
  const first = (worker?.name || '').split(' ')[0];
  const send = async () => { try { const r = await sendReceipt(s, ids, worker); setMsg(r === 'shared' ? 'Reçu envoyé.' : r === 'downloaded' ? 'Reçu téléchargé : envoyez-le depuis vos fichiers.' : ''); } catch (x) { setMsg(x.message); } };
  const phone = String(worker?.phone || '').replace(/\D/g, '');
  return <div className="q-form q-done">
    <p className="q-ok"><CheckCircle size={40} weight="fill" /><b>{money(total)} payés à {worker?.name}</b></p>
    <p>Le reçu PDF est prêt. Envoyez-le à {first} (WhatsApp, e-mail…). S’il a l’application, il voit déjà ce paiement.</p>
    <button className="primary wide big" onClick={send}><FilePdf size={22} />Envoyer le reçu PDF à {first}</button>
    {phone && <a className="secondary wide" href={'https://wa.me/' + phone + '?text=' + encodeURIComponent(`Bonjour ${first}, tu as reçu ${money(total)}. Ton reçu PDF suit.`)} target="_blank" rel="noreferrer"><WhatsappLogo size={20} />Lui écrire sur WhatsApp</a>}
    {msg && <p className="subtle">{msg}</p>}
    <button className="text wide" onClick={done}>Terminé</button>
  </div>;
}

// Export des paiements : on choisit la période, le type, la personne ; Excel ou PDF.
const PERIODS = [['month', 'Ce mois'], ['lastMonth', 'Mois dernier'], ['quarter', 'Ce trimestre'], ['year', 'Cette année'], ['lastYear', 'Année dernière'], ['all', 'Tout'], ['custom', 'Choisir les dates']];
const PEOPLE = { workers: ['employees', 'Quel ouvrier ?', 'Tous les ouvriers'], suppliers: ['suppliers', 'Quel fournisseur ?', 'Tous les fournisseurs'], clients: ['clients', 'Quel client ?', 'Tous les clients'] };
export function ExportPay({ s, data }) {
  const [d, setD] = useState({ preset: 'month', from: period('month').from, to: period('month').to, kind: 'all', personId: '', projectId: '', ...data });
  const [msg, setMsg] = useState('');
  const set = (k, v) => setD((p) => ({ ...p, [k]: v, ...(k === 'kind' ? { personId: '' } : {}) }));
  const pick = (key) => { const p = period(key); setD((x) => ({ ...x, preset: key, ...(key === 'custom' ? {} : { from: p.from, to: p.to }) })); };
  const rows = paymentRows(s, d);
  const t = totalsOf(rows);
  const people = PEOPLE[d.kind];
  const who = people ? (s[people[0]] || []).find((x) => x.id === d.personId)?.name || '' : '';
  const opts = { from: d.from, to: d.to, kind: d.kind, who };
  const go = async (type) => {
    setMsg('');
    try {
      const r = type === 'pdf'
        ? await shareFile(paymentsPdf(s, rows, opts), exportName('pdf', opts), 'application/pdf')
        : await shareFile(new TextEncoder().encode(paymentsCsv(rows)), exportName('csv', opts), 'text/csv');
      setMsg(r === 'downloaded' ? 'Fichier téléchargé.' : r === 'shared' ? 'Fichier envoyé.' : '');
    } catch (x) { setMsg(x.message); }
  };
  return <div className="q-form">
    <b className="q-label">Période</b>
    <div className="q-choice">{PERIODS.map(([k, l]) => <button type="button" key={k} className={d.preset === k ? 'on' : ''} onClick={() => pick(k)}>{l}</button>)}</div>
    {d.preset === 'custom' && <div className="q-dates"><label>Du<input type="date" value={d.from} onChange={(e) => set('from', e.target.value)} /></label><label>Au<input type="date" value={d.to} onChange={(e) => set('to', e.target.value)} /></label></div>}
    <label>Quels paiements ?<select value={d.kind} onChange={(e) => set('kind', e.target.value)}>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
    {people && <label>{people[1]}<select value={d.personId} onChange={(e) => set('personId', e.target.value)}><option value="">{people[2]}</option>{(s[people[0]] || []).filter((x) => !x.void).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
    <label>Chantier<select value={d.projectId} onChange={(e) => set('projectId', e.target.value)}><option value="">Tous les chantiers</option>{s.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    <div className="q-facts"><span><b>{t.count}</b> paiement{t.count > 1 ? 's' : ''} {periodText(d.from, d.to)}</span><span>Sorties : <b className="owe">{money(t.out)}</b></span>{t.in > 0 && <span>Entrées : <b className="paid">{money(t.in)}</b></span>}</div>
    <div className="q-big"><button className="primary" disabled={!rows.length} onClick={() => go('xls')}><FileXls size={22} />Excel</button><button className="secondary" disabled={!rows.length} onClick={() => go('pdf')}><FilePdf size={22} />PDF</button></div>
    {msg && <p className="subtle">{msg}</p>}
    <label className="q-check"><input type="checkbox" checked={!!d.withVoid} onChange={(e) => set('withVoid', e.target.checked)} />Inclure les paiements annulés (barrés, non comptés)</label>
    <p className="subtle">Rien n’est jamais effacé : un paiement ne peut qu’être annulé, avec un motif, et il reste dans l’historique. Vous pouvez exporter n’importe quelle période, depuis le premier jour.</p>
  </div>;
}
