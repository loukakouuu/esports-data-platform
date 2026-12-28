// Comprendre ce qui est écrit dans une recherche : accents, abréviations, fautes de
// frappe, et plusieurs noms dans la même phrase.

export const fold = (text) => (text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// Nombre de fautes entre deux mots : lettre en trop, manquante, changée ou inversée.
export function typos(a, b, most = 2) {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let older = [];
  let last = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], older[j - 2] + 1);
    }
    older = last;
    last = row;
  }
  return last[b.length];
}

// De 0, le nom exact, à 3, le nom quelque part dedans. 9 : rien à voir.
function closeness(keys, wanted) {
  let best = 9;
  for (const key of keys) {
    if (key === wanted) return 0;
    if (key.startsWith(wanted)) best = Math.min(best, 1);
    else if (key.includes(` ${wanted}`)) best = Math.min(best, 2);
    else if (wanted.length > 1 && key.includes(wanted)) best = Math.min(best, 3);
  }
  return best;
}
const allowed = (wanted) => wanted.length < 4 ? 0 : wanted.length < 8 ? 1 : 2;
function misspelt(keys, wanted) {
  const most = allowed(wanted);
  if (!most) return 9;
  const words = keys.flatMap((key) => [key, ...key.split(" ")]).filter((word) => word.length > 2);
  // Un mot en cours de frappe se compare au début du nom.
  const best = Math.min(...words.map((word) => Math.min(typos(wanted, word, most), wanted.length > 4 ? typos(wanted, word.slice(0, wanted.length), most) : 9)));
  return best <= most ? 4 + best : 9;
}

// Les entrées que ce texte désigne, de la plus sûre à la moins sûre.
export function find(text, entries) {
  const wanted = fold(text);
  if (!wanted) return [];
  const rate = (measure) => entries.map((entry, rank) => ({ entry, rank, score: measure(entry.keys, wanted) })).filter((hit) => hit.score < 9);
  let hits = rate(closeness);
  // Les fautes ne se cherchent que si rien ne correspond.
  if (!hits.length) hits = rate(misspelt);
  return hits.sort((a, b) => a.score - b.score || a.rank - b.rank);
}
const best = (hits) => {
  const [first] = hits;
  const limit = !first ? -1 : first.score === 0 ? 0 : first.score < 3 ? 2 : first.score;
  return hits.filter((hit) => hit.score <= limit).map((hit) => hit.entry);
};

const IGNORED = new Set(["sur", "de", "du", "des", "le", "la", "les", "vs", "contre", "avec", "et", "en", "2026"]);

// Une phrase devient une suite de groupes : tous doivent être vrais, et dans un
// groupe n'importe quelle entrée convient. null : un mot n'a pas été compris.
export function understand(text, entries) {
  const whole = best(find(text, entries));
  if (whole.length) return [whole];
  const words = fold(text).split(" ").filter((word) => word && !IGNORED.has(word));
  const groups = [];
  for (let at = 0; at < words.length;) {
    let size = words.length - at;
    let found = [];
    for (; size > 0; size -= 1) {
      const hits = find(words.slice(at, at + size).join(" "), entries);
      // Plusieurs mots ne font un nom que s'ils se suivent vraiment dedans.
      found = best(size > 1 ? hits.filter((hit) => hit.score < 4) : hits);
      if (found.length) break;
    }
    if (!found.length) return null;
    groups.push(found);
    at += size;
  }
  return groups.length ? groups : null;
}
