// Export des paiements sur une période : ouvriers, fournisseurs, autres dépenses, argent reçu des clients.
// Excel (CSV lisible par Excel en français) ou PDF. Les paiements annulés restent dans les données (trace),
// mais ne sont pas comptés ; on peut les inclure à part.
import { pdfDoc } from './pdf.js';

const n = (x) => Number(x) || 0;
const iso = (d) => d.toISOString().slice(0, 10);
export const KINDS = { all: 'Tous les paiements', workers: 'Paie des ouvriers', suppliers: 'Fournisseurs', expenses: 'Autres dépenses', clients: 'Argent reçu des clients' };

// Périodes toutes prêtes. « now » est une date locale.
export function period(key, now = new Date()) {
  const y = now.getFullYear(), m = now.getMonth();
  const d = (yy, mm, dd) => iso(new Date(Date.UTC(yy, mm, dd)));
  if (key === 'month') return { from: d(y, m, 1), to: d(y, m + 1, 0), label: 'Ce mois' };
  if (key === 'lastMonth') return { from: d(y, m - 1, 1), to: d(y, m, 0), label: 'Mois dernier' };
  if (key === 'quarter') { const q = Math.floor(m / 3) * 3; return { from: d(y, q, 1), to: d(y, q + 3, 0), label: 'Ce trimestre' }; }
  if (key === 'year') return { from: d(y, 0, 1), to: d(y, 11, 31), label: 'Cette année' };
  if (key === 'lastYear') return { from: d(y - 1, 0, 1), to: d(y - 1, 11, 31), label: 'Année dernière' };
  return { from: '', to: '', label: 'Depuis le début' };
}

export function paymentRows(s, { from = '', to = '', kind = 'all', personId = '', projectId = '', withVoid = false } = {}) {
  const name = (t, id) => (s[t] || []).find((x) => x.id === id)?.name || '';
  const inRange = (x) => (!from || String(x.date || '') >= from) && (!to || String(x.date || '').slice(0, 10) <= to);
  const keep = (x) => (withVoid || !x.void) && inRange(x) && (!projectId || x.projectId === projectId);
  const rows = [];
  if (kind === 'all' || kind === 'workers') for (const x of (s.teamPayments || []).filter(keep)) {
    if (personId && x.employeeId !== personId) continue;
    const task = (s.tasks || []).find((t) => t.id === x.taskId);
    rows.push({ id: x.id, date: x.date || '', type: 'Paie ouvrier', person: name('employees', x.employeeId || task?.employeeId), project: name('projects', x.projectId), detail: task?.description || '', method: x.method || '', reference: x.reference || '', account: name('accounts', x.accountId), amount: n(x.amount), sign: -1, void: !!x.void });
  }
  if (kind === 'all' || kind === 'suppliers' || kind === 'expenses') for (const x of (s.expenses || []).filter(keep)) {
    const isSupplier = !!x.supplierId;
    if (kind === 'suppliers' && !isSupplier) continue;
    if (kind === 'expenses' && isSupplier) continue;
    if (personId && x.supplierId !== personId) continue;
    rows.push({ id: x.id, date: x.date || '', type: isSupplier ? 'Fournisseur' : 'Dépense', person: name('suppliers', x.supplierId), project: name('projects', x.projectId) || (x.scope && x.scope !== 'Chantier' ? x.scope : ''), detail: [x.description, x.category].filter(Boolean).join(' · '), method: x.method || '', reference: x.reference || '', account: name('accounts', x.accountId), amount: n(x.amount), sign: -1, void: !!x.void });
  }
  if (kind === 'all' || kind === 'clients') for (const x of (s.payments || []).filter(keep)) {
    if (personId && x.clientId !== personId) continue;
    const inv = (s.invoices || []).find((i) => i.id === x.invoiceId);
    rows.push({ id: x.id, date: x.date || '', type: 'Reçu du client', person: name('clients', x.clientId), project: name('projects', x.projectId), detail: [x.number, inv?.number && 'facture ' + inv.number].filter(Boolean).join(' · '), method: x.method || '', reference: x.reference || '', account: name('accounts', x.accountId), amount: n(x.amount), sign: 1, void: !!x.void });
  }
  return rows.sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.type.localeCompare(b.type));
}

export function totalsOf(rows) {
  const live = rows.filter((r) => !r.void);
  const out = live.filter((r) => r.sign < 0).reduce((t, r) => t + r.amount, 0);
  const inn = live.filter((r) => r.sign > 0).reduce((t, r) => t + r.amount, 0);
  const byType = {};
  for (const r of live) byType[r.type] = (byType[r.type] || 0) + r.amount;
  return { count: live.length, out, in: inn, net: inn - out, byType };
}

// CSV pour Excel en français : point-virgule, BOM UTF-8, montants entiers sans espace.
export function paymentsCsv(rows) {
  const cell = (v) => { const t = String(v ?? ''); return /[;"\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const day = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
  const head = ['Date', 'Type', 'Personne', 'Chantier', 'Détail', 'Mode', 'Référence', 'Caisse', 'Sortie (F)', 'Entrée (F)', 'Annulé'];
  const lines = [head, ...rows.map((r) => [day(r.date), r.type, r.person, r.project, r.detail, r.method, r.reference, r.account, r.sign < 0 ? r.amount : '', r.sign > 0 ? r.amount : '', r.void ? 'oui' : ''])];
  const t = totalsOf(rows);
  lines.push([], ['', 'TOTAL', '', '', t.count + ' paiement(s)', '', '', '', t.out, t.in, '']);
  return '﻿' + lines.map((l) => l.map(cell).join(';')).join('\r\n');
}

const money = (v) => Math.round(Number(v) || 0).toLocaleString('fr-FR').replace(/[  ]/g, ' ') + ' F';
const dayFr = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
export function periodText(from, to) {
  if (from && to) return 'du ' + dayFr(from) + ' au ' + dayFr(to);
  if (from) return 'depuis le ' + dayFr(from);
  if (to) return 'jusqu’au ' + dayFr(to);
  return 'depuis le début';
}

export function paymentsPdf(s, rows, { from = '', to = '', kind = 'all', who = '' } = {}) {
  const doc = pdfDoc();
  const L = 36, R = 559;
  const set = s.settings || {};
  const t = totalsOf(rows);
  doc.box(0, 0, 595, 84, { rgb: [0.09, 0.19, 0.33] });
  doc.text(L, 36, set.company || 'Entreprise', { size: 16, bold: true, gray: 1, maxWidth: 300 });
  doc.text(L, 56, [set.address, set.phone].filter(Boolean).join(' · '), { size: 9, gray: 1, maxWidth: 300 });
  doc.text(R, 36, 'PAIEMENTS', { size: 15, bold: true, gray: 1, align: 'right' });
  doc.text(R, 56, periodText(from, to), { size: 9.5, gray: 1, align: 'right' });
  let y = 108;
  doc.text(L, y, [KINDS[kind] || KINDS.all, who].filter(Boolean).join(' · '), { size: 12, bold: true }); y += 14;
  const w = (R - L - 20) / 3;
  const tile = (x, label, value, rgb) => { doc.box(x, y, w, 46, { rgb }); doc.text(x + 10, y + 16, label, { size: 8.5, gray: 0.35 }); doc.text(x + 10, y + 36, value, { size: 13, bold: true }); };
  tile(L, 'Sorties (' + rows.filter((r) => r.sign < 0 && !r.void).length + ')', money(t.out), [1, 0.94, 0.93]);
  tile(L + w + 10, 'Entrées (' + rows.filter((r) => r.sign > 0 && !r.void).length + ')', money(t.in), [0.92, 0.98, 0.94]);
  tile(L + 2 * (w + 10), 'Solde de la période', money(t.net), [0.95, 0.96, 0.98]);
  y += 62;
  const types = Object.entries(t.byType);
  if (types.length > 1) { doc.text(L, y, types.map(([k, v]) => k + ' : ' + money(v)).join('   ·   '), { size: 9, gray: 0.3, maxWidth: R - L }); y += 18; }

  const cols = [{ x: L, label: 'Date', w: 50 }, { x: 88, label: 'Type', w: 62 }, { x: 152, label: 'Personne', w: 85 }, { x: 240, label: 'Chantier', w: 84 }, { x: 327, label: 'Détail', w: 94 }, { x: 424, label: 'Mode', w: 50 }, { x: R, label: 'Montant', align: 'right' }];
  const head = () => { doc.box(L, y, R - L, 18, { fill: 0.93 }); for (const c of cols) doc.text(c.align ? c.x - 4 : c.x + 4, y + 12.5, c.label, { size: 8, bold: true, align: c.align || 'left' }); y += 18; };
  head();
  if (!rows.length) { doc.text(L + 4, y + 16, 'Aucun paiement sur cette période.', { size: 9.5, gray: 0.45 }); y += 24; }
  for (const r of rows) {
    if (y > 770) { doc.newPage(); y = 40; head(); }
    const vals = [dayFr(r.date), r.type, r.person, r.project, r.detail, r.method, (r.sign < 0 ? '- ' : '+ ') + money(r.amount)];
    cols.forEach((c, i) => doc.text(c.align ? c.x - 4 : c.x + 4, y + 13, vals[i], { size: 8.5, align: c.align || 'left', maxWidth: c.w, bold: i === 6, gray: r.void ? 0.6 : 0 }));
    if (r.void) doc.line(L, y + 10, R, y + 10, { gray: 0.6 });
    y += 19; doc.line(L, y, R, y, { gray: 0.88 });
  }
  y += 18;
  if (y > 780) { doc.newPage(); y = 50; }
  doc.text(R, y, 'Sorties : ' + money(t.out) + '    Entrées : ' + money(t.in), { size: 10.5, bold: true, align: 'right' });
  const pages = doc.pages();
  const now = new Date();
  for (let i = 0; i < pages; i++) {
    doc.goto(i);
    doc.line(L, 806, R, 806);
    doc.text(L, 820, 'Établi le ' + dayFr(iso(now)) + ' avec SoBara · ' + t.count + ' paiement(s)', { size: 8, gray: 0.45 });
    if (pages > 1) doc.text(R, 820, 'Page ' + (i + 1) + ' / ' + pages, { size: 8, gray: 0.45, align: 'right' });
  }
  return doc.bytes();
}

export function exportName(ext, { from = '', to = '', kind = 'all', who = '' } = {}) {
  const clean = (x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '');
  return ['Paiements', clean(kind === 'all' ? '' : KINDS[kind]), clean(who), from || 'debut', to || iso(new Date())].filter(Boolean).join('_') + '.' + ext;
}
