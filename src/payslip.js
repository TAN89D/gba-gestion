// Reçu de paiement et relevé de compte d'un ouvrier, en PDF.
import { pdfDoc } from './pdf.js';
import { workerFile } from './quickLogic.js';

const money = (v) => Math.round(Number(v) || 0).toLocaleString('fr-FR').replace(/[  ]/g, ' ') + ' F';
const day = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
const nowText = () => { const d = new Date(); return day(d.toISOString()) + ' à ' + String(d.getHours()).padStart(2, '0') + 'h' + String(d.getMinutes()).padStart(2, '0'); };
const fileName = (str) => String(str || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '');
const L = 48, R = 547;

function header(doc, s, title, sub) {
  const set = s.settings || {};
  doc.box(0, 0, 595, 96, { rgb: [0.09, 0.19, 0.33] });
  doc.text(L, 40, set.company || 'Entreprise', { size: 17, bold: true, gray: 1, maxWidth: 300 });
  doc.text(L, 60, [set.address, set.phone].filter(Boolean).join(' · '), { size: 9, gray: 1, maxWidth: 300 });
  doc.text(L, 76, [set.rccm && 'RCCM ' + set.rccm, set.nif && 'NIF ' + set.nif].filter(Boolean).join(' · '), { size: 8, gray: 1, maxWidth: 300 });
  doc.text(R, 42, title, { size: 15, bold: true, gray: 1, align: 'right' });
  doc.text(R, 62, sub, { size: 9, gray: 1, align: 'right' });
}
function footer(doc, page, pages) {
  doc.line(L, 800, R, 800);
  doc.text(L, 814, 'Document établi le ' + nowText() + ' avec SoBara.', { size: 8, gray: 0.45 });
  if (pages > 1) doc.text(R, 814, 'Page ' + page + ' / ' + pages, { size: 8, gray: 0.45, align: 'right' });
}
function personBlock(doc, s, e, y) {
  doc.text(L, y, 'Ouvrier', { size: 9, gray: 0.45 });
  doc.text(L, y + 17, e.name || '', { size: 14, bold: true });
  doc.text(L, y + 33, [e.role, e.phone].filter(Boolean).join(' · '), { size: 10, gray: 0.3 });
}
function tile(doc, x, y, w, label, value, tone) {
  doc.box(x, y, w, 52, { rgb: tone === 'green' ? [0.92, 0.98, 0.94] : tone === 'red' ? [1, 0.94, 0.93] : [0.95, 0.96, 0.98] });
  doc.text(x + 10, y + 18, label, { size: 8.5, gray: 0.35 });
  doc.text(x + 10, y + 39, value, { size: 13, bold: true });
}

// Reçu pour un ou plusieurs versements faits en même temps (un paiement réparti sur plusieurs tâches).
export function receiptPdf(s, paymentIds) {
  const ids = [].concat(paymentIds);
  const pays = s.teamPayments.filter((p) => ids.includes(p.id));
  if (!pays.length) throw Error('Paiement introuvable.');
  const e = s.employees.find((x) => x.id === pays[0].employeeId) || { name: 'Ouvrier' };
  const f = workerFile(s, e.id);
  const total = pays.reduce((t, p) => t + Number(p.amount || 0), 0);
  const number = 'R-' + String(pays[0].id).replace(/[^\w]/g, '').slice(-6).toUpperCase();
  const doc = pdfDoc();
  header(doc, s, 'REÇU DE PAIEMENT', 'N° ' + number + ' · ' + day(pays[0].date));
  personBlock(doc, s, e, 130);
  doc.box(330, 120, 217, 70, { rgb: [0.92, 0.98, 0.94] });
  doc.text(345, 142, 'Montant versé', { size: 9, gray: 0.35 });
  doc.text(532, 174, money(total), { size: 22, bold: true, align: 'right' });

  let y = 220;
  doc.text(L, y, 'Détail du versement', { size: 11, bold: true }); y += 12;
  doc.box(L, y, R - L, 20, { fill: 0.93 });
  doc.text(L + 8, y + 14, 'Travail', { size: 8.5, bold: true });
  doc.text(250, y + 14, 'Chantier', { size: 8.5, bold: true });
  doc.text(400, y + 14, 'Mode', { size: 8.5, bold: true });
  doc.text(R - 8, y + 14, 'Montant', { size: 8.5, bold: true, align: 'right' }); y += 20;
  for (const p of pays) {
    const t = f.tasks.find((k) => k.id === p.taskId) || {};
    doc.text(L + 8, y + 15, t.description || 'Paiement', { size: 9.5, maxWidth: 190 });
    doc.text(250, y + 15, t.project || '', { size: 9.5, maxWidth: 140 });
    doc.text(400, y + 15, [p.method, p.reference].filter(Boolean).join(' · '), { size: 9.5, maxWidth: 95 });
    doc.text(R - 8, y + 15, money(p.amount), { size: 9.5, bold: true, align: 'right' });
    y += 22; doc.line(L, y, R, y);
  }

  y += 26;
  doc.text(L, y, 'Situation après ce paiement', { size: 11, bold: true }); y += 10;
  const w = (R - L - 30) / 4;
  tile(doc, L, y, w, 'Total convenu', money(f.totals.agreed));
  tile(doc, L + (w + 10), y, w, 'Total déjà reçu', money(f.totals.paid), 'green');
  tile(doc, L + 2 * (w + 10), y, w, 'Reste (travaux finis)', money(f.totals.owedNow), f.totals.owedNow ? 'red' : '');
  tile(doc, L + 3 * (w + 10), y, w, 'Reste (en cours)', money(f.totals.later));
  y += 80;

  for (const p of pays) {
    const t = f.tasks.find((k) => k.id === p.taskId);
    if (t) { doc.text(L, y, `« ${t.description} » : convenu ${money(t.agreed)}, reçu ${money(t.paid)}, reste ${money(t.left)}.`, { size: 9.5, gray: 0.25, maxWidth: R - L }); y += 15; }
  }

  y = Math.max(y + 40, 600);
  doc.text(L, y, 'Signature du responsable', { size: 9, gray: 0.35 });
  doc.text(330, y, 'Signature de l’ouvrier', { size: 9, gray: 0.35 });
  doc.line(L, y + 60, 250, y + 60); doc.line(330, y + 60, R, y + 60);
  footer(doc, 1, 1);
  return { bytes: doc.bytes(), filename: 'Recu-' + fileName(e.name) + '-' + String(pays[0].date || '').slice(0, 10) + '.pdf', total, name: e.name };
}

// Relevé complet : chantiers, tâches, paiements reçus, reste à payer.
export function statementPdf(s, employeeId, balanceOf) {
  const e = s.employees.find((x) => x.id === employeeId) || { name: 'Ouvrier' };
  const f = workerFile(s, employeeId, balanceOf);
  const doc = pdfDoc();
  const today = day(new Date().toISOString());
  header(doc, s, 'RELEVÉ OUVRIER', 'Situation au ' + today);
  personBlock(doc, s, e, 130);
  let y = 190;
  const w = (R - L - 30) / 4;
  tile(doc, L, y, w, 'Déjà reçu', money(f.totals.paid), 'green');
  tile(doc, L + (w + 10), y, w, 'À payer maintenant', money(f.totals.owedNow), f.totals.owedNow ? 'red' : '');
  tile(doc, L + 2 * (w + 10), y, w, 'À payer plus tard', money(f.totals.later));
  tile(doc, L + 3 * (w + 10), y, w, 'Total convenu', money(f.totals.agreed));
  y += 80;

  const room = (need) => { if (y + need > 785) { doc.newPage(); y = 50; } };
  const table = (title, cols, rows, empty) => {
    room(60);
    doc.text(L, y, title, { size: 11, bold: true }); y += 10;
    doc.box(L, y, R - L, 20, { fill: 0.93 });
    for (const c of cols) doc.text(c.align === 'right' ? c.x - 6 : c.x + 6, y + 14, c.label, { size: 8.5, bold: true, align: c.align || 'left' });
    y += 20;
    if (!rows.length) { doc.text(L + 6, y + 15, empty, { size: 9.5, gray: 0.45 }); y += 22; }
    for (const r of rows) {
      room(22);
      cols.forEach((c, i) => doc.text(c.align === 'right' ? c.x - 6 : c.x + 6, y + 15, r[i], { size: 9.5, bold: c.bold, align: c.align || 'left', maxWidth: c.w }));
      y += 22; doc.line(L, y, R, y);
    }
    y += 24;
  };
  table('Chantiers', [{ x: L, label: 'Chantier', w: 200 }, { x: 330, label: 'Convenu', align: 'right' }, { x: 430, label: 'Reçu', align: 'right' }, { x: R, label: 'Reste', align: 'right', bold: true }],
    f.sites.map((p) => [p.name + (p.manages ? ' (chef, tient la caisse)' : ''), money(p.agreed), money(p.paid), money(p.left)]), 'Aucun chantier.');
  table('Tâches', [{ x: L, label: 'Travail', w: 120 }, { x: 175, label: 'Chantier', w: 90 }, { x: 270, label: 'État', w: 52 }, { x: 400, label: 'Convenu', align: 'right' }, { x: 472, label: 'Reçu', align: 'right' }, { x: R, label: 'Reste', align: 'right', bold: true }],
    f.tasks.map((t) => [t.description, t.project, t.status, money(t.agreed), money(t.paid), money(t.left)]), 'Aucune tâche.');
  table('Paiements reçus', [{ x: L, label: 'Date', w: 60 }, { x: 115, label: 'Travail', w: 160 }, { x: 285, label: 'Chantier', w: 115 }, { x: 405, label: 'Mode', w: 70 }, { x: R, label: 'Montant', align: 'right', bold: true }],
    f.payments.map((p) => [day(p.date), p.task, p.project, p.method, money(p.amount)]), 'Aucun paiement pour l’instant.');
  room(30);
  doc.text(R, y, 'Total reçu : ' + money(f.totals.paid), { size: 11, bold: true, align: 'right' });
  if (f.boxes.length) { y += 20; doc.text(L, y, 'Caisses tenues : ' + f.boxes.map((b) => b.name + ' (' + money(b.balance) + ')').join(', '), { size: 9.5, gray: 0.3, maxWidth: R - L }); }

  const pages = doc.pages();
  // Le pied de page est ajouté à la fin sur chaque page, quand on connaît leur nombre.
  return { bytes: withFooters(doc, pages), filename: 'Releve-' + fileName(e.name) + '-' + new Date().toISOString().slice(0, 10) + '.pdf', name: e.name };
}
function withFooters(doc, pages) {
  for (let i = 0; i < pages; i++) footer(doc.goto(i), i + 1, pages);
  return doc.bytes();
}
