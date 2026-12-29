// Les pièces communes aux pages : blasons, cartes de match, filtres, tableaux.

import { query, records } from "./db.js";
import { format, h } from "./dom.js";
import { locale, t } from "./i18n.js";
import { lexicon } from "./lexicon.js";
import { images, keepUrl, params, REGIONS, setParams, shortName, teams, to, where } from "./state.js";
import { teamMaps } from "./stats.js";
import { regionOf } from "./tournament.js";
import { find, fold } from "./words.js";

export { records };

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
  if (images.teams[team]?.color) return images.teams[team].color;
  let hue = 0;
  for (const letter of team ?? "") hue = (hue * 31 + letter.codePointAt(0)) % 360;
  return `hsl(${hue} 55% 45%)`;
}
export const agentColor = (agent) => images.agents[agent]?.color ?? "#333a52";

export function crest(team, size = 32) {
  const known = images.teams[team];
  if (known) return h("span", { class: `crest logo${known.dark ? " light" : ""}`, style: `--size:${size}px` }, picture(known.logo));
  const short = teams.get(team)?.short_name;
  if (short) return h("span", { class: "crest", style: `--size:${size}px;--c:${teamColor(team)};${short.length > 3 ? "font-size:calc(var(--size) * .32)" : ""}`, "aria-hidden": "true" }, short);
  const words = (team ?? "?").replace(/\b(Team|Esports|Gaming)\b/g, "").trim().split(/\s+/);
  const letters = words.length > 1 ? words.map((word) => word[0]).join("").slice(0, 3) : (words[0] || team).slice(0, words[0]?.length <= 3 ? 3 : 2);
  return h("span", { class: "crest", style: `--size:${size}px;--c:${teamColor(team)}`, "aria-hidden": "true" }, letters.toUpperCase());
}
export function agentIcon(agent, size = 32) {
  // GRID écrit « Kay/o » là où le jeu écrit « KAY/O ».
  const known = images.agents[agent] ?? Object.entries(images.agents).find(([name]) => name.toLowerCase() === agent?.toLowerCase())?.[1];
  if (!known) return h("span", { class: "crest", style: `--size:${size}px;--c:#333a52` }, "?");
  return picture(known.icon, { class: "agent", alt: agent, title: agent, style: `--size:${size}px;--c:${known.color}` });
}
export const teamLink = (team, size = 28) => h("a", { class: "who", href: to("equipe", team) }, crest(team, size), h("span", {}, team));
export const playerLink = (id, name, agent, size = 32, role = null) => h("a", { class: "who", href: to("joueur", id) }, agent ? agentIcon(agent, size) : null, named(name, role));
export const named = (name, role) => h("span", {}, name, role ? h("small", { class: "role" }, t(role)) : null);
export const splash = (map, attributes = {}) => images.maps[map] ? picture(images.maps[map].splash, { class: "bg", ...attributes }) : null;

const DAY = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const LONG = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export const day = (value) => DAY.format(new Date(value));
export const longDay = (value) => LONG.format(new Date(value));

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
export const fact = (value, label) => h("div", {}, h("b", {}, value), h("span", {}, t(label)));
export const meter = (share, color) => h("div", { class: "bar", style: `--w:${Math.max(0, Math.min(100, share))}%${color ? `;--k:${color}` : ""}` }, h("i"));
export const empty = (text = t("Rien ne correspond à ces filtres.")) => h("p", { class: "state" }, text);

// Un Rating estimé se lit « ≈ 1,05 » : voir chinaNote.
export const rating = (value, estimated = false) => value === null || value === undefined ? "–" : h("span", { class: value >= 1.1 ? "win" : value < 0.9 ? "loss" : null, title: estimated ? t("Estimé pour la ligue chinoise, d'après kills, morts, assistances et ACS") : null }, `${estimated ? "≈ " : ""}${value.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
export const ratingOf = (row) => rating(row.rating, row.estime);
export const metricText = (name, value, metric) => name === "rating" ? rating(value) : value === null || value === undefined ? "–" : (metric?.digits ? value.toLocaleString(locale, { minimumFractionDigits: metric.digits }) : format(value)) + (metric?.unit ?? "");
export const chinaNote = (name = params.competition ?? "") => params.region === "china" || /China/.test(name) ? h("p", { class: "note" }, t("Ligue chinoise : Liquipedia n'y relève ni KAST, ni dégâts, ni duels d'ouverture, ni clutchs. Le Rating est donc estimé (≈) d'après les kills, les morts, les assistances et l'ACS, à 0,05 près en moyenne sur une carte et 0,01 sur une saison.")) : null;

// Les tournois par famille, les rendez-vous mondiaux d'abord.
export const CIRCUITS = { international: t("Internationaux"), ...REGIONS, gc: "Game Changers" };
const byCircuit = (names) => Object.keys(CIRCUITS).flatMap((circuit) => names.filter((name) => regionOf(name) === circuit).map((name) => [name, shortName(name), CIRCUITS[circuit]]));

// Les filtres qu'une page peut demander. `written` : la liste est longue, on y cherche au clavier.
// Le premier choix dit de quoi il s'agit.
const FILTERS = {
  competition: { label: t("Tournoi"), first: t("Tous les tournois"), written: true, options: async (among) => byCircuit((await query(`SELECT tournament_name FROM fct_series WHERE ${among ? `series_key IN (${among})` : where({ competition: null })} GROUP BY 1 ORDER BY min(played_at) DESC`)).rows.map(([value]) => value)) },
  equipe: { label: t("Équipe"), first: t("Toutes les équipes"), written: true, options: async () => (await query(`SELECT DISTINCT team FROM (${teamMaps({ scope: { competition: null } })}) ORDER BY lower(team)`)).rows.map(([value]) => [value, value, REGIONS[teams.get(value)?.region] ?? ""]).sort((a, b) => a[2].localeCompare(b[2])) },
  agent: { label: "Agent", first: t("Tous les agents"), options: async () => Object.keys(images.agents).sort().map((name) => [name, name]) },
  role: { label: t("Rôle"), first: t("Tous les rôles"), options: async () => [...new Set(Object.values(images.agents).map((agent) => agent.role))].sort().map((name) => [name, t(name)]) },
  carte: { label: t("Carte"), first: t("Toutes les cartes"), options: async () => (await query(`SELECT DISTINCT map_name FROM fct_map WHERE ${where({ competition: null })} AND map_name IS NOT NULL ORDER BY 1`)).rows.map(([value]) => [value, value]) },
  categorie: { label: t("Catégorie"), first: t("Toutes les armes"), options: async () => [...new Set(Object.values(images.weapons).map((weapon) => weapon.category))].sort().map((name) => [name, t(name)]) },
  joueur: { label: t("Joueur"), first: t("Le meilleur Rating"), written: true, options: async () => (await query(`SELECT player, arg_max(player_name, played_at), arg_max(team, played_at) AS equipe FROM fct_player_map WHERE ${where({ sheet: true, competition: null })} GROUP BY 1 ORDER BY lower(equipe), lower(player)`)).rows },
  manches: { label: t("Manches minimum"), number: true },
};

async function change(values, changed) {
  setParams({ ...params, ...values });
  keepUrl();
  dispatchEvent(new Event("filtres"));
  await changed();
}

// Toujours au même endroit, à droite du titre : d'où viennent les équipes.
export function regionPills(changed) {
  const pills = h("div", { class: "pills", role: "group", "aria-label": t("Région") });
  const paint = () => pills.replaceChildren(...[["", t("Toutes")], ...Object.entries(REGIONS), ["gc", "Game Changers"]].map(([value, label]) =>
    h("button", { type: "button", "aria-pressed": String((params.region ?? "") === value), onclick: async () => {
      // L'équipe, le joueur et le tournoi choisis appartenaient à l'ancienne région.
      await change({ region: value || undefined, equipe: undefined, competition: undefined, joueur: undefined }, () => { paint(); return changed(); });
    } }, label)));
  paint();
  return pills;
}

// Une liste où l'on écrit : « stage 2 emea », « masters », fautes de frappe comprises.
function picker(name, filter, options, current, choose) {
  const entries = options.map(([value, label, group]) => ({ value, label, group, keys: [label, value.replace(/\b20\d\d\b/, ""), group, teams.get(value)?.short_name].filter(Boolean).map(fold) }));
  const id = `choix-${name}`;
  let links = [];
  let at = 0;
  const list = h("div", { class: "options", role: "listbox", id, "aria-label": filter.label });
  const mark = () => links.forEach((link, position) => {
    link.classList.toggle("at", position === at);
    if (position === at) { link.scrollIntoView({ block: "nearest" }); input.setAttribute("aria-activedescendant", link.id); }
  });
  const show = () => {
    const words = fold(input.value).split(" ").filter(Boolean);
    const hits = words.map((word) => new Set(find(word, entries).map((hit) => hit.entry)));
    const kept = entries.filter((entry) => hits.every((hit) => hit.has(entry)));
    const line = (value, label) => {
      const link = h("button", { type: "button", role: "option", id: `${id}-${links.length}`, tabindex: "-1", "aria-selected": String(value === current), onclick: () => choose(value) }, name === "equipe" && value ? crest(value, 22) : null, h("span", {}, label));
      links.push(link);
      return link;
    };
    links = [];
    const nodes = words.length ? [] : [line("", filter.first)];
    let group;
    for (const entry of kept) {
      if (entry.group && entry.group !== group) nodes.push(h("h4", {}, entry.group));
      group = entry.group;
      nodes.push(line(entry.value, entry.label));
    }
    list.replaceChildren(...(nodes.length ? nodes : [h("p", { class: "muted small", style: "padding:12px" }, t("Aucun résultat."))]));
    at = words.length ? 0 : Math.max(0, links.findIndex((link) => link.getAttribute("aria-selected") === "true"));
    mark();
  };
  const input = h("input", { type: "search", placeholder: t("Écrire pour chercher"), "aria-label": filter.label, role: "combobox", "aria-expanded": "true", "aria-controls": id, autocomplete: "off", spellcheck: "false", oninput: show, onkeydown: (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); at = (at + (event.key === "ArrowDown" ? 1 : -1) + links.length) % (links.length || 1); mark(); }
    if (event.key === "Enter") { event.preventDefault(); links[at]?.click(); }
    if (event.key === "Escape") { event.preventDefault(); open(false); button.focus(); }
  } });
  const menu = h("div", { class: "menu", hidden: true }, input, list);
  const open = (shown) => {
    menu.hidden = !shown;
    button.setAttribute("aria-expanded", String(shown));
    if (shown) { input.value = ""; show(); input.focus(); mark(); }
  };
  const button = h("button", { type: "button", name, class: current ? "on" : null, "aria-haspopup": "listbox", "aria-expanded": "false", "aria-label": `${filter.label} : ${entries.find((entry) => entry.value === current)?.label ?? filter.first}`, onclick: () => open(menu.hidden) }, h("span", {}, entries.find((entry) => entry.value === current)?.label ?? filter.first));
  return h("div", { class: "pick", onfocusout: (event) => { if (!event.currentTarget.contains(event.relatedTarget)) open(false); } }, button, menu);
}

// Une seule ligne : la recherche, les filtres courants, le reste derrière un bouton.
// `among` : pour une fiche, les seules rencontres où elle figure.
export async function filterBar({ search, main = [], extra = [], among }, changed) {
  const bar = h("form", { class: "filters", role: "search", onsubmit: (event) => event.preventDefault() });
  let open = extra.some((name) => params[name]);
  let timer;
  const input = search ? h("input", { type: "search", name: "recherche", placeholder: search, "aria-label": search, value: params.recherche ?? "", autocomplete: "off", spellcheck: "false", oninput: () => {
    clearTimeout(timer);
    timer = setTimeout(async () => { await change({ recherche: input.value.trim() || undefined }, changed); await build(); }, 220);
  } }) : null;
  async function field(name) {
    const filter = FILTERS[name];
    if (filter.number) return h("label", { class: "field inline" }, h("span", {}, filter.label), h("input", { type: "number", name, min: 0, step: 50, placeholder: "auto", value: params[name] ?? "", onchange: async (event) => { await change({ [name]: event.target.value || undefined }, changed); await build(); } }));
    const options = await filter.options(among);
    const current = params[name] ?? "";
    if (current && !options.some(([value]) => value === current)) options.push([current, shortName(current)]);
    if (filter.written) return picker(name, filter, options, current, async (value) => { await change({ [name]: value || undefined }, changed); await build(); bar.elements[name]?.focus(); });
    return h("select", { name, "aria-label": filter.label, class: current ? "on" : null, onchange: async (event) => { await change({ [name]: event.target.value || undefined }, changed); await build(); bar.elements[name]?.focus(); } },
      h("option", { value: "" }, filter.first), options.map(([value, label]) => h("option", { value, selected: value === current }, label)));
  }
  async function build() {
    const [first, rest] = await Promise.all([Promise.all(main.map(field)), Promise.all(open ? extra.map(field) : [])]);
    const hidden = extra.filter((name) => params[name]).length;
    const used = [search ? "recherche" : null, ...main, ...extra].filter((name) => name && params[name]);
    // Le champ de recherche reste en place : le remplacer ferait perdre le curseur.
    for (const node of [...bar.children]) if (node !== input) node.remove();
    if (input && !input.isConnected) bar.prepend(input);
    bar.append(...first,
      ...(extra.length ? [h("button", { type: "button", "aria-expanded": String(open), class: hidden ? "on" : null, onclick: async () => { open = !open; await build(); } }, hidden ? t`Filtres (${hidden})` : open ? t("Moins de filtres") : t("Plus de filtres"))] : []),
      ...(used.length ? [h("button", { type: "button", class: "ghost", onclick: async () => {
        clearTimeout(timer);
        if (input) input.value = "";
        await change(Object.fromEntries(used.map((name) => [name, undefined])), changed);
        await build();
      } }, t("Effacer"))] : []),
      ...(rest.length ? [h("div", { class: "extra" }, rest)] : []));
  }
  await build();
  return bar;
}

export function entryIcon(entry, size = 32) {
  if (entry.team) return crest(entry.team, size);
  if (entry.agent) return agentIcon(entry.agent, size);
  if (entry.image) return picture(entry.image, { class: `thumb${entry.gun ? " gun" : ""}` });
  return null;
}
// Rien dans cette page ne porte ce nom : dire où il se trouve.
export async function nothing() {
  const hits = params.recherche ? find(params.recherche, await lexicon()).filter((hit) => !hit.entry.hidden).slice(0, 8) : [];
  if (!hits.length) return empty(params.recherche ? t`Rien ne s'appelle « ${params.recherche} ».` : undefined);
  return h("div", { class: "stack" }, h("p", { class: "muted" }, t`Rien ici pour « ${params.recherche} » avec ces filtres. Ailleurs sur le site :`),
    h("div", { class: "chips" }, hits.map(({ entry }) => h("a", { class: "chip", href: entry.href() }, entryIcon(entry, 24), entry.name, entry.note ? h("span", { class: "muted" }, entry.note) : null))));
}

// Une page de liste : un titre et sa région, une ligne de filtres, le résultat.
export async function listPage(page, { title, tabs, intro, filters, regions = true, render }) {
  const target = h("div", { "aria-live": "polite" });
  let turn = 0;
  const update = async () => {
    const mine = ++turn;
    target.classList.add("busy");
    let nodes;
    try { nodes = [await render(update)].flat().filter(Boolean); } catch (error) { nodes = [h("p", { class: "error" }, error.message)]; }
    if (mine !== turn) return;
    target.classList.remove("busy");
    target.replaceChildren(...nodes);
  };
  const hold = h("div", { class: "toolbar" });
  const build = async () => { if (filters) hold.replaceChildren(await filterBar(filters, update)); };
  await build();
  page.replaceChildren(h("div", { class: "wrap list" }, tabs, h("header", { class: "head" }, h("h1", {}, title), regions ? regionPills(async () => { await update(); await build(); }) : null, intro ? h("p", { class: "muted" }, intro) : null), filters ? hold : null, target));
  await update();
}

// Un tableau dont chaque colonne sait se dessiner. Le tri vit dans l'adresse.
export function dataTable(rows, columns, { sort, onSort } = {}) {
  return h("div", { class: rows.length > 20 ? "tablewrap" : "tablewrap whole", tabindex: "0", role: "region", "aria-label": t("Tableau") }, h("table", {},
    h("thead", {}, h("tr", {}, columns.map((entry) => h("th", { scope: "col", class: entry.class ?? (entry.num ? "num" : null), title: entry.title, "aria-sort": sort && sort.key === entry.key ? (sort.desc ? "descending" : "ascending") : null },
      onSort && entry.key && entry.num ? h("button", { type: "button", onclick: () => onSort(entry.key) }, entry.label, sort.key === entry.key ? (sort.desc ? " ↓" : " ↑") : "") : entry.label)))),
    h("tbody", {}, rows.map((row, index) => h("tr", {}, columns.map((entry) => h("td", { class: entry.class ?? (entry.num ? "num" : null) }, entry.cell ? entry.cell(row, index) : format(row[entry.key]))))))));
}
