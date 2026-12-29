// Comparer un compte à un pro : les calculs, sans page ni base.

// Ce que l'on recopie. Au-delà des bornes, c'est une faute de frappe.
export const ASKED = {
  acs: { max: 600 }, kd: { max: 10 }, adr: { max: 400 }, kast: { max: 100 }, hs: { max: 100 },
  premiers: { max: 1e6, whole: true }, morts: { max: 1e6, whole: true }, manches: { max: 1e6, whole: true },
};
export const COMPARED = ["acs", "kd", "adr", "kast", "hs", "fk", "fd"];
// Pour ces statistiques, moins vaut mieux.
export const LOWER = ["fd"];

// « 1,08 », « 1.08 » et « 72 % » se lisent ; undefined : rien d'écrit, null : illisible.
export function read(text, { max, whole = false }) {
  const clean = String(text ?? "").replace(/[\s%]/g, "").replace(",", ".");
  if (!clean) return undefined;
  const value = /^\d+(\.\d+)?$/.test(clean) ? Number(clean) : NaN;
  return value <= max && (!whole || Number.isInteger(value)) ? value : null;
}

// Les statistiques comparables, et les champs à corriger.
export function profile(written) {
  const values = Object.fromEntries(Object.entries(ASKED).map(([name, rule]) => [name, read(written[name], rule)]));
  const wrong = Object.keys(ASKED).filter((name) => values[name] === null);
  const mine = {};
  for (const name of ["acs", "kd", "adr", "kast", "hs"]) if (typeof values[name] === "number") mine[name] = values[name];
  for (const [name, source] of [["fk", "premiers"], ["fd", "morts"]]) {
    if (typeof values[source] !== "number" || !values.manches) continue;
    if (values[source] > values.manches) wrong.push(source);
    else mine[name] = (100 * values[source]) / values.manches;
  }
  return { mine, wrong };
}

export function median(values) {
  const known = values.filter((value) => typeof value === "number").sort((a, b) => a - b);
  if (!known.length) return null;
  const middle = known.length >> 1;
  return known.length % 2 ? known[middle] : (known[middle - 1] + known[middle]) / 2;
}

function spread(values) {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
}

// Les statistiques saisies que la plupart de ces pros ont : la ligue chinoise n'en a que deux.
export const usable = (mine, players) => Object.keys(mine).filter((name) => 2 * players.filter((player) => typeof player[name] === "number").length >= players.length);

// Les pros les plus proches. Chaque écart se mesure en écarts-types entre pros, sans quoi
// l'ACS écraserait le K/D. Un pro à qui l'une d'elles manque est écarté : comparé
// sur moins de critères, il paraîtrait plus proche.
export function closest(mine, players, limit = 3) {
  const names = usable(mine, players);
  const known = players.filter((player) => names.every((name) => typeof player[name] === "number"));
  if (names.length < 2 || known.length < 2) return [];
  const scale = Object.fromEntries(names.map((name) => [name, spread(known.map((player) => player[name])) || 1]));
  const distance = (player) => Math.sqrt(names.reduce((sum, name) => sum + ((player[name] - mine[name]) / scale[name]) ** 2, 0) / names.length);
  return known.map((player) => ({ player, distance: distance(player) })).sort((a, b) => a.distance - b.distance).slice(0, limit).map(({ player }) => player);
}
