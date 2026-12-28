// Les matchs : la liste, puis la feuille de match.

import { count, format, h, s } from "../dom.js";
import { t } from "../i18n.js";
import { quote } from "../parameters.js";
import { asked, SERIES } from "../lexicon.js";
import { params, shortName, to, where } from "../state.js";
import { agentIcon, chinaNote, crest, dataTable, day, listPage, longDay, MATCH, matchCard, nothing, playerLink, ratingOf, records, splash, teamColor } from "../ui.js";

const STEP = 60;

export async function matchList(page) {
  let shown = STEP;
  let last = "";
  await listPage(page, {
    title: t("Matchs"), filters: { search: t("Équipe, joueur, tournoi, carte"), main: ["competition"], extra: ["equipe", "carte"] },
    render: async function render() {
      const key = JSON.stringify(params);
      if (key !== last) { shown = STEP; last = key; }
      const search = await asked(SERIES);
      if (!search.sql) return nothing();
      const conditions = [where(), search.sql];
      if (params.equipe) conditions.push(`${quote(params.equipe)} IN (side_1_team, side_2_team)`);
      if (params.carte) conditions.push(`series_key IN (SELECT series_key FROM fct_map WHERE map_name = ${quote(params.carte)})`);
      const rows = await records(`SELECT ${MATCH}, count(*) OVER () AS total FROM fct_series WHERE ${conditions.join(" AND ")} ORDER BY played_at DESC, series_key LIMIT ${shown}`);
      if (!rows.length) return nothing();
      const days = Map.groupBy ? Map.groupBy(rows, (row) => longDay(row.played_at)) : rows.reduce((map, row) => map.set(longDay(row.played_at), [...(map.get(longDay(row.played_at)) ?? []), row]), new Map());
      const holder = h("div", {});
      const total = rows[0].total;
      holder.append(h("p", { class: "muted small" }, count(total, "match", "matchs")),
        ...[...days].flatMap(([date, found]) => [h("h3", { class: "day" }, date), h("div", { class: "matches" }, found.map(matchCard))]));
      if (shown < total) holder.append(h("p", { style: "margin-top:20px" }, h("button", { type: "button", onclick: async () => { shown += STEP; holder.replaceWith(await render()); } }, t("Afficher plus de matchs"))));
      return holder;
    },
  });
}

// Comment la manche s'est finie, en un pictogramme.
const ENDINGS = {
  "Enemy eliminated": [t("Équipe éliminée"), "M4 4l8 8M12 4l-8 8"],
  "Spike detonated": [t("Spike explosé"), "M8 2v3M8 11v3M2 8h3M11 8h3M4 4l2 2M10 10l2 2M12 4l-2 2M6 10l-2 2"],
  "Spike defused": [t("Spike désamorcé"), "M3 8.5l3.5 3.5L13 4.5"],
  "Timer expired": [t("Temps écoulé"), "M8 4.5V8l2.5 2M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2"],
};

function timeline(rounds, teams) {
  const cell = (round, side) => {
    if (round.winning_side !== side) return h("span", { class: "r" });
    const [label, path] = ENDINGS[round.outcome] ?? [t("Manche gagnée"), "M3 8.5l3.5 3.5L13 4.5"];
    const note = [t`Manche ${round.round_number}`, teams[side - 1], label, round.first_kill_player ? t`premier kill : ${round.first_kill_player}` : null, round.clutch_player ? t`clutch : ${round.clutch_player}` : null].filter(Boolean).join(", ");
    return h("span", { class: `r ${round.winning_role ?? ""}`, title: note, role: "img", "aria-label": note }, s("svg", { viewBox: "0 0 16 16" }, s("path", { d: path })));
  };
  return h("div", { class: "stack", style: "gap:8px" }, h("div", { class: "rounds", tabindex: "0", role: "region", "aria-label": t("Déroulé des manches") }, h("ol", {}, rounds.map((round) =>
    h("li", { class: round.round_number === 13 || (round.round_number > 24 && round.round_number % 2) ? "half" : null }, cell(round, 1), cell(round, 2), String(round.round_number))))),
    h("p", { class: "legend" }, h("span", {}, t`En haut ${teams[0]}, en bas ${teams[1]}`), h("span", {}, h("i", { style: "background:var(--loss)" }), t("gagnée en attaque")), h("span", {}, h("i", { style: "background:var(--second)" }), t("gagnée en défense"))));
}

const SHEET = [
  { label: t("Joueur"), cell: (row) => h("span", { class: "row", style: "gap:8px;flex-wrap:nowrap" }, playerLink(row.player, row.nom, null), row.mvp ? h("span", { class: "mvp", title: t("Meilleur Rating, d'après le calcul de ce projet") }, "MVP") : null) },
  { label: "Agents", cell: (row) => h("span", { class: "row", style: "gap:4px;flex-wrap:nowrap" }, String(row.agents).split("|").map((agent) => agentIcon(agent, 28))) },
  { label: "Rating", num: true, title: t("1,00 est le joueur moyen du circuit"), cell: ratingOf },
  { key: "acs", label: "ACS", num: true }, { key: "k", label: "K", num: true }, { key: "d", label: "D", num: true }, { key: "a", label: "A", num: true },
  { label: "+/-", num: true, cell: (row) => h("span", { class: row.k >= row.d ? "win" : "loss" }, `${row.k > row.d ? "+" : ""}${row.k - row.d}`) },
  { key: "kast", label: "KAST", num: true, title: t("En pourcentage") }, { key: "adr", label: "ADR", num: true }, { key: "hs", label: t("Têtes %"), num: true },
  { key: "fk", label: t("PK"), num: true, title: t("Premiers kills") }, { key: "fd", label: t("PM"), num: true, title: t("Premières morts") },
];

export async function matchPage(page, id) {
  const [match] = await records(`SELECT ${MATCH} FROM fct_series WHERE series_key = ${quote(id)}`);
  if (!match) return page.replaceChildren(h("div", { class: "wrap" }, h("h1", {}, t("Match introuvable")), h("a", { href: to("matchs") }, t("Voir tous les matchs"))));
  const [maps, veto, rounds, sheets] = await Promise.all([
    records(`SELECT * FROM fct_map WHERE series_key = ${quote(id)} ORDER BY map_number`),
    records(`SELECT action, map_name, team FROM fct_veto WHERE series_key = ${quote(id)} ORDER BY veto_order`),
    records(`SELECT * FROM fct_round WHERE series_key = ${quote(id)} ORDER BY map_number, round_number`),
    records(`SELECT coalesce(map_key, 'tout') AS carte, side, player, any_value(player_name) AS nom, string_agg(DISTINCT agent, '|') AS agents, sum(rounds_played) AS manches,
      round(sum(rating * rounds_played) / sum(rounds_played) FILTER (WHERE rating IS NOT NULL), 2) AS rating, bool_or(rating_estimated) AS estime, round(sum(acs * rounds_played) / sum(rounds_played) FILTER (WHERE acs IS NOT NULL)) AS acs, sum(kills) AS k, sum(deaths) AS d, sum(assists) AS a, round(sum(kast_pct * rounds_played) / sum(rounds_played) FILTER (WHERE kast_pct IS NOT NULL)) AS kast,
      round(sum(adr * rounds_played) / sum(rounds_played) FILTER (WHERE adr IS NOT NULL)) AS adr, round(sum(headshot_pct * rounds_played) / sum(rounds_played) FILTER (WHERE headshot_pct IS NOT NULL)) AS hs, sum(first_kills) AS fk, sum(first_deaths) AS fd
      FROM fct_player_map WHERE series_key = ${quote(id)} GROUP BY GROUPING SETS ((map_key, side, player), (side, player)) ORDER BY rating DESC NULLS LAST, acs DESC`),
  ]);
  // Le MVP d'une carte ou du match : le meilleur Rating, les remplaçants d'une manche exclus.
  const best = new Map();
  for (const row of sheets) {
    const longest = Math.max(...sheets.filter((other) => other.carte === row.carte).map((other) => other.manches));
    if (!best.has(row.carte) && row.rating !== null && 2 * row.manches >= longest) { best.set(row.carte, row); row.mvp = true; }
  }
  const mvp = best.get("tout");
  const teams = [match.side_1_team, match.side_2_team];
  // Une statistique que la source ne donne pas pour ce match n'a pas de colonne.
  const columns = SHEET.filter((column) => !column.key || sheets.some((row) => row[column.key] !== null));
  const sheet = (key) => h("div", { class: "duo" }, [1, 2].map((side) => h("div", { class: "stack", style: "gap:10px" },
    h("a", { class: "who", href: to("equipe", teams[side - 1]) }, crest(teams[side - 1], 30), h("span", {}, teams[side - 1])),
    dataTable(sheets.filter((row) => row.carte === key && row.side === side), columns))));

  const detail = h("div", { class: "stack" });
  const tabs = h("div", { class: "chips", role: "group", "aria-label": t("Cartes du match") }, [h("button", { type: "button", class: "chip", onclick: () => choose(-1) }, t("Tout le match")),
    ...maps.map((map, index) => h("button", { type: "button", class: "chip", onclick: () => choose(index) }, `${map.map_name} ${map.side_1_rounds}-${map.side_2_rounds}`))]);
  function choose(index) {
    [...tabs.children].forEach((tab, position) => tab.setAttribute("aria-pressed", String(position === index + 1)));
    if (index < 0) return detail.replaceChildren(sheet("tout"));
    const map = maps[index];
    const played = rounds.filter((round) => round.map_key === map.map_key);
    detail.replaceChildren(banner(map), ...played.length ? [timeline(played, teams)] : [], sheet(map.map_key));
  }
  function banner(map) {
    const halves = (side) => h("div", {}, h("strong", {}, teams[side - 1]), map.side_1_atk_rounds === null ? null : h("div", { class: "small muted" }, t`Attaque ${format(map[`side_${side}_atk_rounds`])}, défense ${format(map[`side_${side}_def_rounds`])}`));
    return h("div", { class: "mapbanner" }, splash(map.map_name), halves(1), h("div", { style: "text-align:center" }, h("div", { class: "s" }, `${map.side_1_rounds} : ${map.side_2_rounds}`),
        h("div", { class: "small" }, map.map_name, map.picked_by ? t`, choix de ${map.picked_by}` : map.is_decider ? t(", carte décisive") : "", map.duration_seconds ? `, ${Math.round(map.duration_seconds / 60)} min` : "")), halves(2));
  }
  if (sheets.length) choose(-1);

  const score = (side) => h(match.winning_side === side ? "b" : "span", {}, String(match[`side_${side}_maps`]));
  const team = (name) => h("a", { class: "t", href: to("equipe", name) }, crest(name, 84), h("span", {}, name));
  const ACTIONS = { ban: t("Interdite"), pick: t("Choisie"), decider: t("Décisive") };
  page.replaceChildren(
    h("section", { class: "hero", style: `--tint:${teamColor(match.winning_side === 2 ? teams[1] : teams[0])}` }, splash(maps[0]?.map_name, { loading: "eager" }),
      h("div", { class: "inner one" }, h("h1", { class: "sr" }, t`${teams[0]} contre ${teams[1]}`), h("div", { class: "versus" }, team(teams[0]), h("div", { class: "score" }, score(1), " : ", score(2)), team(teams[1])),
        h("p", { style: "text-align:center" }, h("a", { href: to("tournoi", match.tournament_name) }, shortName(match.tournament_name)), `, ${day(match.played_at)}`),
        mvp ? h("p", { class: "row", style: "justify-content:center;gap:10px" }, h("span", { class: "mvp", title: t("Meilleur Rating, d'après le calcul de ce projet") }, t("MVP du match")), playerLink(mvp.player, mvp.nom, String(mvp.agents).split("|")[0], 34), h("b", { title: "Rating" }, ratingOf(mvp))) : null)),
    h("div", { class: "wrap" },
      veto.length ? h("section", {}, h("h2", { style: "margin-bottom:12px" }, "Veto"), h("ol", { class: "veto" }, veto.map((step) => h("li", { class: step.action }, splash(step.map_name), step.map_name, h("small", {}, `${ACTIONS[step.action] ?? step.action}${step.team ? t` par ${step.team}` : ""}`))))) : null,
      sheets.length ? h("section", { class: "stack" }, h("h2", {}, t("Feuille de match")), chinaNote(match.tournament_name), tabs, detail)
        : h("section", { class: "stack" }, h("h2", {}, t("Cartes")), maps.map(banner), h("p", { class: "muted small" }, t("Pas de feuille de match.")))));
}
