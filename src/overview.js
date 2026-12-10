// Situation de l'entreprise en un coup d'œil, pour l'accueil du dirigeant et le point du matin.
// Tout est calculé à partir des données déjà saisies : rien de plus à remplir.
import { active, sum, docHT, due, balance, projectStats, overdue, today, find } from './domain.js';

const n = (v) => Number(v) || 0;
const pos = (v) => Math.max(0, Math.round(n(v)));
const isOpen = (p) => !['Terminé', 'Supprimé'].includes(p.status);

export function overview(s, now = today()) {
  // 1. Ce qui est gagné : l'argent reçu des clients moins l'argent sorti pour les chantiers et l'entreprise.
  const received = sum(active(s.payments));
  const spentExpenses = sum(active(s.expenses));
  const spentTeam = sum(active(s.teamPayments));
  const spent = spentExpenses + spentTeam;
  const cash = s.accounts.reduce((t, a) => t + balance(s, a.id), 0);

  // 2. Ce que les clients doivent (factures non réglées), dont la part en retard.
  const owedToMe = active(s.invoices).reduce((t, i) => t + due(s, i), 0);
  const late = overdue(s, now);
  const lateTotal = late.reduce((t, x) => t + n(x.amount), 0);
  const byClient = new Map();
  for (const i of active(s.invoices)) {
    const left = due(s, i);
    if (left > 0) byClient.set(i.clientId, (byClient.get(i.clientId) || 0) + left);
  }
  const debtors = [...byClient].map(([id, amount]) => ({ id, name: find(s, 'clients', id)?.name || 'Client', amount })).sort((a, b) => b.amount - a.amount);

  // 3. Ce que je dois : ouvriers (tâches terminées pas encore payées) et fournisseurs (livrés pas encore payés).
  //    Ce qui reste à payer plus tard : tâches en cours et commandes pas encore livrées.
  const paidOnTask = new Map();
  for (const p of active(s.teamPayments)) paidOnTask.set(p.taskId, (paidOnTask.get(p.taskId) || 0) + n(p.amount));
  let workersNow = 0, workersLater = 0;
  const workerDebts = new Map();
  for (const t of s.tasks) {
    const left = pos(n(t.agreedAmount) - (paidOnTask.get(t.id) || 0));
    if (!left) continue;
    if (t.status === 'Terminé') {
      workersNow += left;
      workerDebts.set(t.employeeId, (workerDebts.get(t.employeeId) || 0) + left);
    } else workersLater += left;
  }
  const suppliers = [];
  let suppliersNow = 0, suppliersLater = 0;
  for (const sup of s.suppliers) {
    const orders = s.orders.filter((o) => o.supplierId === sup.id && !o.void && o.status !== 'À commander');
    const delivered = sum(orders.filter((o) => o.status === 'Reçu'));
    const pending = sum(orders.filter((o) => o.status !== 'Reçu'));
    const paid = sum(active(s.expenses).filter((x) => x.supplierId === sup.id));
    const now_ = pos(delivered - paid);
    const later = pos(delivered + pending - paid) - now_;
    if (now_) suppliers.push({ id: sup.id, name: sup.name, amount: now_ });
    suppliersNow += now_;
    suppliersLater += later;
  }
  suppliers.sort((a, b) => b.amount - a.amount);
  const workers = [...workerDebts].map(([id, amount]) => ({ id, name: find(s, 'employees', id)?.name || 'Ouvrier', amount })).sort((a, b) => b.amount - a.amount);

  // 4. Chantiers en cours : avancement, argent, budget, retard.
  const sites = s.projects.filter(isOpen).map((p) => {
    const st = projectStats(s, p.id);
    const tasks = s.tasks.filter((t) => t.projectId === p.id);
    const lateTasks = tasks.filter((t) => t.status !== 'Terminé' && t.expectedEndDate && t.expectedEndDate < now).length;
    const used = st.budget > 0 ? Math.round((st.forecast / st.budget) * 100) : 0;
    const lateSite = !!(p.expectedEndDate && p.expectedEndDate < now && n(p.progress) < 100);
    const budgetLeft = st.budget > 0 ? pos(st.budget - st.forecast) : 0;
    const flags = [];
    if (st.budget > 0 && st.forecast > st.budget) flags.push('Budget dépassé');
    if (lateSite) flags.push('En retard');
    else if (lateTasks) flags.push(lateTasks + ' tâche' + (lateTasks > 1 ? 's' : '') + ' en retard');
    if (st.due > 0 && late.some((x) => x.invoice?.projectId === p.id)) flags.push('Paiement client en retard');
    return {
      id: p.id, name: p.name, client: find(s, 'clients', p.clientId)?.name || '', status: p.status || '', progress: pos(p.progress),
      contract: pos(p.contractAmount), received: st.received, toCollect: st.due, cost: st.cost, budget: st.budget, budgetUsed: used, budgetLeft,
      margin: st.margin,
      // Ce que le chantier devrait rapporter une fois fini : contrat moins le plus grand du budget prévu et du coût déjà engagé.
      planned: pos(p.contractAmount) > 0 ? pos(p.contractAmount) - Math.max(st.budget, st.forecast) : null,
      tasks: tasks.length, tasksDone: tasks.filter((t) => t.status === 'Terminé').length, lateTasks, flags,
    };
  }).sort((a, b) => b.flags.length - a.flags.length || a.name.localeCompare(b.name, 'fr'));

  // 5. Travaux : tâches finies, en cours, à faire et en retard (chantiers en cours).
  const openIds = new Set(sites.map((x) => x.id));
  const openTasks = s.tasks.filter((t) => openIds.has(t.projectId));
  const tasks = {
    done: openTasks.filter((t) => t.status === 'Terminé').length,
    running: openTasks.filter((t) => t.status === 'En cours').length,
    todo: openTasks.filter((t) => !['Terminé', 'En cours'].includes(t.status)).length,
    late: openTasks.filter((t) => t.status !== 'Terminé' && t.expectedEndDate && t.expectedEndDate < now).length,
  };
  const weight = sites.reduce((t, x) => t + (x.contract || 1), 0);
  const progress = sites.length ? Math.round(sites.reduce((t, x) => t + x.progress * (x.contract || 1), 0) / weight) : 0;

  // Marge prévue des chantiers en cours (contrat ou facturé HT, moins le coût engagé).
  const margin = sites.reduce((t, x) => t + x.margin, 0);
  const budgetLeft = sites.reduce((t, x) => t + x.budgetLeft, 0);
  const iOwe = workersNow + suppliersNow;
  const toSpend = workersLater + suppliersLater;

  return {
    earned: { received, spent, profit: received - spent, margin, planned: sites.reduce((t, x) => t + (x.planned ?? 0), 0), plannedSites: sites.filter((x) => x.planned != null).map((x) => ({ name: x.name, amount: x.planned, noBudget: !x.budget })) },
    cash,
    owedToMe: { total: owedToMe, late: lateTotal, lateCount: late.length, debtors: debtors.slice(0, 5) },
    iOwe: { total: iOwe, workers: workersNow, suppliers: suppliersNow, workerList: workers.slice(0, 5), supplierList: suppliers.slice(0, 5) },
    toSpend: { total: toSpend, workers: workersLater, suppliers: suppliersLater, budgetLeft },
    tasks, progress, sites,
    billedHT: active(s.invoices).reduce((t, i) => t + docHT(i), 0),
  };
}

const f = (v) => Math.round(n(v)).toLocaleString('fr-FR') + ' F';
// Le point du matin, en une ou deux phrases (notification du téléphone).
export function morningText(o) {
  const parts = [`En caisse ${f(o.cash)}`];
  if (o.owedToMe.total) parts.push(`on vous doit ${f(o.owedToMe.total)}${o.owedToMe.late ? ` (dont ${f(o.owedToMe.late)} en retard)` : ''}`);
  if (o.iOwe.total) parts.push(`vous devez ${f(o.iOwe.total)}`);
  if (o.sites.length) parts.push(`${o.sites.length} chantier${o.sites.length > 1 ? 's' : ''} à ${o.progress} %`);
  if (o.tasks.late) parts.push(`${o.tasks.late} tâche${o.tasks.late > 1 ? 's' : ''} en retard`);
  const alerts = o.sites.filter((x) => x.flags.includes('Budget dépassé')).map((x) => x.name);
  if (alerts.length) parts.push('budget dépassé : ' + alerts.join(', '));
  return parts.join(' · ') + '.';
}
