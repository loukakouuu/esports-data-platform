// Comprendre ce qui est écrit dans la recherche.

export const fold = (text) => (text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Chaque nom reconnu dans la phrase devient un filtre ; il en faut deux pour une combinaison.
export function combine(text, entries, years) {
  let rest = ` ${fold(text)} `;
  const found = {};
  for (const entry of entries.filter((known) => known.filter).sort((a, b) => b.key.length - a.key.length)) {
    const [name, value] = entry.filter;
    if (!(name in found) && rest.includes(` ${entry.key} `)) { found[name] = value; rest = rest.replace(` ${entry.key} `, "  "); }
  }
  const wanted = years.find((entry) => rest.includes(` ${entry.season} `));
  if (wanted) found.annee = String(wanted.season);
  return Object.keys(found).length > 1 ? found : null;
}
