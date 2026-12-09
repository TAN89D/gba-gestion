// Calculs des écrans simples (payer un ouvrier, payer un fournisseur), sans interface, pour pouvoir les tester.
import { apply, uid, today, active, sum } from './domain.js';

const n = (x) => Number(x) || 0;
const paidOn = (s, taskId) => sum(active(s.teamPayments).filter((x) => x.taskId === taskId));
// Ce qu'il reste à payer sur chaque tâche d'un ouvrier : d'abord les travaux finis, puis les plus anciens.
export function workerTasks(s, employeeId, projectId = '') {
  return s.tasks.filter((t) => t.employeeId === employeeId && (!projectId || t.projectId === projectId))
    .map((t) => ({ task: t, left: Math.max(0, n(t.agreedAmount) - paidOn(s, t.id)) }))
    .filter((x) => x.left > 0)
    .sort((a, b) => (b.task.status === 'Terminé') - (a.task.status === 'Terminé') || String(a.task.startDate || a.task.date || '').localeCompare(String(b.task.startDate || b.task.date || '')));
}
export function owedToWorker(s, employeeId) {
  const rows = workerTasks(s, employeeId);
  return { now: sum(rows.filter((x) => x.task.status === 'Terminé').map((x) => ({ amount: x.left }))), later: sum(rows.filter((x) => x.task.status !== 'Terminé').map((x) => ({ amount: x.left }))) };
}

// Transforme « payer tant à tel ouvrier » en opérations : on solde ses tâches dans l'ordre,
// et s'il reste de l'argent (avance, journée, prime), on crée une tâche « Paiement direct » déjà terminée.
export function workerPaymentActions(s, { employeeId, amount, projectId, accountId, method, note }) {
  const total = Math.round(n(amount));
  if (!employeeId) throw Error('Choisissez l’ouvrier.');
  if (!(total > 0)) throw Error('Indiquez le montant versé.');
  if (!accountId) throw Error('Choisissez la caisse d’où sort l’argent.');
  const actions = [];
  let rest = total;
  for (const { task, left } of workerTasks(s, employeeId, projectId)) {
    if (!rest) break;
    const part = Math.min(rest, left);
    actions.push({ type: 'teamPayment', data: { id: uid(), taskId: task.id, accountId, amount: part, method, date: today(), reference: note || '' } });
    rest -= part;
  }
  if (rest > 0) {
    const project = projectId || s.tasks.filter((t) => t.employeeId === employeeId).slice(-1)[0]?.projectId || '';
    if (!project) throw Error('Choisissez le chantier pour lequel vous payez.');
    const taskId = uid();
    actions.push({ type: 'save', table: 'tasks', data: { id: taskId, employeeId, projectId: project, description: note?.trim() || 'Paiement direct du ' + today().split('-').reverse().join('/'), agreedAmount: rest, status: 'Terminé', startDate: today() } });
    actions.push({ type: 'teamPayment', data: { id: uid(), taskId, accountId, amount: rest, method, date: today(), reference: '' } });
  }
  // On vérifie tout avant d'enregistrer quoi que ce soit.
  let next = s;
  for (const a of actions) next = apply(next, a);
  return actions;
}

// Ce qui a été livré par un fournisseur et pas encore payé.
export function owedToSupplier(s, supplierId) {
  const delivered = sum((s.orders || []).filter((o) => o.supplierId === supplierId && !o.void && o.status === 'Reçu'));
  const paidOut = sum(active(s.expenses).filter((x) => x.supplierId === supplierId));
  return Math.max(0, delivered - paidOut);
}


// Tout sur un membre de l'équipe : ses chantiers, ses tâches, ce qu'il a reçu, ce qu'on lui doit, les caisses qu'il tient.
export function workerFile(s, employeeId, balanceOf = () => 0) {
  const projectName = (id) => (s.projects.find((p) => p.id === id) || {}).name || 'Chantier supprimé';
  const pays = active(s.teamPayments).filter((x) => x.employeeId === employeeId);
  const tasks = s.tasks.filter((t) => t.employeeId === employeeId).map((t) => {
    const paid = sum(pays.filter((x) => x.taskId === t.id));
    const agreed = n(t.agreedAmount);
    return { id: t.id, description: t.description || 'Tâche', projectId: t.projectId, project: projectName(t.projectId), status: t.status || 'À faire', agreed, paid, left: Math.max(0, agreed - paid), startDate: t.startDate || '', expectedEndDate: t.expectedEndDate || '' };
  }).sort((a, b) => (a.status === 'Terminé') - (b.status === 'Terminé') || String(b.startDate).localeCompare(String(a.startDate)));
  const boxes = s.accounts.filter((a) => a.holderId === employeeId && !a.void).map((a) => ({ id: a.id, name: a.name, projectId: a.projectId || '', balance: balanceOf(a.id) }));
  const ids = [...new Set([...tasks.map((t) => t.projectId), ...boxes.map((b) => b.projectId).filter(Boolean)])];
  const sites = ids.map((id) => {
    const mine = tasks.filter((t) => t.projectId === id);
    const p = s.projects.find((x) => x.id === id) || {};
    return { id, name: projectName(id), status: p.status || '', manages: boxes.some((b) => b.projectId === id), tasks: mine.length, tasksDone: mine.filter((t) => t.status === 'Terminé').length, agreed: sum(mine.map((t) => ({ amount: t.agreed }))), paid: sum(mine.map((t) => ({ amount: t.paid }))), left: sum(mine.map((t) => ({ amount: t.left }))) };
  }).sort((a, b) => (a.status === 'Terminé') - (b.status === 'Terminé') || a.name.localeCompare(b.name, 'fr'));
  const payments = pays.map((x) => ({ id: x.id, date: x.date || '', amount: n(x.amount), method: x.method || '', task: (tasks.find((t) => t.id === x.taskId) || {}).description || '', project: projectName(x.projectId) }))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const owedNow = sum(tasks.filter((t) => t.status === 'Terminé').map((t) => ({ amount: t.left })));
  const later = sum(tasks.filter((t) => t.status !== 'Terminé').map((t) => ({ amount: t.left })));
  return {
    totals: { agreed: sum(tasks.map((t) => ({ amount: t.agreed }))), paid: sum(payments), owedNow, later, left: owedNow + later, todo: tasks.filter((t) => t.status !== 'Terminé').length },
    sites, tasks, payments, boxes,
  };
}
