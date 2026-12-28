// Les équipes : la liste, puis la fiche.

import { format, h } from "../dom.js";
import { lang, t } from "../i18n.js";
import { quote } from "../parameters.js";
import { asked, SHEETS } from "../lexicon.js";
import { params, REGIONS, teams, to, where } from "../state.js";
import { METRICS, playersSql, teamMaps } from "../stats.js";
import { crest, dataTable, empty, fact, filterBar, listPage, MATCH, matchCard, meter, metricText, nothing, playerLink, more, records, section, splash, teamColor } from "../ui.js";
import { chineseSeason } from "./players.js";

const letters = (text) => lang === "en" ? (text ?? "").replaceAll("V", "W").replaceAll("D", "L") : text ?? "";
const form = (text) => h("span", { class: "form", role: "img", "aria-label": t`Derniers matchs, du plus récent : ${letters(text)}` }, [...(text ?? "")].map((letter) => h("i", { class: letter === "V" ? "w" : null }, letters(letter))));

const SERIES = (extra = "TRUE", scope = {}) => `SELECT unnest([side_1_team, side_2_team]) AS team, unnest([1, 2]) AS camp, winning_side, played_at, series_key FROM fct_series WHERE ${where(scope)} AND ${extra}`;

export async function teamList(page) {
  await listPage(page, {
    title: t("Équipes"), intro: t("Classées par cartes gagnées. Celles qui ont peu joué viennent après les autres."), filters: { search: t("Équipe, abréviation, joueur"), main: ["competition", "carte"] },
    render: async () => {
      const { sql } = await asked({ equipe: SHEETS.equipe, region: SHEETS.region, joueur: (values) => `team IN (SELECT team FROM fct_player_map WHERE ${SHEETS.joueur(values)})` });
      if (!sql) return nothing();
      const rows = await records(`WITH f AS (${teamMaps({ use: ["carte"], asked: sql })}),
        s AS (SELECT team, string_agg(CASE WHEN camp = winning_side THEN 'V' ELSE 'D' END, '' ORDER BY played_at DESC) AS forme FROM (${SERIES()}) GROUP BY 1)
        SELECT f.team, count(*) AS cartes, sum(won_map::INT) AS gagnees, round(100 * avg(won_map::INT), 1) AS victoires, any_value(forme)[:5] AS forme
        FROM f LEFT JOIN s USING (team) GROUP BY 1 ORDER BY cartes >= 0.25 * max(count(*)) OVER () DESC, victoires DESC, cartes DESC`);
      if (!rows.length) return nothing();
      return h("div", { class: "tiles", style: "--min:290px" }, rows.map((row) => h("a", { class: "tile", href: to("equipe", row.team), style: `background:linear-gradient(140deg, color-mix(in srgb, ${teamColor(row.team)} 38%, var(--surface)), var(--surface) 65%)` },
        h("div", { class: "row between", style: "flex-wrap:nowrap" }, crest(row.team, 56), form(row.forme)), h("h3", {}, row.team),
        h("div", { class: "facts" }, fact(t`${format(row.victoires)} %`, t("cartes gagnées")), fact(`${row.gagnees}-${row.cartes - row.gagnees}`, params.carte ? t`sur ${params.carte}` : t("bilan"))), meter(row.victoires, teamColor(row.team)))));
    },
  });
}

export async function teamPage(page, team) {
  const [known] = await records(`SELECT count(*) AS n FROM fct_series WHERE ${quote(team)} IN (side_1_team, side_2_team)`);
  if (!known.n) return page.replaceChildren(h("div", { class: "wrap" }, h("h1", {}, t("Équipe introuvable")), h("a", { href: to("equipes") }, t("Voir toutes les équipes"))));
  const mine = `${quote(team)} IN (side_1_team, side_2_team)`;
  const bar = await filterBar({ main: ["competition"], among: `SELECT series_key FROM fct_series WHERE ${mine}` }, () => teamPage(page, team));
  const scope = { fiche: true };
  const roster = playersSql({ asked: `team = ${quote(team)}`, least: 0, order: "manches", limit: 12, scope });
  const chinese = teams.get(team)?.region === "china";
  const [[record], players, maps, veto, last, league] = await Promise.all([
    records(`SELECT count(*) AS matchs, count(*) FILTER (WHERE camp = winning_side) AS gagnes, string_agg(CASE WHEN camp = winning_side THEN 'V' ELSE 'D' END, '' ORDER BY played_at DESC)[:10] AS forme FROM (${SERIES(mine, scope)}) WHERE team = ${quote(team)}`),
    records(roster),
    records(`SELECT map_name, count(*) AS cartes, sum((winner_team = ${quote(team)})::INT) AS gagnees, round(100 * avg((winner_team = ${quote(team)})::INT), 1) AS victoires,
      round(100 * sum(CASE WHEN side_1_team = ${quote(team)} THEN side_1_atk_rounds ELSE side_2_atk_rounds END) / sum(CASE WHEN side_1_team = ${quote(team)} THEN side_1_atk_rounds + side_2_def_rounds ELSE side_2_atk_rounds + side_1_def_rounds END), 1) AS attaque
      FROM fct_map WHERE ${where(scope)} AND ${mine} AND map_name IS NOT NULL GROUP BY 1 ORDER BY cartes DESC, victoires DESC`),
    records(`SELECT map_name, count(*) FILTER (WHERE action = 'pick') AS choisie, count(*) FILTER (WHERE action = 'ban') AS interdite FROM fct_veto WHERE ${where(scope)} AND team = ${quote(team)} GROUP BY 1`),
    records(`SELECT ${MATCH} FROM fct_series WHERE ${where(scope)} AND ${mine} ORDER BY played_at DESC LIMIT 9`),
    chinese ? chineseSeason(team) : null,
  ]);
  const vetoOf = new Map(veto.map((row) => [row.map_name, row]));
  const won = maps.reduce((sum, row) => sum + row.gagnees, 0);
  const played = maps.reduce((sum, row) => sum + row.cartes, 0);
  page.replaceChildren(
    h("section", { class: "hero", style: `--tint:${teamColor(team)}` }, splash(maps[0]?.map_name ?? "Ascent", { loading: "eager" }), h("div", { class: "inner one" }, h("div", { class: "lead" }, h("div", { class: "row", style: "gap:22px;flex-wrap:nowrap" }, crest(team, 104), h("div", { style: "min-width:0" }, h("p", { class: "muted" }, [REGIONS[teams.get(team)?.region], teams.get(team)?.short_name].filter(Boolean).join(" · ")), h("h1", {}, team))),
      record.matchs ? h("div", { class: "row", style: "gap:24px" }, h("div", { class: "facts" }, fact(`${record.gagnes}-${record.matchs - record.gagnes}`, "matchs"), fact(`${won}-${played - won}`, "cartes")), form(record.forme)) : null))),
    record.matchs ? h("div", { class: "wrap" }, bar,
      league,
      !players.length ? null : section(chinese ? t("Joueurs, tournois internationaux") : t("Joueurs"), h("span", { class: "muted small" }, t("Tous ceux alignés, du plus présent au moins présent")), dataTable(players, [
        { label: t("Joueur"), cell: (row) => playerLink(row.player, row.nom, row.agent, 40, row.role) }, { key: "cartes", label: t("Cartes"), num: true }, { key: "manches", label: t("Manches"), num: true },
        ...Object.entries(METRICS).map(([name, metric]) => ({ label: metric.label, title: metric.title, num: true, cell: (row) => metricText(name, row[name], metric) })),
      ])),
      section(t("Cartes"), h("span", { class: "muted small" }, t("Victoires, manches d'attaque gagnées, veto")), h("div", { class: "tiles", style: "--min:240px" }, maps.map((row) => h("a", { class: "tile map", href: to("carte", row.map_name) }, splash(row.map_name), h("h3", {}, row.map_name),
        h("div", { class: "facts" }, fact(t`${format(row.victoires)} %`, `${row.gagnees}-${row.cartes - row.gagnees}`), fact(t`${format(row.attaque)} %`, "attaque"), vetoOf.has(row.map_name) ? fact(`${vetoOf.get(row.map_name).choisie} / ${vetoOf.get(row.map_name).interdite}`, t("choisie / interdite")) : null), meter(row.victoires, teamColor(team)))))),
      section(t("Derniers matchs"), more(t("Tous ses matchs"), to("matchs", null, { equipe: team, region: teams.get(team) && !/GC$|Gozen|Blaze|Gold|Nebula|Female|Brazil/.test(team) ? undefined : "gc" })), h("div", { class: "matches" }, last.map(matchCard)))) : h("div", { class: "wrap" }, bar, empty(t("Cette équipe n'a pas joué ce tournoi."))));
}
