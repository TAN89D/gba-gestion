// Petit générateur de PDF (A4, texte, traits, cases grisées), sans bibliothèque : il marche hors ligne.
// Polices standard Helvetica / Helvetica-Bold, accents français en WinAnsi.
const W = 595, H = 842;
const SPECIAL = { '’': 0x92, '‘': 0x91, '“': 0x93, '”': 0x94, '–': 0x96, '—': 0x97, '…': 0x85, '€': 0x80, 'œ': 0x9c, 'Œ': 0x8c, '•': 0x95 };
function ansi(str) {
  let out = '';
  for (const ch of String(str ?? '')) {
    const c = ch.codePointAt(0);
    if (c === 0x202f || c === 0xa0 || c === 0x2009) out += ' ';
    else if (SPECIAL[ch]) out += String.fromCharCode(SPECIAL[ch]);
    else if (c < 256) out += ch;
    else out += '?';
  }
  return out.replace(/[\\()]/g, (m) => '\\' + m);
}
// Largeurs Helvetica approximatives (sur 1000), suffisantes pour aligner les montants à droite.
const NARROW = /[il.,:;'!|\s]/, DIGIT = /\d/;
export function textWidth(str, size, bold) {
  let w = 0;
  for (const ch of String(str ?? '')) w += DIGIT.test(ch) ? 556 : NARROW.test(ch) ? 278 : /[A-ZÀ-ÝMW]/.test(ch) ? 680 : /[mw]/.test(ch) ? 800 : 540;
  return (w * size * (bold ? 1.06 : 1)) / 1000;
}
const n2 = (x) => Math.round(x * 100) / 100;

export function pdfDoc() {
  const pages = [];
  let ops = [];
  const add = () => { ops = []; pages.push(ops); };
  add();
  const doc = {
    width: W, height: H,
    newPage() { add(); return doc; },
    goto(i) { ops = pages[i]; return doc; },
    // y est mesuré depuis le haut de la page.
    text(x, y, str, { size = 10, bold = false, gray = 0, align = 'left', maxWidth } = {}) {
      let s = String(str ?? '');
      if (maxWidth) while (s.length > 3 && textWidth(s, size, bold) > maxWidth) s = s.slice(0, -2).trimEnd() + '…';
      const w = textWidth(s, size, bold);
      const px = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
      ops.push(`BT ${gray} g /${bold ? 'F2' : 'F1'} ${size} Tf ${n2(px)} ${n2(H - y)} Td (${ansi(s)}) Tj ET`);
      return doc;
    },
    // Texte sur plusieurs lignes ; renvoie la hauteur utilisée.
    para(x, y, str, width, opts = {}) {
      const size = opts.size || 10, words = String(str ?? '').split(/\s+/);
      let line = '', dy = 0;
      for (const w of words) {
        const t = line ? line + ' ' + w : w;
        if (textWidth(t, size, opts.bold) > width && line) { doc.text(x, y + dy, line, opts); dy += size * 1.35; line = w; } else line = t;
      }
      if (line) { doc.text(x, y + dy, line, opts); dy += size * 1.35; }
      return dy;
    },
    line(x1, y1, x2, y2, { gray = 0.8, width = 0.8 } = {}) { ops.push(`${gray} G ${width} w ${n2(x1)} ${n2(H - y1)} m ${n2(x2)} ${n2(H - y2)} l S`); return doc; },
    box(x, y, w, h, { fill = 0.95, rgb } = {}) { ops.push(`${rgb ? rgb.join(' ') + ' rg' : fill + ' g'} ${n2(x)} ${n2(H - y - h)} ${n2(w)} ${n2(h)} re f`); return doc; },
    pages: () => pages.length,
    bytes() {
      const objs = [];
      const obj = (body) => { objs.push(body); return objs.length; };
      const catalog = obj(''), tree = obj('');
      const f1 = obj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
      const f2 = obj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
      const kids = pages.map((p) => {
        const stream = p.join('\n');
        const c = obj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
        return obj(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${c} 0 R >>`);
      });
      objs[catalog - 1] = `<< /Type /Catalog /Pages ${tree} 0 R >>`;
      objs[tree - 1] = `<< /Type /Pages /Kids [${kids.map((k) => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`;
      let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
      const offsets = objs.map((body, i) => { const at = out.length; out += `${i + 1} 0 obj\n${body}\nendobj\n`; return at; });
      const xref = out.length;
      out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
      out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF`;
      const bytes = new Uint8Array(out.length);
      for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
      return bytes;
    },
  };
  return doc;
}

// Envoie le PDF : sur téléphone, la feuille de partage (WhatsApp, e-mail…) ; sinon, téléchargement.
export function sharePdf(bytes, filename, text = '') { return shareFile(bytes, filename, 'application/pdf', text); }
export async function shareFile(bytes, filename, type, text = '') {
  const file = new File([bytes], filename, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: filename, text }); return 'shared'; }
    catch (e) { if (e?.name === 'AbortError') return 'cancelled'; }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return 'downloaded';
}
