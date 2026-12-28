// Les joueurs : le classement, puis la fiche.

import { draw } from "../charts.js";
import { query } from "../db.js";
import { count, format, h } from "../dom.js";
import { t } from "../i18n.js";
import { quote } from "../parameters.js";
import { asked, lexicon, SHEETS } from "../lexicon.js";
import { images, keepUrl, params, setParams, to, where } from "../state.js";
import { find } from "../words.js";
import { isPlayer, METRICS, playersSql, RATES } from "../stats.js";
import { agentColor, agentIcon, crest, dataTable, day, empty, filterBar, listPage, meter, metricText, named, nothing, picture, playerLink, rating, records, section, splash, teamColor, teamLink } from "../ui.js";

export async function playerList(page) {
  const render = async () => {
    const [key, way] = (params.tri ?? "rating").split("-");
    const sort = { key: key in METRICS || key === "manches" ? key : "rating", desc: way !== "asc" };
    const search = await asked(SHEETS);
    // Un joueur cherché par son nom se montre, même s'il a peu joué.
    const floor = params.manches ?? (search.kinds.includes("joueur") ? 0 : undefined);
    const rows = search.sql ? await records(playersSql({ use: ["equipe", "agent", "role", "carte"], order: sort.key, desc: sort.desc, limit: 200, asked: search.sql, least: floor })) : [];
    const china = await chineseSeason();
    if (!rows.length) return china ?? nothing();
    const top = Math.max(...rows.map((row) => row[sort.key]));
    const least = Math.min(...rows.map((row) => row.manches));
    const value = (name) => (row) => h("span", { style: "display:inline-grid;gap:4px;min-width:52px" }, metricText(name, row[name], METRICS[name]), sort.key === name && name !== "rating" ? meter((100 * row[name]) / top, "var(--accent)") : null);
    return [china, china ? h("h2", { style: "margin:36px 0 10px" }, t("Sur la scène internationale")) : null, h("p", { class: "muted small", style: "margin-bottom:10px" }, t`${rows.length === 200 ? t("Les 200 premiers") : count(rows.length, "joueur", "joueurs")}, à partir de ${format(least)} manches.`),
      dataTable(rows, [
        { label: "", num: true, cell: (_, index) => h("span", { class: "muted" }, String(index + 1)) },
        { label: t("Joueur"), cell: (row) => playerLink(row.player, row.nom, row.agent, 34, row.role) },
        { label: t("Équipe"), cell: (row) => row.equipe ? teamLink(row.equipe) : "" },
        { key: "manches", label: t("Manches"), num: true, cell: value("manches") },
        ...Object.entries(METRICS).map(([name, metric]) => ({ key: name, label: metric.label, title: metric.title, num: true, cell: value(name) })),
      ], { sort, onSort: async (name) => {
        setParams({ ...params, tri: sort.key === name && sort.desc ? `${name}-asc` : name });
        keepUrl();
        document.querySelector("#page [aria-live]").replaceChildren(...[await render()].flat().filter(Boolean));
      } })];
  };
  await listPage(page, { title: t("Joueurs"), intro: t("Rating : 1,00 est le joueur moyen du circuit. C'est un calcul de ce projet, à partir des kills, morts, dégâts, KAST et duels d'ouverture ; il ne reprend pas celui de vlr.gg."), filters: { search: t("Pseudo, équipe, agent, carte"), main: ["competition", "role"], extra: ["equipe", "agent", "carte", "manches"] }, render });
}

// La ligue chinoise n'a pas de feuille de match ici ; GRID en donne les totaux.
export async function chineseSeason(team = params.equipe) {
  if ((params.region !== "china" && !team) || params.competition || params.carte) return null;
  const names = params.recherche ? find(params.recherche, (await lexicon()).filter((entry) => entry.kind === "grid" || entry.kind === "equipe")).map((hit) => quote(hit.entry.value)) : null;
  const rows = await records(`SELECT player_name, last_team, main_agent, maps_played, rounds_played, round(kills / nullif(deaths, 0), 2) AS kd, round(kills / rounds_played, 2) AS kpr,
    round(100 * first_kills / rounds_played, 1) AS fk, round(100 * rounds_survived / rounds_played, 1) AS survie, last_standing_won AS seul
    FROM agg_player_survival WHERE last_team IN (SELECT team FROM dim_team WHERE region = 'china') AND ${names ? `(player_name IN (${names.join(", ") || "''"}) OR last_team IN (${names.join(", ") || "''"}))` : "rounds_played >= 0.25 * (SELECT max(rounds_played) FROM agg_player_survival)"}
    ${team ? `AND last_team = ${quote(team)}` : ""} ORDER BY kd DESC, player_name`);
  if (!rows.length) return null;
  return h("section", { class: "stack" }, h("div", {}, h("h2", {}, t("La saison entière, ligue chinoise comprise")), h("p", { class: "muted small", style: "margin-top:6px" }, t("D'après GRID, qui ne publie ni ADR ni KAST : pas de Rating possible."))),
    dataTable(rows, [
      { label: "", num: true, cell: (_, index) => h("span", { class: "muted" }, String(index + 1)) },
      { label: t("Joueur"), cell: (row) => h("a", { class: "who", href: to("armes", null, { recherche: row.player_name }) }, agentIcon(row.main_agent, 34), named(row.player_name, images.agents[row.main_agent]?.role)) },
      { label: t("Équipe"), cell: (row) => h("span", { class: "who" }, crest(row.last_team, 28), h("span", {}, row.last_team)) },
      { key: "maps_played", label: t("Cartes"), num: true }, { key: "rounds_played", label: t("Manches"), num: true }, { key: "kd", label: "K/D", num: true }, { key: "kpr", label: t("Kills / manche"), num: true }, { key: "fk", label: t("PK/100"), num: true, title: t("Premiers kills pour 100 manches") },
      { label: t("Survie"), num: true, title: t("Manches finies en vie"), cell: (row) => t`${format(row.survie)} %` }, { key: "seul", label: t("Dernier debout"), num: true, title: t("Manches gagnées en étant le seul survivant de l'équipe") },
    ]));
}

async function weaponsOf(name) {
  // GRID et Liquipedia n'ont pas d'identifiant commun : on ne rapproche qu'un pseudo sans homonyme.
  const scope = `lower(player_name) = lower(${quote(name)})`;
  const [found] = await records(`SELECT count(DISTINCT player_key) AS joueurs FROM agg_player_weapon WHERE ${scope}`);
  const [twins] = await records(`SELECT count(DISTINCT player) AS joueurs FROM fct_player_map WHERE lower(player_name) = lower(${quote(name)})`);
  if (found.joueurs !== 1 || twins.joueurs !== 1) return [];
  const guns = Object.keys(images.weapons).map(quote).join(", ");
  return records(`SELECT weapon, sum(kills) AS kills FROM agg_player_weapon WHERE ${scope} AND weapon IN (${guns}) GROUP BY 1 HAVING sum(kills) > 0 ORDER BY 2 DESC LIMIT 6`);
}

export async function playerPage(page, id) {
  const scope = `${where({ fiche: true })} AND ${isPlayer(id)}`;
  const [who] = await records(`SELECT arg_max(player_name, played_at) AS nom, arg_max(team, played_at) AS equipe, arg_max(circuit, played_at) AS circuit FROM fct_player_map WHERE ${isPlayer(id)}`);
  if (!who?.nom) return page.replaceChildren(h("div", { class: "wrap" }, h("h1", {}, t("Joueur introuvable")), h("a", { href: to("joueurs") }, t("Voir tous les joueurs"))));
  const bar = await filterBar({ main: ["competition"], among: `SELECT series_key FROM fct_player_map WHERE ${isPlayer(id)}` }, () => playerPage(page, id));
  const everyone = playersSql({ limit: 100000, rank: true, least: 0, scope: { fiche: true, circuit: who.circuit } });
  const [[line], agents, maps, events, last, weapons] = await Promise.all([
    records(`SELECT * FROM (${everyone}) WHERE ${isPlayer(id)}`),
    records(`SELECT agent, ${RATES} FROM fct_player_map WHERE ${scope} AND agent IS NOT NULL GROUP BY 1 ORDER BY cartes DESC`),
    records(`SELECT map_name, ${RATES} FROM fct_player_map WHERE ${scope} AND map_name IS NOT NULL GROUP BY 1 ORDER BY cartes DESC`),
    query(`SELECT regexp_replace(replace(tournament_name, 'Esports World Cup', 'EWC'), '^(VCT [0-9]+: |VALORANT )', '') AS competition, round(sum(rating * rounds_played) / sum(rounds_played), 2) AS rating FROM fct_player_map WHERE ${scope} GROUP BY 1 ORDER BY min(played_at)`),
    records(`SELECT series_key, played_at, tournament_name, map_name, agent, won_map, kills, deaths, assists, acs, rating FROM fct_player_map WHERE ${scope} ORDER BY played_at DESC, map_number DESC LIMIT 12`),
    weaponsOf(who.nom),
  ]);
  const main = line?.agent;
  const team = line?.equipe ?? who.equipe;
  const chart = h("div", {});
  const hero = h("section", { class: "hero", style: `--tint:${agentColor(main)}` }, splash(maps[0]?.map_name ?? "Ascent", { loading: "eager" }), main ? picture(images.agents[main].portrait, { class: "portrait", loading: "eager" }) : null,
    h("div", { class: "inner one" }, h("div", { class: "lead" }, team ? teamLink(team, 34) : null, h("h1", {}, who.nom), h("p", { class: "muted" }, line ? t`${t(line.role ?? t("Rôle inconnu"))}, surtout sur ${main}. ${format(line.cartes)} cartes, ${format(line.manches)} manches.` : t("Aucune carte dans ce tournoi.")))));
  if (!line) return page.replaceChildren(hero, h("div", { class: "wrap" }, bar, empty(t("Ce joueur n'a pas joué ce tournoi."))));

  // Sur peu de manches, un rang ne veut rien dire : on montre la valeur seule.
  const ranked = line.manches >= 200;
  const standing = (name) => {
    const top = Math.max(1, Math.round(100 * (1 - line[`p_${name}`])));
    return h("span", { class: `small ${top <= 10 ? "top10" : "muted"}` }, top <= 50 ? t`Top ${top} %` : t`Devant ${100 - top} %`);
  };
  page.replaceChildren(hero, h("div", { class: "wrap" }, bar,
    h("div", { class: "stats" }, Object.entries(METRICS).map(([name, metric]) => h("div", { title: metric.title }, h("span", { class: "small muted" }, metric.long ? `${metric.long} / 100` : metric.label), h("b", {}, metricText(name, line[name], metric)), ranked && name !== "clutchs" ? standing(name) : null))),
    h("div", { class: "duo" },
      section("Agents", null, h("ol", { class: "rank" }, agents.slice(0, 8).map((row) => h("li", {}, h("div", { style: `--accent:${agentColor(row.agent)};grid-template-columns:36px minmax(0,1fr) auto auto` }, agentIcon(row.agent, 36), h("span", {}, h("strong", {}, row.agent), h("small", {}, t`${count(row.cartes, "carte", "cartes")}, ${format(row.victoires)} % gagnées`)), h("span", { class: "small muted" }, `ACS ${format(row.acs)}`), h("span", { class: "v", title: "Rating" }, rating(row.rating))))))),
      section(t("Rating par carte"), null, h("div", { class: "tiles", style: "--min:190px" }, maps.slice(0, 9).map((row) => h("a", { class: "tile map", style: "min-height:140px", href: to("carte", row.map_name) }, splash(row.map_name), h("div", { class: "row between", style: "flex-wrap:nowrap" }, h("h3", {}, row.map_name), h("b", { class: "big", title: "Rating" }, rating(row.rating))), h("span", { class: "small" }, t`${count(row.cartes, "carte", "cartes")}, ${format(row.victoires)} % gagnées, ACS ${format(row.acs)}`)))))),
    weapons.length ? section(t("Armes"), h("span", { class: "muted small" }, t("Kills de la saison, d'après GRID")), h("div", { class: "tiles", style: "--min:190px" }, weapons.map((row) => h("div", { class: "tile weapon" }, picture(images.weapons[row.weapon].icon, { class: "w" }), h("div", { class: "row between" }, h("h3", {}, images.weapons[row.weapon].name), h("b", {}, format(row.kills))))))) : null,
    h("div", { class: "duo" },
      section(t("Rating par tournoi"), null, h("div", { class: "card" }, chart)),
      section(t("Dernières cartes"), null, dataTable(last, [
        { label: "Match", cell: (row) => h("a", { href: to("match", row.series_key) }, day(row.played_at)) }, { label: t("Carte"), cell: (row) => row.map_name }, { label: "Agent", cell: (row) => row.agent ? agentIcon(row.agent, 28) : "" },
        { label: "", cell: (row) => h("span", { class: row.won_map ? "win" : "loss" }, row.won_map ? t("Gagnée") : t("Perdue")) }, { label: "K/D/A", num: true, cell: (row) => `${row.kills}/${row.deaths}/${row.assists}` }, { key: "acs", label: "ACS", num: true }, { label: "Rating", num: true, cell: (row) => rating(row.rating) },
      ])))));
  draw(chart, events, { type: "bar", x: "competition", y: "rating" });
}
