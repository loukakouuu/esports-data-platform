// Les pièces communes aux pages : blasons, cartes de match, filtres, tableaux.

import { query } from "./db.js";
import { format, h } from "./dom.js";
import { quote } from "./parameters.js";
import { circuit, images, keepUrl, params, seasons, setParams, shortName, to, where, year } from "./state.js";

const ROOT = "img/valorant/";
export const picture = (path, attributes = {}) => h("img", { src: ROOT + path, alt: "", loading: "lazy", decoding: "async", ...attributes });

const COLORS = {
  "NRG": "#e6502f", "Paper Rex": "#d94f8a", "G2 Esports": "#c8313f", "Nongshim RedForce": "#d3202f", "100 Thieves": "#d92b2b", "Team Vitality": "#c9b500", "Global Esports": "#2f62c9",
  "T1": "#d8163a", "FUT Esports": "#c93f3f", "Leviatán": "#3f9fd0", "Team Liquid": "#2f62b5", "LOUD": "#18a63a", "BBL Esports": "#b0893a", "Team Heretics": "#a88a3f", "Karmine Corp": "#2d8fd6",
  "Gentle Mates": "#7ea500", "DRX": "#3a35d0", "FURIA": "#6f7686", "Rex Regum Qeon": "#c9851a", "Gen.G Esports": "#a8852e", "Fnatic": "#e06a00", "DetonatioN FocusMe": "#2f7fd0", "Sentinels": "#c81f45",
  "Natus Vincere": "#b8a800", "Evil Geniuses": "#4a5f8f", "Cloud9": "#1597d4", "KRÜ Esports": "#d0338f", "GIANTX": "#6a55d8", "EDward Gaming": "#8c6f5a",
};
export function teamColor(team) {
  if (COLORS[team]) return COLORS[team];
  const parent = Object.keys(COLORS).find((known) => team?.startsWith(known.split(" ")[0]));
  if (parent) return COLORS[parent];
  let hue = 0;
  for (const letter of team ?? "") hue = (hue * 31 + letter.codePointAt(0)) % 360;
  return `hsl(${hue} 55% 45%)`;
}
export const agentColor = (agent) => images.agents[agent]?.color ?? "#333a52";

export function crest(team, size = 32) {
  const known = images.teams[team];
  if (known) return h("span", { class: `crest logo${known.dark ? " light" : ""}`, style: `--size:${size}px` }, picture(known.logo));
  const words = (team ?? "?").replace(/\b(Team|Esports|Gaming)\b/g, "").trim().split(/\s+/);
  const letters = words.length > 1 ? words.map((word) => word[0]).join("").slice(0, 3) : (words[0] || team).slice(0, words[0]?.length <= 3 ? 3 : 2);
  return h("span", { class: "crest", style: `--size:${size}px;--c:${teamColor(team)}`, "aria-hidden": "true" }, letters.toUpperCase());
}
export function agentIcon(agent, size = 32) {
  const known = images.agents[agent];
  if (!known) return h("span", { class: "crest", style: `--size:${size}px;--c:#333a52` }, "?");
  return picture(known.icon, { class: "agent", alt: agent, title: agent, style: `--size:${size}px;--c:${known.color}` });
}
export const teamLink = (team, size = 28) => h("a", { class: "who", href: to("equipe", team) }, crest(team, size), h("span", {}, team));
export const playerLink = (id, name, agent, size = 32) => h("a", { class: "who", href: to("joueur", id) }, agent ? agentIcon(agent, size) : null, h("span", {}, name));
export const splash = (map, attributes = {}) => images.maps[map] ? picture(images.maps[map].splash, { class: "bg", ...attributes }) : null;

const DAY = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const LONG = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export const day = (value) => DAY.format(new Date(value));
export const longDay = (value) => LONG.format(new Date(value));

export async function records(sql) {
  const result = await query(sql);
  return result.rows.map((row) => Object.fromEntries(row.map((value, index) => [result.columns[index].name, value])));
}

export const MATCH = "series_key, played_at, tournament_name, side_1_team, side_2_team, side_1_maps, side_2_maps, winning_side";
export function matchCard(match) {
  const side = (index) => {
    const team = match[`side_${index}_team`];
    return h("span", { class: `t${index === 2 ? " r" : ""}${match.winning_side === index ? "" : " lost"}` }, crest(team, 34), h("span", {}, team));
  };
  const score = (index) => h("b", { class: match.winning_side === index ? null : "l" }, String(match[`side_${index}_maps`]));
  return h("a", { class: "match", href: to("match", match.series_key), style: `--a:${teamColor(match.side_1_team)};--b:${teamColor(match.side_2_team)}` },
    side(1), h("span", { class: "score" }, score(1), " : ", score(2)), side(2),
    h("span", { class: "meta" }, h("span", {}, shortName(match.tournament_name)), h("span", {}, day(match.played_at))));
}

export const section = (title, more, ...children) => h("section", { class: "section" },
  h("header", {}, h("h2", {}, title), more), ...children);
export const more = (label, href) => h("a", { class: "more", href }, label);
export const fact = (value, label) => h("div", {}, h("b", {}, value), h("span", {}, label));
export const meter = (share, color) => h("div", { class: "bar", style: `--w:${Math.max(0, Math.min(100, share))}%${color ? `;--k:${color}` : ""}` }, h("i"));
export const empty = (text = "Rien ne correspond à ces filtres.") => h("p", { class: "state" }, text);

// Les filtres qu'une page peut demander. Les listes se limitent à la saison choisie.
const column = (table, name, use) => async () => (await query(`SELECT DISTINCT ${name} FROM ${table} WHERE ${where({ ignore: ["competition"], use })} AND ${name} IS NOT NULL ORDER BY lower(${name})`)).rows.map(([value]) => [value, value]);
const FILTERS = {
  recherche: { label: "Recherche", type: "search" },
  annee: { label: "Année", first: null, options: async () => [...seasons.map((entry) => [String(entry.season), `${entry.season} (${entry.matches} matchs)`]), ["toutes", "Toutes"]], current: () => params.annee ?? String(year()) },
  circuit: { label: "Circuit", first: null, current: () => ({ open: "vct", game_changers: "gc" })[circuit()] ?? "tous", options: async () => [["vct", "Circuit principal"], ["gc", "Game Changers"], ["tous", "Tous"]] },
  competition: { label: "Compétition", first: "Toutes", options: async () => (await query(`SELECT tournament_name FROM fct_series WHERE ${where({ ignore: ["competition"] })} GROUP BY 1 ORDER BY min(played_at) DESC`)).rows.map(([value]) => [value, shortName(value)]) },
  equipe: { label: "Équipe", first: "Toutes", options: column("fct_player_map", "team") },
  agent: { label: "Agent", first: "Tous", options: async () => Object.keys(images.agents).sort().map((name) => [name, name]) },
  role: { label: "Rôle", first: "Tous", options: async () => [...new Set(Object.values(images.agents).map((agent) => agent.role))].sort().map((name) => [name, name]) },
  carte: { label: "Carte", first: "Toutes", options: column("fct_map", "map_name") },
  categorie: { label: "Catégorie", first: "Toutes", options: async () => [...new Set(Object.values(images.weapons).map((weapon) => weapon.category))].sort().map((name) => [name, name]) },
  manches: { label: "Manches minimum", type: "number" },
};

export async function filterBar(names, changed, { placeholder } = {}) {
  const bar = h("form", { class: "filters", role: "search", onsubmit: (event) => event.preventDefault() });
  let timer;
  async function set(name, value) {
    const next = { ...params, [name]: value || undefined };
    // Changer de saison ou de circuit rend caduques la compétition et l'équipe.
    if (name === "annee" || name === "circuit") { delete next.competition; delete next.equipe; }
    setParams(next);
    keepUrl();
    dispatchEvent(new Event("filtres"));
    await changed();
  }
  async function build() {
    const fields = await Promise.all(names.map(async (name) => {
      const filter = FILTERS[name];
      if (filter.type) {
        return h("label", { class: `field${filter.type === "search" ? " wide" : ""}` }, filter.label, h("input", { type: filter.type, name, min: 0, step: 50, placeholder: filter.type === "search" ? placeholder : "auto", value: params[name] ?? "", oninput: (event) => {
          clearTimeout(timer);
          const { value } = event.target;
          timer = setTimeout(() => set(name, value.trim()), 220);
        } }));
      }
      const options = await filter.options();
      const current = filter.current?.() ?? params[name] ?? "";
      if (current && !options.some(([value]) => value === current)) options.push([current, current]);
      return h("label", { class: "field" }, filter.label, h("select", { name, onchange: async (event) => { await set(name, event.target.value); await build(); bar.elements[name]?.focus(); } },
        filter.first ? h("option", { value: "" }, filter.first) : null, options.map(([value, label]) => h("option", { value, selected: value === current }, label))));
    }));
    const dirty = names.some((name) => params[name]);
    bar.replaceChildren(...fields, ...(dirty ? [h("button", { type: "button", class: "ghost", onclick: async () => {
      setParams(Object.fromEntries(Object.entries(params).filter(([name]) => !names.includes(name))));
      keepUrl();
      dispatchEvent(new Event("filtres"));
      await changed();
      await build();
    } }, "Effacer")] : []));
  }
  await build();
  return bar;
}

// Une page de liste : un titre, des filtres, un résultat qui suit les filtres.
export async function listPage(page, { title, intro, filters, placeholder, render }) {
  const target = h("div", { "aria-live": "polite" });
  let turn = 0;
  const update = async () => {
    const mine = ++turn;
    target.classList.add("busy");
    let nodes;
    try { nodes = [await render()].flat().filter(Boolean); } catch (error) { nodes = [h("p", { class: "error" }, error.message)]; }
    if (mine !== turn) return;
    target.classList.remove("busy");
    target.replaceChildren(...nodes);
  };
  const bar = await filterBar(filters, update, { placeholder });
  page.replaceChildren(h("div", { class: "wrap" }, h("div", { class: "stack" }, h("h1", {}, title), intro ? h("p", { class: "muted" }, intro) : null), bar, target));
  await update();
}

export const matches = (column) => params.recherche ? `(${[column].flat().map((name) => `contains(strip_accents(lower(${name})), strip_accents(lower(${quote(params.recherche)})))`).join(" OR ")})` : "TRUE";

// Un tableau dont chaque colonne sait se dessiner. Le tri vit dans l'adresse.
export function dataTable(rows, columns, { sort, onSort } = {}) {
  return h("div", { class: "tablewrap", tabindex: "0", role: "region", "aria-label": "Tableau" }, h("table", {},
    h("thead", {}, h("tr", {}, columns.map((entry) => h("th", { scope: "col", class: entry.num ? "num" : null, title: entry.title, "aria-sort": sort && sort.key === entry.key ? (sort.desc ? "descending" : "ascending") : null },
      onSort && entry.key && entry.num ? h("button", { type: "button", onclick: () => onSort(entry.key) }, entry.label, sort.key === entry.key ? (sort.desc ? " ↓" : " ↑") : "") : entry.label)))),
    h("tbody", {}, rows.map((row, index) => h("tr", {}, columns.map((entry) => h("td", { class: entry.num ? "num" : null }, entry.cell ? entry.cell(row, index) : format(row[entry.key]))))))));
}
