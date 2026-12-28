// La recherche : tout ce que le site connaît, plus les combinaisons.
// « neon haven » ou « nrg 2026 » mènent directement à une liste filtrée.

import { h } from "./dom.js";
import { combine, fold } from "./words.js";
import { images, params, seasons, shortName, to } from "./state.js";
import { agentIcon, crest, picture, records } from "./ui.js";

let index;

async function build() {
  const [players, teams, events] = await Promise.all([
    records("SELECT player, arg_max(player_name, played_at) AS nom, arg_max(team, played_at) AS equipe, mode(agent) AS agent, count(*) AS cartes FROM fct_player_map GROUP BY 1 ORDER BY cartes DESC"),
    records("SELECT team, count(DISTINCT map_key) AS cartes FROM fct_player_map WHERE team IS NOT NULL GROUP BY 1 ORDER BY 2 DESC"),
    records("SELECT tournament_name, season, circuit, count(*) AS matchs FROM fct_series GROUP BY ALL ORDER BY max(played_at) DESC"),
  ]);
  const all = { annee: "toutes", circuit: "tous" };
  index = [
    ...players.map((row) => ({ kind: "Joueurs", name: row.nom, also: row.player, note: row.equipe, icon: () => agentIcon(row.agent, 32), href: () => to("joueur", row.player, all) })),
    ...teams.map((row) => ({ kind: "Équipes", name: row.team, note: `${row.cartes} cartes`, icon: () => crest(row.team, 32), href: () => to("equipe", row.team, all), filter: ["equipe", row.team] })),
    ...Object.entries(images.agents).map(([name, agent]) => ({ kind: "Agents", name, note: agent.role, icon: () => agentIcon(name, 32), href: () => to("joueurs", null, { agent: name }), filter: ["agent", name] })),
    ...Object.entries(images.maps).map(([name, map]) => ({ kind: "Cartes", name, note: "Carte", icon: () => picture(map.splash, { class: "thumb" }), href: () => to("matchs", null, { carte: name }), filter: ["carte", name] })),
    ...Object.values(images.weapons).map((weapon) => ({ kind: "Armes", name: weapon.name, note: weapon.category, icon: () => picture(weapon.icon, { class: "thumb gun" }), href: () => to("armes", null, { recherche: weapon.name }) })),
    ...events.map((row) => ({ kind: "Compétitions", name: shortName(row.tournament_name), also: row.tournament_name, note: `${row.season}, ${row.matchs} matchs`, icon: () => null, href: () => to("matchs", null, { annee: row.season, circuit: "tous", competition: row.tournament_name }) })),
  ].map((entry) => ({ ...entry, key: fold(entry.name), other: fold(entry.also) }));
}

function results(text) {
  const wanted = fold(text).trim();
  if (!wanted) return [];
  const score = (entry) => entry.key === wanted ? 0 : entry.key.startsWith(wanted) ? 1 : entry.key.includes(` ${wanted}`) ? 2 : entry.key.includes(wanted) || entry.other.includes(wanted) ? 3 : 9;
  const hits = index.map((entry, rank) => [score(entry), rank, entry]).filter(([value]) => value < 9).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, , entry]) => entry);
  const groups = new Map();
  for (const hit of hits) {
    if (!groups.has(hit.kind)) groups.set(hit.kind, []);
    if (groups.get(hit.kind).length < 5) groups.get(hit.kind).push(hit);
  }
  const both = combine(text, index, seasons);
  if (both) {
    const label = Object.values(both).join(" + ");
    const kept = { annee: params.annee, circuit: params.circuit, ...both };
    const { agent: _, ...forMatches } = kept;
    groups.set("Combinaison", [
      { name: `Joueurs : ${label}`, icon: () => null, href: () => to("joueurs", null, kept) },
      ...(both.agent ? [] : [{ name: `Matchs : ${label}`, icon: () => null, href: () => to("matchs", null, forMatches) }]),
    ]);
  }
  return [...groups].sort(([a], [b]) => (b === "Combinaison") - (a === "Combinaison"));
}

export async function openSearch(text = "") {
  if (document.querySelector("dialog.search")) return;
  let links = [];
  let at = 0;
  const hits = h("div", { class: "hits", role: "listbox", id: "hits", "aria-label": "Résultats" });
  const mark = () => links.forEach((link, position) => {
    link.setAttribute("aria-selected", String(position === at));
    if (position === at) { link.scrollIntoView({ block: "nearest" }); input.setAttribute("aria-activedescendant", link.id); }
  });
  const show = () => {
    const groups = index ? results(input.value) : [];
    links = [];
    at = 0;
    hits.replaceChildren(...groups.flatMap(([kind, found]) => [h("h3", {}, kind), ...found.map((entry) => {
      const link = h("a", { href: entry.href(), role: "option", id: `hit-${links.length}`, tabindex: "-1", onclick: () => dialog.close() }, entry.icon(), h("span", {}, entry.name), entry.note ? h("small", {}, entry.note) : null);
      links.push(link);
      return link;
    })]));
    if (!links.length) hits.replaceChildren(h("p", { class: "state", style: "padding:20px 14px" }, input.value ? "Aucun résultat." : "Un joueur, une équipe, un agent, une carte, une arme, une compétition. Ou une combinaison : « neon haven », « nrg 2026 »."));
    mark();
  };
  const input = h("input", { type: "search", placeholder: "Rechercher", value: text, "aria-label": "Rechercher", role: "combobox", "aria-expanded": "true", "aria-controls": "hits", autocomplete: "off", spellcheck: "false", oninput: show, onkeydown: (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); at = (at + (event.key === "ArrowDown" ? 1 : -1) + links.length) % (links.length || 1); mark(); }
    if (event.key === "Enter") { event.preventDefault(); links[at]?.click(); }
  } });
  const dialog = h("dialog", { class: "search", "aria-label": "Recherche", onclick: (event) => { if (event.target === dialog) dialog.close(); } }, input, hits);
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  input.focus();
  show();
  if (!index) { await build(); show(); }
}
