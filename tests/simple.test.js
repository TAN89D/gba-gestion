import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, active, sum } from '../src/domain.js';
import { demoCompany } from '../src/demoData.js';
import { parseVoice, parseAmount, describe } from '../src/voice.js';
import { owedToWorker, workerPaymentActions, owedToSupplier, workerFile } from '../src/quickLogic.js';

// Les gestes simples du patron : payer un ouvrier, payer un fournisseur, parler à l'application.
const company = () => demoCompany(new Date('2026-11-06T09:00:00Z'));
const run = (s, actions) => actions.reduce((x, a) => apply(x, a), s);

test('montants dits à voix haute', () => {
  assert.equal(parseAmount('dépense 50 000 ciment'), 50000);
  assert.equal(parseAmount('15 mille de gasoil'), 15000);
  assert.equal(parseAmount('2 millions 500 mille'), 2500000);
  assert.equal(parseAmount('1,5 million'), 1500000);
  assert.equal(parseAmount('deux cent mille francs'), 200000);
  assert.equal(parseAmount('cinquante mille'), 50000);
  assert.equal(parseAmount('bonjour'), 0);
});

test('la commande vocale comprend les phrases du chantier', () => {
  const s = company();
  const r = (t) => parseVoice(t, s);
  assert.deepEqual([r('dépense 50 000 ciment chantier villa').kind, r('dépense 50 000 ciment chantier villa').description, r('dépense 50 000 ciment chantier villa').projectId], ['expense', 'Ciment', 'p-villa']);
  assert.equal(r('J ai acheté du gasoil pour 15 mille').description, 'Gasoil');
  assert.deepEqual([r('payer Moussa 20000').kind, r('payer Moussa 20000').employeeId, r('payer Moussa 20000').amount], ['payWorker', 'e-moussa', 20000]);
  assert.equal(r('payer la quincaillerie 300 000').kind, 'paySupplier');
  assert.equal(r('deux cent mille transport').kind, 'expense', 'un mot du nom d’un fournisseur ne suffit pas pour le payer');
  assert.deepEqual([r('nouvel ouvrier Ibrahima Sow').kind, r('nouvel ouvrier Ibrahima Sow').name], ['teammate', 'Ibrahima Sow']);
  assert.deepEqual([r('nouveau chef de chantier Awa Cissé').role, r('nouveau chef de chantier Awa Cissé').name], ['Chef de chantier', 'Awa Cissé']);
  assert.deepEqual([r('nouveau chantier école de Kati').kind, r('nouveau chantier école de Kati').name], ['project', 'École de Kati']);
  assert.equal(r('Mme Coulibaly a payé 2 millions').kind, 'received');
  assert.equal(r('note la dalle est coulée chantier villa').kind, 'note');
  assert.equal(r('bonjour').kind, 'unknown');
  assert.match(describe(r('bonjour'), s), /pas compris/);
});

test('payer un ouvrier : solde d’abord ce qu’on lui doit, sans rien enregistrer de faux', () => {
  const s = company();
  const owed = owedToWorker(s, 'e-seydou');
  assert.equal(owed.now, 300000);
  const actions = workerPaymentActions(s, { employeeId: 'e-seydou', amount: 300000, accountId: 'main', method: 'Espèces' });
  assert.equal(actions.length, 1);
  assert.equal(actions[0].type, 'teamPayment');
  const after = run(s, actions);
  assert.equal(owedToWorker(after, 'e-seydou').now, 0);
  assert.equal(s.teamPayments.length + 1, after.teamPayments.length, 'la simulation ne touche pas aux données de départ');
});

test('payer un ouvrier plus que prévu : l’avance devient une tâche « Paiement direct » terminée', () => {
  const s = company();
  const actions = workerPaymentActions(s, { employeeId: 'e-seydou', amount: 350000, accountId: 'main', method: 'Wave', note: 'Prime' });
  const after = run(s, actions);
  const extra = after.tasks.find((t) => t.description === 'Prime');
  assert.equal(extra.agreedAmount, 50000);
  assert.equal(extra.status, 'Terminé');
  assert.equal(sum(active(after.teamPayments).filter((x) => x.employeeId === 'e-seydou')) - sum(active(s.teamPayments).filter((x) => x.employeeId === 'e-seydou')), 350000);
});

test('payer un ouvrier : erreurs claires', () => {
  const s = company();
  assert.throws(() => workerPaymentActions(s, { employeeId: '', amount: 1000, accountId: 'main' }), /ouvrier/);
  assert.throws(() => workerPaymentActions(s, { employeeId: 'e-seydou', amount: 0, accountId: 'main' }), /montant/);
  assert.throws(() => workerPaymentActions(s, { employeeId: 'e-seydou', amount: 1000, accountId: '' }), /caisse/);
});

test('payer un fournisseur : ce qui est livré et pas encore payé', () => {
  const s = company();
  for (const sup of s.suppliers) assert.ok(owedToSupplier(s, sup.id) >= 0);
  const sup = s.suppliers[0];
  const before = owedToSupplier(s, sup.id);
  const after = apply(s, { type: 'save', table: 'expenses', data: { amount: 1000, description: 'Paiement', scope: 'Entreprise', accountId: 'main', supplierId: sup.id } });
  assert.equal(owedToSupplier(after, sup.id), Math.max(0, before - 1000));
});

test('fiche ouvrier : chantiers, tâches, paiements reçus et reste à payer au même endroit', () => {
  const s = company();
  const m = workerFile(s, 'e-moussa');
  assert.equal(m.totals.agreed, 1200000);
  assert.equal(m.totals.paid, 600000);
  assert.equal(m.totals.later, 600000, 'tâche en cours : le reste se paie à la fin');
  assert.equal(m.totals.owedNow, 0);
  assert.deepEqual(m.sites.map((x) => [x.name, x.paid, x.left]), [['Villa R+1 à Kati', 600000, 600000]]);
  assert.equal(m.payments[0].amount, 600000);
  assert.equal(m.payments[0].project, 'Villa R+1 à Kati');
  const seydou = workerFile(s, 'e-seydou');
  assert.equal(seydou.totals.owedNow, 300000);
  // Le chef de chantier qui tient une caisse voit ce chantier, même sans tâche.
  const adama = workerFile(s, 'e-adama', () => 1180000);
  assert.deepEqual(adama.sites.map((x) => [x.name, x.manages]), [['Villa R+1 à Kati', true]]);
  assert.equal(adama.boxes[0].balance, 1180000);
  // Après un paiement, la fiche suit.
  const after = run(s, workerPaymentActions(s, { employeeId: 'e-seydou', amount: 300000, accountId: 'main', method: 'Espèces' }));
  assert.equal(workerFile(after, 'e-seydou').totals.owedNow, 0);
  assert.equal(workerFile(after, 'e-seydou').payments.length, seydou.payments.length + 1);
});

test('export des paiements : période, type, personne, totaux et fichier Excel', async () => {
  const { paymentRows, totalsOf, paymentsCsv, paymentsPdf, period } = await import('../src/exportPay.js');
  const s = company();
  const all = paymentRows(s);
  const t = totalsOf(all);
  assert.equal(t.in - t.out, 17905000, 'le solde de tous les paiements est l’argent en caisse');
  const moussa = paymentRows(s, { kind: 'workers', personId: 'e-moussa' });
  assert.ok(moussa.length >= 1 && moussa.every((r) => r.type === 'Paie ouvrier' && r.person === 'Moussa Diarra'));
  const first = all[0].date;
  assert.ok(paymentRows(s, { from: first, to: first }).every((r) => r.date === first));
  assert.ok(paymentRows(s, { kind: 'suppliers' }).every((r) => r.type === 'Fournisseur'));
  assert.ok(paymentRows(s, { kind: 'clients' }).every((r) => r.sign > 0));
  assert.deepEqual(period('lastMonth', new Date('2026-12-09T10:00:00')), { from: '2026-11-01', to: '2026-11-30', label: 'Mois dernier' });
  assert.deepEqual([period('year', new Date('2026-12-09T10:00:00')).from, period('year', new Date('2026-12-09T10:00:00')).to], ['2026-01-01', '2026-12-31']);
  // Un paiement annulé reste dans les données ; il n'est exporté qu'à la demande, et jamais compté.
  const voided = apply(s, { type: 'void', table: 'teamPayments', id: 'tp-1', reason: 'Erreur de saisie' });
  assert.ok(!paymentRows(voided, { kind: 'workers' }).some((r) => r.id === 'tp-1'));
  const withVoid = paymentRows(voided, { kind: 'workers', withVoid: true });
  assert.ok(withVoid.find((r) => r.id === 'tp-1').void);
  assert.equal(totalsOf(withVoid).out, totalsOf(paymentRows(voided, { kind: 'workers' })).out);
  const csv = paymentsCsv(moussa);
  assert.ok(csv.startsWith('﻿Date;Type;Personne'));
  assert.match(csv, /Moussa Diarra;Villa R\+1 à Kati;/);
  assert.match(csv, /TOTAL/);
  assert.equal(String.fromCharCode(...paymentsPdf(s, all).slice(0, 8)), '%PDF-1.4');
});
