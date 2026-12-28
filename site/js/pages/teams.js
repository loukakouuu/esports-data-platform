// Les équipes : la liste, puis la fiche.

import { format, h } from "../dom.js";
import { quote } from "../parameters.js";
import { params, to, where } from "../state.js";
import { playersSql } from "../stats.js";
import { agentIcon, crest, empty, fact, filterBar, listPage, MATCH, matchCard, matches, meter, more, records, section, splash, teamColor } from "../ui.js";

const form = (text) => h("span", { class: "form", role: "img", "aria-label": `Derniers matchs, du plus récent : ${text}` }, [...(text ?? "")].map((letter) => h("i", { class: letter === "V" ? "w" : null }, letter)));

const SERIES = (extra = "TRUE") => `SELECT unnest([side_1_team, side_2_team]) AS team, unnest([1, 2]) AS camp, winning_side, played_at, series_key FROM fct_series WHERE ${where()} AND ${extra}`;

export async function teamList(page) {
  await listPage(page, {
    title: "Équipes", intro: "Classées par cartes gagnées. Celles qui ont peu joué viennent après les autres.", filters: ["recherche", "annee", "circuit", "competition", "carte"], placeholder: "Nom d'équipe",
    render: async () => {
      const rows = await records(`WITH f AS (SELECT DISTINCT map_key, team, won_map FROM fct_player_map WHERE ${where({ use: ["carte"] })} AND team IS NOT NULL),
        s AS (SELECT team, string_agg(CASE WHEN camp = winning_side THEN 'V' ELSE 'D' END, '' ORDER BY played_at DESC) AS forme FROM (${SERIES()}) GROUP BY 1)
        SELECT f.team, count(*) AS cartes, sum(won_map::INT) AS gagnees, round(100 * avg(won_map::INT), 1) AS victoires, any_value(forme)[:5] AS forme
        FROM f LEFT JOIN s USING (team) WHERE ${matches("f.team")} GROUP BY 1 ORDER BY cartes >= 0.25 * max(count(*)) OVER () DESC, victoires DESC, cartes DESC`);
      if (!rows.length) return empty();
      return h("div", { class: "tiles", style: "--min:290px" }, rows.map((row) => h("a", { class: "tile", href: to("equipe", row.team), style: `background:linear-gradient(140deg, color-mix(in srgb, ${teamColor(row.team)} 38%, var(--surface)), var(--surface) 65%)` },
        h("div", { class: "row between", style: "flex-wrap:nowrap" }, crest(row.team, 56), form(row.forme)), h("h3", {}, row.team),
        h("div", { class: "facts" }, fact(`${format(row.victoires)} %`, "cartes gagnées"), fact(`${row.gagnees}-${row.cartes - row.gagnees}`, params.carte ? `sur ${params.carte}` : "bilan")), meter(row.victoires, teamColor(row.team)))));
    },
  });
}

export async function teamPage(page, team) {
  const [known] = await records(`SELECT count(*) AS n FROM fct_player_map WHERE team = ${quote(team)}`);
  if (!known.n) return page.replaceChildren(h("div", { class: "wrap" }, h("h1", {}, "Équipe introuvable"), h("a", { href: to("equipes") }, "Voir toutes les équipes")));
  const bar = await filterBar(["annee", "circuit", "competition"], () => teamPage(page, team));
  const saved = { equipe: params.equipe, manches: params.manches };
  Object.assign(params, { equipe: team, manches: "0" });
  const roster = playersSql({ use: ["equipe"], order: "manches", limit: 8 });
  Object.assign(params, saved);
  const mine = `${quote(team)} IN (side_1_team, side_2_team)`;
  const [[record], players, maps, veto, last] = await Promise.all([
    records(`SELECT count(*) AS matchs, count(*) FILTER (WHERE camp = winning_side) AS gagnes, string_agg(CASE WHEN camp = winning_side THEN 'V' ELSE 'D' END, '' ORDER BY played_at DESC)[:10] AS forme FROM (${SERIES(mine)}) WHERE team = ${quote(team)}`),
    records(roster),
    records(`SELECT map_name, count(*) AS cartes, sum((winner_team = ${quote(team)})::INT) AS gagnees, round(100 * avg((winner_team = ${quote(team)})::INT), 1) AS victoires,
      round(100 * sum(CASE WHEN side_1_team = ${quote(team)} THEN side_1_atk_rounds ELSE side_2_atk_rounds END) / sum(CASE WHEN side_1_team = ${quote(team)} THEN side_1_atk_rounds + side_2_def_rounds ELSE side_2_atk_rounds + side_1_def_rounds END), 1) AS attaque
      FROM fct_map WHERE ${where()} AND ${mine} AND map_name IS NOT NULL GROUP BY 1 ORDER BY cartes DESC, victoires DESC`),
    records(`SELECT map_name, count(*) FILTER (WHERE action = 'pick') AS choisie, count(*) FILTER (WHERE action = 'ban') AS interdite FROM fct_veto WHERE ${where()} AND team = ${quote(team)} GROUP BY 1`),
    records(`SELECT ${MATCH} FROM fct_series WHERE ${where()} AND ${mine} ORDER BY played_at DESC LIMIT 9`),
  ]);
  const vetoOf = new Map(veto.map((row) => [row.map_name, row]));
  const won = maps.reduce((sum, row) => sum + row.gagnees, 0);
  const played = maps.reduce((sum, row) => sum + row.cartes, 0);
  page.replaceChildren(
    h("section", { class: "hero", style: `--tint:${teamColor(team)}` }, splash(maps[0]?.map_name ?? "Ascent", { loading: "eager" }), h("div", { class: "inner one" }, h("div", { class: "lead" }, crest(team, 96), h("h1", {}, team),
      record.matchs ? h("div", { class: "row", style: "gap:24px" }, h("div", { class: "facts" }, fact(`${record.gagnes}-${record.matchs - record.gagnes}`, "matchs"), fact(`${won}-${played - won}`, "cartes")), form(record.forme)) : null, bar))),
    record.matchs ? h("div", { class: "wrap" },
      section("Joueurs", h("span", { class: "muted small" }, "Tous ceux alignés sur la période"), h("ol", { class: "tiles", style: "--min:280px" }, players.map((row) => h("li", {}, h("a", { class: "tile", href: to("joueur", row.player) }, h("div", { class: "row", style: "flex-wrap:nowrap" }, agentIcon(row.agent, 52), h("h3", {}, row.nom)),
        h("div", { class: "facts" }, fact(format(row.acs), "ACS"), fact(format(row.kd), "K/D"), fact(format(row.manches), "manches"))))))),
      section("Cartes", h("span", { class: "muted small" }, "Victoires, manches d'attaque gagnées, veto"), h("div", { class: "tiles", style: "--min:240px" }, maps.map((row) => h("a", { class: "tile map", href: to("matchs", null, { equipe: team, carte: row.map_name }) }, splash(row.map_name), h("h3", {}, row.map_name),
        h("div", { class: "facts" }, fact(`${format(row.victoires)} %`, `${row.gagnees}-${row.cartes - row.gagnees}`), fact(`${format(row.attaque)} %`, "attaque"), fact(`${vetoOf.get(row.map_name)?.choisie ?? 0} / ${vetoOf.get(row.map_name)?.interdite ?? 0}`, "choisie / interdite")), meter(row.victoires, teamColor(team)))))),
      section("Derniers matchs", more("Tous ses matchs", to("matchs", null, { equipe: team })), h("div", { class: "matches" }, last.map(matchCard)))) : h("div", { class: "wrap" }, empty("Aucun match sur cette période : essaie une autre année ou un autre circuit.")));
}
