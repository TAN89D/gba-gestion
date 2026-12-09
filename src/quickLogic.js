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

