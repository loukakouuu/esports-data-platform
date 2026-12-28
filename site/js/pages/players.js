// Les joueurs : le classement, puis la fiche.

import { draw } from "../charts.js";
import { query } from "../db.js";
import { format, h } from "../dom.js";
import { quote } from "../parameters.js";
import { images, keepUrl, params, seasonName, setParams, shortName, to, where, year } from "../state.js";
import { isPlayer, METRICS, playersSql, RATES } from "../stats.js";
import { agentColor, agentIcon, crest, dataTable, day, empty, filterBar, listPage, matches, meter, picture, playerLink, records, section, splash, teamColor, teamLink } from "../ui.js";

export async function playerList(page) {
  const render = async () => {
    const [key, way] = (params.tri ?? "acs").split("-");
    const sort = { key: key in METRICS || key === "manches" ? key : "acs", desc: way !== "asc" };
    const rows = await records(playersSql({ use: ["equipe", "agent", "role", "carte"], order: sort.key, desc: sort.desc, limit: 200, extra: matches(["nom", "player"]) }));
    if (!rows.length) return empty();
    const top = Math.max(...rows.map((row) => row[sort.key]));
    const least = Math.min(...rows.map((row) => row.manches));
    const value = (name) => (row) => h("span", { style: "display:inline-grid;gap:4px;min-width:52px" }, format(row[name]) + (METRICS[name]?.unit ?? ""), sort.key === name ? meter((100 * row[name]) / top, "var(--accent)") : null);
    return [h("p", { class: "muted small", style: "margin-bottom:10px" }, `${rows.length === 200 ? "Les 200 premiers" : `${rows.length} joueur${rows.length > 1 ? "s" : ""}`}, à partir de ${format(least)} manches.`),
      dataTable(rows, [
        { label: "", num: true, cell: (_, index) => h("span", { class: "muted" }, String(index + 1)) },
        { label: "Joueur", cell: (row) => playerLink(row.player, row.nom, row.agent, 34) },
        { label: "Équipe", cell: (row) => row.equipe ? teamLink(row.equipe) : "" },
        { key: "manches", label: "Manches", num: true, cell: value("manches") },
        ...Object.entries(METRICS).map(([name, metric]) => ({ key: name, label: metric.label, title: metric.title, num: true, cell: value(name) })),
      ], { sort, onSort: async (name) => {
        setParams({ ...params, tri: sort.key === name && sort.desc ? `${name}-asc` : name });
        keepUrl();
        document.querySelector("#page [aria-live]").replaceChildren(...[await render()].flat());
      } })];
  };
  await listPage(page, { title: "Joueurs", filters: ["recherche", "annee", "circuit", "competition", "equipe", "role", "agent", "carte", "manches"], placeholder: "Pseudo", render });
}

async function weaponsOf(name) {
  // GRID et Liquipedia n'ont pas d'identifiant commun : on ne rapproche qu'un pseudo sans homonyme.
  const scope = `lower(player_name) = lower(${quote(name)})${year() ? ` AND season = ${year()}` : ""}`;
  const [found] = await records(`SELECT count(DISTINCT player_key) AS joueurs FROM agg_player_weapon WHERE ${scope}`);
  const [twins] = await records(`SELECT count(DISTINCT player) AS joueurs FROM fct_player_map WHERE lower(player_name) = lower(${quote(name)})`);
  if (found.joueurs !== 1 || twins.joueurs !== 1) return [];
  const guns = Object.keys(images.weapons).map(quote).join(", ");
  return records(`SELECT weapon, sum(kills) AS kills FROM agg_player_weapon WHERE ${scope} AND weapon IN (${guns}) GROUP BY 1 HAVING sum(kills) > 0 ORDER BY 2 DESC LIMIT 6`);
}

export async function playerPage(page, id) {
  const scope = `${where()} AND ${isPlayer(id)}`;
  const [who] = await records(`SELECT arg_max(player_name, played_at) AS nom, arg_max(team, played_at) AS equipe FROM fct_player_map WHERE ${isPlayer(id)}`);
  if (!who?.nom) return page.replaceChildren(h("div", { class: "wrap" }, h("h1", {}, "Joueur introuvable"), h("a", { href: to("joueurs") }, "Voir tous les joueurs")));
  const bar = await filterBar(["annee", "circuit", "competition"], () => playerPage(page, id));
  const saved = params.manches;
  params.manches = "0";
  const everyone = playersSql({ limit: 100000, rank: true });
  params.manches = saved;
  const [[line], agents, maps, events, last, weapons] = await Promise.all([
    records(`SELECT * FROM (${everyone}) WHERE player = ${quote(id)}`),
    records(`SELECT agent, ${RATES} FROM fct_player_map WHERE ${scope} AND agent IS NOT NULL GROUP BY 1 ORDER BY cartes DESC`),
    records(`SELECT map_name, ${RATES} FROM fct_player_map WHERE ${scope} AND map_name IS NOT NULL GROUP BY 1 ORDER BY cartes DESC`),
    query(`SELECT regexp_replace(replace(tournament_name, 'Esports World Cup', 'EWC'), '^(VCT [0-9]+: |VALORANT )', '') AS competition, round(sum(acs * rounds_played) / sum(rounds_played), 1) AS acs FROM fct_player_map WHERE ${scope} GROUP BY 1 ORDER BY min(played_at)`),
    records(`SELECT series_key, played_at, tournament_name, map_name, agent, won_map, kills, deaths, assists, acs FROM fct_player_map WHERE ${scope} ORDER BY played_at DESC, map_number DESC LIMIT 12`),
    weaponsOf(who.nom),
  ]);
  const main = line?.agent;
  const team = line?.equipe ?? who.equipe;
  const chart = h("div", {});
  const hero = h("section", { class: "hero", style: `--tint:${agentColor(main)}` }, splash(maps[0]?.map_name ?? "Ascent", { loading: "eager" }), main ? picture(images.agents[main].portrait, { class: "portrait", loading: "eager" }) : null,
    h("div", { class: "inner one" }, h("div", { class: "lead" }, team ? teamLink(team, 34) : null, h("h1", {}, who.nom), h("p", { class: "muted" }, line ? `${main}, ${images.agents[main]?.role ?? "rôle inconnu"}. ${format(line.cartes)} cartes, ${format(line.manches)} manches.` : "Aucune carte sur cette période."), bar)));
  if (!line) return page.replaceChildren(hero, h("div", { class: "wrap" }, empty(`Rien pour ${seasonName().toLowerCase()} : essaie une autre année ou un autre circuit.`)));

  // Sur peu de manches, un rang ne veut rien dire : on montre la valeur seule.
  const ranked = line.manches >= 200;
  const standing = (name) => {
    const top = Math.max(1, Math.round(100 * (1 - line[`p_${name}`])));
    return h("span", { class: `small ${top <= 10 ? "top10" : "muted"}` }, top <= 50 ? `Top ${top} %` : `Devant ${100 - top} %`);
  };
  page.replaceChildren(hero, h("div", { class: "wrap" },
    h("div", { class: "stats" }, Object.entries(METRICS).map(([name, metric]) => h("div", { title: metric.title }, h("span", { class: "small muted" }, metric.long ? `${metric.long} / 100` : metric.label), h("b", {}, format(line[name]) + (metric.unit ?? "")), ranked && name !== "clutchs" ? standing(name) : null))),
    h("div", { class: "duo" },
      section("Agents", null, h("ol", { class: "rank" }, agents.slice(0, 8).map((row) => h("li", {}, h("div", { style: `--accent:${agentColor(row.agent)};grid-template-columns:36px minmax(0,1fr) auto auto` }, agentIcon(row.agent, 36), h("span", {}, h("strong", {}, row.agent), h("small", {}, `${row.cartes} carte${row.cartes > 1 ? "s" : ""}, ${format(row.victoires)} % gagnées`)), h("span", { class: "small muted" }, `K/D ${format(row.kd)}`), h("span", { class: "v", title: "ACS" }, format(row.acs))))))),
      section("Cartes", null, h("div", { class: "tiles", style: "--min:170px" }, maps.slice(0, 9).map((row) => h("div", { class: "tile map", style: "min-height:128px" }, splash(row.map_name), h("h3", {}, row.map_name), h("span", { class: "small" }, `ACS ${format(row.acs)}, ${format(row.victoires)} % en ${row.cartes}`)))))),
    weapons.length ? section("Armes", h("span", { class: "muted small" }, "Kills de la saison, d'après GRID"), h("div", { class: "tiles", style: "--min:190px" }, weapons.map((row) => h("div", { class: "tile weapon" }, picture(images.weapons[row.weapon].icon, { class: "w" }), h("div", { class: "row between" }, h("h3", {}, images.weapons[row.weapon].name), h("b", {}, format(row.kills))))))) : null,
    h("div", { class: "duo" },
      section("ACS par compétition", null, h("div", { class: "card" }, chart)),
      section("Dernières cartes", null, dataTable(last, [
        { label: "Match", cell: (row) => h("a", { href: to("match", row.series_key) }, day(row.played_at)) }, { label: "Carte", cell: (row) => row.map_name }, { label: "Agent", cell: (row) => row.agent ? agentIcon(row.agent, 28) : "" },
        { label: "", cell: (row) => h("span", { class: row.won_map ? "win" : "loss" }, row.won_map ? "Gagnée" : "Perdue") }, { label: "K/D/A", num: true, cell: (row) => `${row.kills}/${row.deaths}/${row.assists}` }, { key: "acs", label: "ACS", num: true },
      ])))));
  draw(chart, events, { type: "bar", x: "competition", y: "acs" });
}
