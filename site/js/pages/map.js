// La fiche d'une carte : qui on y joue, avec quoi, et qui y brille.

import { draw } from "../charts.js";
import { query } from "../db.js";
import { format, h } from "../dom.js";
import { t } from "../i18n.js";
import { quote } from "../parameters.js";
import { images, params, shortName, to, where } from "../state.js";
import { METRICS, playersSql, teamMaps } from "../stats.js";
import { agentColor, agentIcon, chinaNote, crest, dataTable, empty, fact, filterBar, MATCH, matchCard, metricText, more, playerLink, ratingOf, records, regionPills, section, splash, teamColor, teamLink } from "../ui.js";

const ENDINGS = `CASE outcome WHEN 'Enemy eliminated' THEN ${quote(t("Équipe éliminée"))} WHEN 'Spike detonated' THEN ${quote(t("Spike explosé"))} WHEN 'Spike defused' THEN ${quote(t("Spike désamorcé"))} ELSE ${quote(t("Temps écoulé"))} END`;

export async function mapPage(page, name) {
  if (!images.maps[name]) return page.replaceChildren(h("div", { class: "wrap" }, h("h1", {}, t("Carte introuvable")), h("a", { href: to("cartes") }, t("Voir toutes les cartes"))));
  const again = () => mapPage(page, name);
  const here = `map_name = ${quote(name)}`;
  const facts = `${where()} AND ${here}`;
  const sheets = `${where({ sheet: true })} AND ${here}`;
  const [[total], [veto], agents, comps, players, teams, best, last, endings, bar] = await Promise.all([
    records(`SELECT count(*) AS cartes, round(100 * sum(side_1_atk_rounds + side_2_atk_rounds) / sum(rounds_played) FILTER (WHERE side_1_atk_rounds IS NOT NULL), 1) AS attaque, round(100 * avg(went_to_overtime::INT), 1) AS prolongation, round(avg(duration_seconds) / 60) AS duree, round(avg(rounds_played), 1) AS manches FROM fct_map WHERE ${facts}`),
    records(`SELECT count(*) FILTER (WHERE action = 'pick') AS choisie, count(*) FILTER (WHERE action = 'ban') AS interdite FROM fct_veto WHERE ${facts}`),
    records(`SELECT agent, round(100 * count(*) / (SELECT count(DISTINCT (map_key, team)) FROM fct_player_map WHERE ${sheets}), 1) AS presence, round(100 * avg(won_map::INT), 1) AS victoires, round(sum(rating * rounds_played) / sum(rounds_played) FILTER (WHERE rating IS NOT NULL), 2) AS rating
      FROM fct_player_map WHERE ${sheets} AND agent IS NOT NULL GROUP BY 1 ORDER BY 2 DESC, 3 DESC LIMIT 10`),
    records(`WITH compos AS (SELECT map_key, team, bool_or(won_map) AS gagnee, string_agg(agent, '|' ORDER BY agent) AS compo FROM fct_player_map WHERE ${sheets} AND agent IS NOT NULL AND team IS NOT NULL GROUP BY 1, 2 HAVING count(*) = 5),
      parts AS (SELECT compo, team, count(*) AS n, sum(gagnee::INT) AS w FROM compos GROUP BY 1, 2)
      SELECT compo, sum(n) AS fois, sum(w) AS gagnees, round(100 * sum(w) / sum(n), 1) AS victoires, count(*) AS equipes, string_agg(team, '|' ORDER BY n DESC, team) AS qui FROM parts GROUP BY 1 ORDER BY fois DESC, victoires DESC LIMIT 8`),
    records(playersSql({ asked: here, limit: 12 })),
    records(`WITH f AS (${teamMaps({ asked: here })})
      SELECT team, count(*) AS cartes, sum(won_map::INT) AS gagnees, round(100 * avg(won_map::INT), 1) AS victoires FROM f GROUP BY 1 HAVING count(*) >= (SELECT 0.25 * max(n) FROM (SELECT count(*) AS n FROM f GROUP BY team)) ORDER BY 4 DESC, 2 DESC LIMIT 8`),
    records(`SELECT player, player_name, team, agent, rating, rating_estimated AS estime, acs, kills, deaths, series_key, tournament_name FROM fct_player_map WHERE ${sheets} ORDER BY rating DESC NULLS LAST LIMIT 6`),
    records(`SELECT ${MATCH} FROM fct_series WHERE ${where()} AND series_key IN (SELECT series_key FROM fct_map WHERE ${here}) ORDER BY played_at DESC LIMIT 6`),
    query(`SELECT ${ENDINGS} AS fin, round(100 * count(*) / sum(count(*)) OVER (), 1) AS part FROM fct_round WHERE ${facts} AND outcome IS NOT NULL GROUP BY 1 ORDER BY 2 DESC`),
    filterBar({ main: ["competition"] }, again),
  ]);
  const hero = h("section", { class: "hero" }, splash(name, { loading: "eager" }), h("div", { class: "inner one" }, h("div", { class: "lead" }, h("a", { class: "more", href: to("cartes") }, t("Cartes")), h("h1", { style: "font-size:clamp(3rem,8vw,5.5rem)" }, name),
    total.cartes ? h("div", { class: "facts wide" }, fact(format(total.cartes), t("fois jouée")), fact(t`${format(total.attaque)} %`, t("manches gagnées en attaque")), veto.choisie + veto.interdite ? fact(`${veto.choisie} / ${veto.interdite}`, t("choisie / interdite")) : null, fact(t`${format(total.prolongation)} %`, t("prolongations")), total.duree ? fact(`${format(total.duree)} min`, t("en moyenne")) : null) : null)));
  const tools = h("div", { class: "toolbar row between" }, regionPills(again), bar);
  if (!total.cartes) return page.replaceChildren(hero, h("div", { class: "wrap" }, tools, chinaNote(), empty(t`${name} n'a pas été jouée avec ces filtres.`)));

  const chart = h("div", {});
  const users = (row) => { const list = row.qui.split("|"); return h("span", { class: "row", style: "gap:4px;flex-wrap:nowrap", title: list.join(", ") }, list.slice(0, 5).map((team) => crest(team, 26)), list.length > 5 ? h("span", { class: "muted small" }, `+${list.length - 5}`) : null); };
  page.replaceChildren(hero, h("div", { class: "wrap" }, tools, chinaNote(),
    !comps.length ? null : section(t("Compositions les plus jouées"), h("span", { class: "muted small" }, t("Cinq agents, quel que soit le joueur")), dataTable(comps, [
      { label: "Composition", cell: (row) => h("span", { class: "row", style: "gap:5px;flex-wrap:nowrap" }, row.compo.split("|").map((agent) => agentIcon(agent, 38))) },
      { key: "fois", label: t("Jouée"), num: true }, { label: t("Victoires"), num: true, cell: (row) => t`${format(row.victoires)} %` }, { label: t("Bilan"), num: true, cell: (row) => `${row.gagnees}-${row.fois - row.gagnees}` }, { label: t("Équipes"), cell: users },
    ])),
    !players.length ? null : section(t("Meilleurs joueurs"), more(t("Tous les joueurs"), to("joueurs", null, { carte: name, competition: params.competition })), dataTable(players, [
      { label: "", num: true, cell: (_, index) => h("span", { class: "muted" }, String(index + 1)) }, { label: t("Joueur"), cell: (row) => playerLink(row.player, row.nom, row.agent, 34, row.role) }, { label: t("Équipe"), cell: (row) => row.equipe ? teamLink(row.equipe) : "" }, { key: "cartes", label: t("Cartes"), num: true },
      ...Object.entries(METRICS).map(([key, metric]) => ({ label: metric.label, title: metric.title, num: true, cell: (row) => metricText(key, row[key], metric) })),
    ])),
    h("div", { class: "duo" },
      !agents.length ? null : section(t("Agents les plus joués"), h("span", { class: "muted small" }, t("Présence dans les compositions")), h("ol", { class: "rank" }, agents.map((row, index) => h("li", {}, h("a", { href: to("joueurs", null, { agent: row.agent, carte: name }), style: `--w:${row.presence}%;--accent:${agentColor(row.agent)}` },
        h("span", { class: "n" }, String(index + 1)), agentIcon(row.agent, 36), h("span", { style: "min-width:0" }, h("strong", {}, row.agent), h("small", {}, t`${format(row.victoires)} % de victoires, Rating `, metricText("rating", row.rating))), h("span", { class: "v" }, t`${format(row.presence)} %`)))))),
      section(t("Meilleures équipes"), h("span", { class: "muted small" }, t("Cartes gagnées")), h("ol", { class: "rank" }, teams.map((row, index) => h("li", {}, h("a", { href: to("equipe", row.team), style: `--w:${row.victoires}%;--accent:${teamColor(row.team)}` },
        h("span", { class: "n" }, String(index + 1)), crest(row.team, 36), h("span", { style: "min-width:0" }, h("strong", {}, row.team), h("small", {}, `${row.gagnees}-${row.cartes - row.gagnees}`)), h("span", { class: "v" }, t`${format(row.victoires)} %`))))))),
    !best.length ? null : h("div", { class: "duo" },
      section(t("Plus gros matchs"), h("span", { class: "muted small" }, t("Rating sur une seule carte")), h("ol", { class: "rank" }, best.map((row, index) => h("li", {}, h("a", { href: to("match", row.series_key), style: "--w:0%" },
        h("span", { class: "n" }, String(index + 1)), agentIcon(row.agent, 36), h("span", { style: "min-width:0" }, h("strong", {}, row.player_name), h("small", {}, `${row.kills}/${row.deaths}, ACS ${format(row.acs)}, ${shortName(row.tournament_name)}`)), h("span", { class: "v" }, ratingOf(row))))))),
      section(t("Comment finissent les manches"), null, h("div", { class: "card" }, chart))),
    section(t("Derniers matchs"), more(t("Tous"), to("matchs", null, { carte: name, competition: params.competition })), h("div", { class: "matches" }, last.map(matchCard)))));
  if (best.length) draw(chart, endings, { type: "bar", x: "fin", y: "part", unite: "%" });
}
