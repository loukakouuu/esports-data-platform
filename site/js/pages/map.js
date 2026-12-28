// La fiche d'une carte : qui on y joue, avec quoi, et qui y brille.

import { draw } from "../charts.js";
import { query } from "../db.js";
import { format, h } from "../dom.js";
import { quote } from "../parameters.js";
import { images, params, shortName, to, where } from "../state.js";
import { METRICS, playersSql, teamMaps } from "../stats.js";
import { agentColor, agentIcon, chinaNote, crest, dataTable, empty, fact, filterBar, MATCH, matchCard, metricText, more, playerLink, rating, records, regionPills, section, splash, teamColor, teamLink } from "../ui.js";

const ENDINGS = "CASE outcome WHEN 'Enemy eliminated' THEN 'Équipe éliminée' WHEN 'Spike detonated' THEN 'Spike explosé' WHEN 'Spike defused' THEN 'Spike désamorcé' ELSE 'Temps écoulé' END";

export async function mapPage(page, name) {
  if (!images.maps[name]) return page.replaceChildren(h("div", { class: "wrap" }, h("h1", {}, "Carte introuvable"), h("a", { href: to("cartes") }, "Voir toutes les cartes")));
  const again = () => mapPage(page, name);
  const here = `map_name = ${quote(name)}`;
  const facts = `${where()} AND ${here}`;
  const sheets = `${where({ sheet: true })} AND ${here}`;
  const [[total], [veto], agents, comps, players, teams, best, last, endings, bar] = await Promise.all([
    records(`SELECT count(*) AS cartes, round(100 * sum(side_1_atk_rounds + side_2_atk_rounds) / sum(rounds_played), 1) AS attaque, round(100 * avg(went_to_overtime::INT), 1) AS prolongation, round(avg(duration_seconds) / 60) AS duree, round(avg(rounds_played), 1) AS manches FROM fct_map WHERE ${facts}`),
    records(`SELECT count(*) FILTER (WHERE action = 'pick') AS choisie, count(*) FILTER (WHERE action = 'ban') AS interdite FROM fct_veto WHERE ${facts}`),
    records(`SELECT agent, round(100 * count(*) / (SELECT count(DISTINCT (map_key, team)) FROM fct_player_map WHERE ${sheets}), 1) AS presence, round(100 * avg(won_map::INT), 1) AS victoires, round(sum(rating * rounds_played) / sum(rounds_played), 2) AS rating
      FROM fct_player_map WHERE ${sheets} AND agent IS NOT NULL GROUP BY 1 ORDER BY 2 DESC, 3 DESC LIMIT 10`),
    records(`WITH compos AS (SELECT map_key, team, bool_or(won_map) AS gagnee, string_agg(agent, '|' ORDER BY agent) AS compo FROM fct_player_map WHERE ${sheets} AND agent IS NOT NULL AND team IS NOT NULL GROUP BY 1, 2 HAVING count(*) = 5),
      parts AS (SELECT compo, team, count(*) AS n, sum(gagnee::INT) AS w FROM compos GROUP BY 1, 2)
      SELECT compo, sum(n) AS fois, sum(w) AS gagnees, round(100 * sum(w) / sum(n), 1) AS victoires, count(*) AS equipes, string_agg(team, '|' ORDER BY n DESC, team) AS qui FROM parts GROUP BY 1 ORDER BY fois DESC, victoires DESC LIMIT 8`),
    records(playersSql({ asked: here, limit: 12 })),
    records(`WITH f AS (${teamMaps({ asked: here })})
      SELECT team, count(*) AS cartes, sum(won_map::INT) AS gagnees, round(100 * avg(won_map::INT), 1) AS victoires FROM f GROUP BY 1 HAVING count(*) >= (SELECT 0.25 * max(n) FROM (SELECT count(*) AS n FROM f GROUP BY team)) ORDER BY 4 DESC, 2 DESC LIMIT 8`),
    records(`SELECT player, player_name, team, agent, rating, acs, kills, deaths, series_key, tournament_name FROM fct_player_map WHERE ${sheets} ORDER BY rating DESC NULLS LAST LIMIT 6`),
    records(`SELECT ${MATCH} FROM fct_series WHERE ${where()} AND series_key IN (SELECT series_key FROM fct_map WHERE ${here}) ORDER BY played_at DESC LIMIT 6`),
    query(`SELECT ${ENDINGS} AS fin, round(100 * count(*) / sum(count(*)) OVER (), 1) AS part FROM fct_round WHERE ${facts} AND outcome IS NOT NULL GROUP BY 1 ORDER BY 2 DESC`),
    filterBar({ main: ["competition"] }, again),
  ]);
  const hero = h("section", { class: "hero" }, splash(name, { loading: "eager" }), h("div", { class: "inner one" }, h("div", { class: "lead" }, h("a", { class: "more", href: to("cartes") }, "Cartes"), h("h1", { style: "font-size:clamp(3rem,8vw,5.5rem)" }, name),
    total.cartes ? h("div", { class: "facts wide" }, fact(format(total.cartes), "fois jouée"), fact(`${format(total.attaque)} %`, "manches gagnées en attaque"), veto.choisie + veto.interdite ? fact(`${veto.choisie} / ${veto.interdite}`, "choisie / interdite") : null, fact(`${format(total.prolongation)} %`, "prolongations"), total.duree ? fact(`${format(total.duree)} min`, "en moyenne") : null) : null)));
  const tools = h("div", { class: "toolbar row between" }, regionPills(again), bar);
  if (!total.cartes) return page.replaceChildren(hero, h("div", { class: "wrap" }, tools, chinaNote(), empty(`${name} n'a pas été jouée avec ces filtres.`)));

  const chart = h("div", {});
  const users = (row) => { const list = row.qui.split("|"); return h("span", { class: "row", style: "gap:4px;flex-wrap:nowrap", title: list.join(", ") }, list.slice(0, 5).map((team) => crest(team, 26)), list.length > 5 ? h("span", { class: "muted small" }, `+${list.length - 5}`) : null); };
  page.replaceChildren(hero, h("div", { class: "wrap" }, tools, chinaNote(),
    !comps.length ? null : section("Compositions les plus jouées", h("span", { class: "muted small" }, "Cinq agents, quel que soit le joueur"), dataTable(comps, [
      { label: "Composition", cell: (row) => h("span", { class: "row", style: "gap:5px;flex-wrap:nowrap" }, row.compo.split("|").map((agent) => agentIcon(agent, 38))) },
      { key: "fois", label: "Jouée", num: true }, { label: "Victoires", num: true, cell: (row) => `${format(row.victoires)} %` }, { label: "Bilan", num: true, cell: (row) => `${row.gagnees}-${row.fois - row.gagnees}` }, { label: "Équipes", cell: users },
    ])),
    !players.length ? null : section("Meilleurs joueurs", more("Tous les joueurs", to("joueurs", null, { carte: name, competition: params.competition })), dataTable(players, [
      { label: "", num: true, cell: (_, index) => h("span", { class: "muted" }, String(index + 1)) }, { label: "Joueur", cell: (row) => playerLink(row.player, row.nom, row.agent, 34) }, { label: "Équipe", cell: (row) => row.equipe ? teamLink(row.equipe) : "" }, { key: "cartes", label: "Cartes", num: true },
      ...Object.entries(METRICS).map(([key, metric]) => ({ label: metric.label, title: metric.title, num: true, cell: (row) => metricText(key, row[key], metric) })),
    ])),
    h("div", { class: "duo" },
      !agents.length ? null : section("Agents les plus joués", h("span", { class: "muted small" }, "Présence dans les compositions"), h("ol", { class: "rank" }, agents.map((row, index) => h("li", {}, h("a", { href: to("joueurs", null, { agent: row.agent, carte: name }), style: `--w:${row.presence}%;--accent:${agentColor(row.agent)}` },
        h("span", { class: "n" }, String(index + 1)), agentIcon(row.agent, 36), h("span", { style: "min-width:0" }, h("strong", {}, row.agent), h("small", {}, `${format(row.victoires)} % de victoires, Rating `, metricText("rating", row.rating))), h("span", { class: "v" }, `${format(row.presence)} %`)))))),
      section("Meilleures équipes", h("span", { class: "muted small" }, "Cartes gagnées"), h("ol", { class: "rank" }, teams.map((row, index) => h("li", {}, h("a", { href: to("equipe", row.team), style: `--w:${row.victoires}%;--accent:${teamColor(row.team)}` },
        h("span", { class: "n" }, String(index + 1)), crest(row.team, 36), h("span", { style: "min-width:0" }, h("strong", {}, row.team), h("small", {}, `${row.gagnees}-${row.cartes - row.gagnees}`)), h("span", { class: "v" }, `${format(row.victoires)} %`))))))),
    !best.length ? null : h("div", { class: "duo" },
      section("Plus gros matchs", h("span", { class: "muted small" }, "Rating sur une seule carte"), h("ol", { class: "rank" }, best.map((row, index) => h("li", {}, h("a", { href: to("match", row.series_key), style: "--w:0%" },
        h("span", { class: "n" }, String(index + 1)), agentIcon(row.agent, 36), h("span", { style: "min-width:0" }, h("strong", {}, row.player_name), h("small", {}, `${row.kills}/${row.deaths}, ACS ${format(row.acs)}, ${shortName(row.tournament_name)}`)), h("span", { class: "v" }, rating(row.rating))))))),
      section("Comment finissent les manches", null, h("div", { class: "card" }, chart))),
    section("Derniers matchs", more("Tous", to("matchs", null, { carte: name, competition: params.competition })), h("div", { class: "matches" }, last.map(matchCard)))));
  if (best.length) draw(chart, endings, { type: "bar", x: "fin", y: "part", unite: "%" });
}
