import test from 'node:test';
import assert from 'node:assert/strict';
import { empty } from '../src/domain.js';
import { overview, morningText } from '../src/overview.js';
import { demoCompany } from '../src/demoData.js';

// Petite entreprise écrite à la main pour vérifier chaque montant.
function company() {
  const s = empty();
  s.accounts.push({ id: 'a', name: 'Caisse', opening: 0 });
  s.clients.push({ id: 'c1', name: 'Client A' }, { id: 'c2', name: 'Client B' });
  s.projects.push(
    { id: 'p1', name: 'Villa', clientId: 'c1', status: 'En cours', contractAmount: 10000000, budget: 6000000, progress: 50, expectedEndDate: '2026-12-31' },
    { id: 'p2', name: 'Boutique', clientId: 'c2', status: 'En cours', contractAmount: 2000000, budget: 1000000, progress: 80, expectedEndDate: '2026-11-30' },
    { id: 'p3', name: 'Ancien', clientId: 'c2', status: 'Terminé', contractAmount: 500000, budget: 0, progress: 100 },
  );
  s.invoices.push(
    { id: 'i1', clientId: 'c1', projectId: 'p1', date: '2026-11-01', dueDate: '2026-12-31', lines: [{ description: 'Étape 1', quantity: 1, unitPrice: 4000000 }] },
    { id: 'i2', clientId: 'c2', projectId: 'p2', date: '2026-10-01', dueDate: '2026-11-15', lines: [{ description: 'Étape 1', quantity: 1, unitPrice: 1500000 }] },
    { id: 'i3', clientId: 'c2', projectId: 'p2', date: '2026-10-01', void: true, lines: [{ description: 'Annulée', quantity: 1, unitPrice: 9000000 }] },
  );
  s.payments.push({ id: 'pa1', invoiceId: 'i1', accountId: 'a', amount: 3000000, date: '2026-11-05' }, { id: 'pa2', invoiceId: 'i2', accountId: 'a', amount: 500000, date: '2026-11-05' });
  s.suppliers.push({ id: 's1', name: 'Ciments du Sahel' }, { id: 's2', name: 'Fer Plus' });
  s.orders.push(
    { id: 'o1', supplierId: 's1', projectId: 'p1', amount: 800000, status: 'Reçu' },
    { id: 'o2', supplierId: 's1', projectId: 'p1', amount: 300000, status: 'Commandé' },
    { id: 'o3', supplierId: 's2', projectId: 'p2', amount: 200000, status: 'À commander' },
  );
  s.expenses.push(
    { id: 'x1', projectId: 'p1', accountId: 'a', supplierId: 's1', amount: 500000, scope: 'Chantier', date: '2026-11-06' },
    { id: 'x2', projectId: 'p2', accountId: 'a', amount: 1200000, scope: 'Chantier', date: '2026-11-06' },
  );
  s.employees.push({ id: 'e1', name: 'Moussa' }, { id: 'e2', name: 'Awa' });
  s.tasks.push(
    { id: 't1', projectId: 'p1', employeeId: 'e1', agreedAmount: 400000, status: 'Terminé' },
    { id: 't2', projectId: 'p1', employeeId: 'e2', agreedAmount: 600000, status: 'En cours', expectedEndDate: '2026-12-01' },
    { id: 't3', projectId: 'p2', employeeId: 'e2', agreedAmount: 100000, status: 'À faire', expectedEndDate: '2026-12-20' },
  );
  s.teamPayments.push({ id: 'tp1', taskId: 't1', projectId: 'p1', employeeId: 'e1', accountId: 'a', amount: 150000, date: '2026-11-07' });
  return s;
}

test('situation : gagné, en caisse, on me doit, je dois, à dépenser', () => {
  const o = overview(company(), '2026-12-09');
  assert.equal(o.earned.received, 3500000);
  assert.equal(o.earned.spent, 1850000);
  assert.equal(o.earned.profit, 1650000);
  // Marge prévue : contrat moins budget (Villa : 10 M − 6 M), ou moins le coût quand il dépasse le budget (Boutique).
  const villa = o.earned.plannedSites.find((x) => x.name === 'Villa');
  const boutique = o.earned.plannedSites.find((x) => x.name === 'Boutique');
  assert.equal(villa.amount, 4000000);
  assert.ok(boutique.amount < 1000000, 'la boutique coûte plus que son budget : la marge prévue baisse');
  assert.equal(o.earned.planned, villa.amount + boutique.amount, 'le chantier terminé ne compte pas');
  assert.equal(o.cash, 1650000);
  assert.equal(o.owedToMe.total, 2000000, '1 000 000 (Villa) + 1 000 000 (Boutique), la facture annulée ne compte pas');
  assert.equal(o.owedToMe.late, 1000000, 'la facture de la boutique devait être payée le 15 novembre');
  assert.deepEqual(o.owedToMe.debtors.map((x) => [x.name, x.amount]), [['Client A', 1000000], ['Client B', 1000000]]);
  // Je dois : 250 000 à Moussa (tâche terminée) + 300 000 au cimentier (livré 800 000, payé 500 000).
  assert.deepEqual([o.iOwe.total, o.iOwe.workers, o.iOwe.suppliers], [550000, 250000, 300000]);
  assert.deepEqual(o.iOwe.workerList.map((x) => [x.name, x.amount]), [['Moussa', 250000]]);
  assert.deepEqual(o.iOwe.supplierList.map((x) => [x.name, x.amount]), [['Ciments du Sahel', 300000]]);
  // À dépenser : tâches pas finies (600 000 + 100 000) + commande en cours (300 000) ; « à commander » ne compte pas encore.
  assert.deepEqual([o.toSpend.total, o.toSpend.workers, o.toSpend.suppliers], [1000000, 700000, 300000]);
});

test('situation : tâches, avancement pondéré par le contrat, alertes par chantier', () => {
  const o = overview(company(), '2026-12-09');
  assert.deepEqual(o.tasks, { done: 1, running: 1, todo: 1, late: 1 });
  assert.equal(o.progress, 55, '(50 × 10 M + 80 × 2 M) / 12 M');
  assert.deepEqual(o.sites.map((x) => x.name), ['Boutique', 'Villa'], 'le chantier terminé est exclu, les chantiers à problème en premier');
  const shop = o.sites[0];
  assert.deepEqual(shop.flags, ['Budget dépassé', 'En retard', 'Paiement client en retard']);
  assert.equal(shop.toCollect, 1000000);
  const villa = o.sites[1];
  assert.deepEqual(villa.flags, ['1 tâche en retard']);
  assert.deepEqual([villa.tasks, villa.tasksDone, villa.progress], [2, 1, 50]);
});

test('point du matin : une phrase courte et utile', () => {
  // Les milliers sont séparés par une espace insécable : on compare avec des espaces simples.
  const text = morningText(overview(company(), '2026-12-09')).replace(/\s/g, ' ');
  assert.equal(text, 'En caisse 1 650 000 F · on vous doit 2 000 000 F (dont 1 000 000 F en retard) · vous devez 550 000 F · 2 chantiers à 55 % · 1 tâche en retard · budget dépassé : Boutique.');
});

test('situation : entreprise vide, sans erreur', () => {
  const o = overview(empty(), '2026-12-09');
  assert.deepEqual([o.cash, o.owedToMe.total, o.iOwe.total, o.toSpend.total, o.progress, o.sites.length], [0, 0, 0, 0, 0, 0]);
  assert.equal(morningText(o).replace(/\s/g, ' '), 'En caisse 0 F.');
  assert.ok(overview(demoCompany(new Date('2026-11-06T09:00:00Z')), '2026-11-06').sites.length >= 3);
});
