// Commande vocale : on comprend une phrase simple et on ouvre le bon formulaire, déjà rempli.
// Rien n'est enregistré sans que la personne vérifie et touche « Enregistrer ».
// Exemples : « dépense 50 000 ciment chantier villa », « payer Moussa 20 000 »,
// « payer Ciments du Sahel 300 000 », « nouvel ouvrier Ibrahim », « nouveau chantier école de Kati ».

const plain = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, ' ');
const WORDS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, quinze: 15, vingt: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60, cent: 100, cents: 100 };

// Montant dit à voix haute : « 50 000 », « 50000 F », « 50 mille », « 2 millions 500 mille », « 1,5 million », « deux cent mille ».
export function parseAmount(text) {
  let t = ' ' + plain(text).replace(/(\d)[\s .](?=\d{3}\b)/g, '$1') + ' ';
  t = t.replace(/(\d),(\d)/g, '$1.$2');
  for (const [w, n] of Object.entries(WORDS)) t = t.replace(new RegExp(`\\b${w}\\b`, 'g'), String(n));
  // « 2 100 » écrit en mots devient « 2 100 » : on multiplie (deux cent = 200).
  t = t.replace(/\b(\d+) 100\b/g, (_, a) => String(Number(a) * 100));
  const re = /(\d+(?:\.\d+)?)\s*(millions?|mille|k)?/g;
  let total = 0, found = false, m, lastMult = Infinity;
  while ((m = re.exec(t))) {
    const v = Number(m[1]);
    if (!Number.isFinite(v)) continue;
    const mult = /^million/.test(m[2] || '') ? 1000000 : m[2] === 'mille' || m[2] === 'k' ? 1000 : 1;
    // Un nombre plus petit juste après un plus grand s'ajoute (2 millions 500 mille) ; sinon on garde le plus grand.
    const part = Math.round(v * mult);
    if (found && mult < lastMult) total += part;
    else if (!found || part > total) total = part;
    found = true; lastMult = mult;
  }
  return found && total > 0 ? total : 0;
}

// Retrouve l'élément dont le nom est prononcé (ex. « Moussa » pour « Moussa Diarra »).
function bestMatch(text, rows) {
  const t = ' ' + plain(text) + ' ';
  let best = null, score = 0;
  for (const r of rows || []) {
    const words = plain(r.name).split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
    const hits = words.filter((w) => t.includes(' ' + w + ' ') || t.includes(' ' + w + 's ')).length;
    if (hits > score) { best = r; score = hits; }
  }
  return best;
}
const cap = (x) => (x ? x.charAt(0).toUpperCase() + x.slice(1) : x);
// Ce qui reste de la phrase une fois retirés le montant, les mots d'ordre et les noms reconnus (mot par mot, accents compris).
const FILLER = new Set('j ai on a nous avons il faut s il te plait stp de du des d pour le la les l au aux a en un une et chantier chantiers sur avec francs franc fcfa cfa f mille millions million k cent cents depense depenses achat achete acheter paye payer note avancement remarque journal nouvel nouveau nouvelle ajouter ajoute ajout creer cree ouvrir embaucher embauche enregistrer equipier ouvrier ouvriere membre employe travailleur personne equipe qui s appelle appele nomme'.split(' '));
function leftover(text, remove = [], keep = []) {
  const drop = new Set([...FILLER].filter((w) => !keep.includes(w)));
  for (const r of remove) for (const w of plain(r).split(/[^a-z0-9]+/)) if (w.length >= 3) { drop.add(w); drop.add(w + 's'); }
  for (const w of Object.keys(WORDS)) drop.add(w);
  const words = String(text).replace(/[’']/g, ' ').split(/\s+/).filter((w) => {
    const k = plain(w).replace(/[^a-z0-9]/g, '');
    return k && !/^\d/.test(k) && !drop.has(k);
  });
  // On retire aussi les petits mots laissés en tête (« du gasoil » → « gasoil »).
  while (!keep.length && words.length > 1 && /^(de|du|des|le|la|les|au|pour|en)$/i.test(words[0])) words.shift();
  return cap(words.join(' ').replace(/[,.;:]+$/, '').trim());
}
const active = (rows) => (rows || []).filter((x) => !x.void && x.status !== 'Supprimé');

export function parseVoice(text, s) {
  const said = String(text || '').trim();
  const t = plain(said);
  if (!t) return { kind: 'unknown', said };
  const amount = parseAmount(said);
  const project = bestMatch(said, active(s?.projects).filter((p) => p.status !== 'Terminé'));
  const employee = bestMatch(said, s?.employees);
  const supplier = bestMatch(said, s?.suppliers);
  const client = bestMatch(said, s?.clients);
  const base = { said, amount, projectId: project?.id || '' };

  if (/\b(nouvel?|nouveau|nouvelle|ajoute[rz]?|ajout|embauche[rz]?|enregistre[rz]?)\b.*\b(equipier|ouvrier|ouvriere|membre|macon|manoeuvre|chef|employe|travailleur|personne)\b/.test(t)) {
    const name = leftover(said.replace(/(chef de chantier|chef|maçon|macon|manœuvre|manoeuvre)/gi, ' '), [project?.name]);
    return { kind: 'teammate', ...base, name, role: /\bchef\b/.test(t) ? 'Chef de chantier' : /\bmacon\b/.test(t) ? 'Maçon' : 'Ouvrier' };
  }
  if (/\b(nouveau|nouvelle|creer|cree|ouvrir|ajoute[rz]?)\b.*\bchantier\b/.test(t)) {
    const name = leftover(said, [], ['de', 'du', 'des', 'la', 'le', 'a', 'l']);
    return { kind: 'project', ...base, name, clientId: client?.id || '' };
  }
  if (/\b(note|avancement|remarque|journal)\b/.test(t) && !amount) {
    return { kind: 'note', ...base, note: leftover(said, [project?.name], ['de', 'du', 'des', 'la', 'le', 'les', 'a', 'l', 'en', 'et', 'un', 'une', 'au', 'aux', 'sur', 'avec', 'pour']) };
  }
  if (/\b(recu|encaisse|encaisser|a paye|m a paye|nous a paye|verse|versement du client|client)\b/.test(t) && client && !employee && !supplier) {
    return { kind: 'received', ...base, clientId: client.id };
  }
  const pays = /\b(paye[rz]?|paie|paies|regle[rz]?|donne[rz]?|verse[rz]?|avance|salaire|paiement)\b/.test(t);
  if (employee && (pays || amount) && !(supplier && !pays)) return { kind: 'payWorker', ...base, employeeId: employee.id, name: employee.name };
  if (supplier && pays) return { kind: 'paySupplier', ...base, supplierId: supplier.id, name: supplier.name };
  if (amount || /\b(depense|achat|achete|acheter|carburant|essence|gasoil|transport|ciment|fer|sable|gravier|repas|nourriture|location)\b/.test(t)) {
    const description = leftover(said, [project?.name]);
    return { kind: 'expense', ...base, description: description || 'Dépense' };
  }
  return { kind: 'unknown', said };
}

const f = (n) => Math.round(Number(n) || 0).toLocaleString('fr-FR') + ' F';
// Ce que l'application a compris, dit simplement.
export function describe(r, s) {
  const site = (s?.projects || []).find((p) => p.id === r.projectId)?.name;
  const on = site ? ' · chantier ' + site : '';
  switch (r.kind) {
    case 'expense': return `Dépense${r.amount ? ' de ' + f(r.amount) : ''} : ${r.description}${on}`;
    case 'payWorker': return `Payer ${r.name}${r.amount ? ' : ' + f(r.amount) : ''}${on}`;
    case 'paySupplier': return `Payer le fournisseur ${r.name}${r.amount ? ' : ' + f(r.amount) : ''}${on}`;
    case 'teammate': return `Ajouter ${r.name || 'un équipier'} (${r.role})${on}`;
    case 'project': return `Nouveau chantier : ${r.name || '…'}`;
    case 'note': return `Note de chantier${on} : ${r.note}`;
    case 'received': return `Argent reçu de ${(s?.clients || []).find((c) => c.id === r.clientId)?.name || 'un client'}${r.amount ? ' : ' + f(r.amount) : ''}`;
    default: return 'Je n’ai pas compris. Essayez par exemple : « dépense 50 000 ciment chantier villa » ou « payer Moussa 20 000 ».';
  }
}
