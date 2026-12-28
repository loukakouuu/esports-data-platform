// Le choix du jeu, puis l'accueil d'un jeu.

import { format, h } from "../dom.js";
import { GAMES } from "../games.js";
import { t } from "../i18n.js";
import { openSearch } from "../search.js";
import { images, season, shortName, to, where } from "../state.js";
import { phases, podium } from "../tournament.js";
import { METRICS, playersSql, teamMaps } from "../stats.js";
import { agentColor, agentIcon, crest, day, empty, fact, MATCH, matchCard, meter, metricText, more, picture, ratingOf, records, regionPills, section, splash, teamColor } from "../ui.js";

// Affiché sans attendre la base : seules les images et le compte des tournois servent.
export function picker(page, counts) {
  const [open, ...others] = Object.entries(GAMES);
  const soon = ([id, game]) => h("div", { class: "game soon", style: `--accent:${game.accent}` },
    h("span", { class: "pill" }, t("Bientôt")), h("strong", {}, game.nom),
    counts?.[id] ? h("p", {}, t`${format(counts[id])} tournois déjà collectés. Les matchs et les joueurs viendront ensuite.`) : null);
  page.replaceChildren(h("div", { class: "picker" },
    h("div", {}, h("h1", {}, t("Choisis ton jeu"))),
    h("div", { class: "games" },
      h("a", { class: "game open", href: `#/${open[0]}`, style: `--accent:${open[1].accent}` },
        picture("maps/ascent.webp", { class: "bg", loading: "eager" }),
        h("span", { class: "cast" }, picture("portraits/omen.webp", { loading: "eager" }), picture("portraits/jett.webp", { loading: "eager" })),
        h("strong", {}, open[1].nom), h("p", {}, open[1].resume), h("span", { class: "button primary" }, t("Entrer"))),
      others.map(soon))));
}

// Les quatre derniers grands rendez-vous, avec le vainqueur que dit leur tableau.
async function titles() {
  const rows = await records(`SELECT ${MATCH}, page_title FROM fct_series WHERE tournament_name IN (
    SELECT tournament_name FROM fct_series WHERE ${where()} GROUP BY 1 ORDER BY regexp_matches(tournament_name, 'Champions|Masters|World Cup 2[0-9]+$|Championship') DESC, max(played_at) DESC LIMIT 4) ORDER BY played_at`);
  const events = new Map();
  for (const row of rows) events.set(row.tournament_name, [...(events.get(row.tournament_name) ?? []), row]);
  return [...events].map(([tournament_name, matches]) => ({ tournament_name, vainqueur: podium(phases(matches))[0], fin: matches.at(-1).played_at })).sort((a, b) => b.fin - a.fin);
}

function leaders(rows, metric) {
  if (!rows.length) return empty(t("Aucun joueur sur cette période."));
  const [first, ...rest] = rows;
  const shown = (row) => metric === "rating" ? ratingOf(row) : metricText(metric, row[metric], METRICS[metric]);
  const top = Math.max(...rows.map((row) => row[metric]));
  const portrait = images.agents[first.agent]?.portrait;
  return h("div", { class: "leaders" },
    h("a", { class: "first", href: to("joueur", first.player), style: `--c:${agentColor(first.agent)}` }, portrait ? picture(portrait) : null,
      h("b", {}, shown(first)), h("span", {}, METRICS[metric].title), h("strong", { style: "margin-top:14px" }, first.nom),
      h("span", { class: "row", style: "margin-top:8px" }, crest(first.equipe, 26), [first.equipe, first.role && t(first.role)].filter(Boolean).join(" · "))),
    h("ol", { class: "rank" }, rest.map((row, index) => h("li", {}, h("a", { href: to("joueur", row.player), style: `--w:${(100 * row[metric]) / top}%` },
      h("span", { class: "n" }, String(index + 2)), agentIcon(row.agent, 36), h("span", { style: "min-width:0" }, h("strong", {}, row.nom), h("small", {}, [row.equipe, row.role && t(row.role)].filter(Boolean).join(" · "))), h("span", { class: "v" }, shown(row)))))));
}

export async function home(page) {
  const [volume, last, champions, maps, teams, agents] = await Promise.all([
    records(`SELECT count(*) AS cartes, sum(rounds_played) AS manches, count(DISTINCT series_key) AS matchs FROM fct_map WHERE ${where()}`),
    records(`SELECT ${MATCH} FROM fct_series WHERE ${where()} ORDER BY played_at DESC LIMIT 3`),
    titles(),
    records(`SELECT map_name, count(*) AS cartes, round(100 * sum(side_1_atk_rounds + side_2_atk_rounds) / sum(rounds_played) FILTER (WHERE side_1_atk_rounds IS NOT NULL), 1) AS attaque FROM fct_map WHERE ${where()} AND map_name IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 6`),
    records(`WITH f AS (${teamMaps()})
      SELECT team, count(*) AS cartes, round(100 * avg(won_map::INT), 1) AS victoires FROM f GROUP BY 1 HAVING count(*) >= (SELECT 0.25 * max(n) FROM (SELECT count(*) AS n FROM f GROUP BY team)) ORDER BY 3 DESC, 2 DESC LIMIT 8`),
    records(`SELECT agent, round(100 * count(*) / (SELECT count(DISTINCT (map_key, team)) FROM fct_player_map WHERE ${where({ sheet: true })}), 1) AS presence FROM fct_player_map WHERE ${where({ sheet: true })} AND agent IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 6`),
  ]);

  let metric = "rating";
  const board = h("div", {});
  const tabs = h("div", { class: "chips" }, ["rating", "acs", "kd", "fk", "fd", "clutchs", "hs"].map((name) => h("button", { type: "button", class: "chip", "data-metric": name, onclick: () => { metric = name; paint(); } }, METRICS[name].long ?? METRICS[name].label)));
  const paint = async () => {
    for (const tab of tabs.children) tab.setAttribute("aria-pressed", String(tab.dataset.metric === metric));
    board.replaceChildren(leaders(await records(playersSql({ order: metric, limit: 7 })), metric));
  };
  await paint();

  const [total] = volume;
  page.replaceChildren(
    h("section", { class: "hero" }, splash(maps[0]?.map_name ?? "Ascent", { loading: "eager" }),
      h("div", { class: "inner" },
        h("div", { class: "lead" }, h("h1", {}, t`Saison ${season}`),
          h("div", { class: "facts" }, fact(format(total.matchs), "matchs"), fact(format(total.cartes), "cartes"), fact(format(total.manches ?? 0), "manches")),
          h("button", { type: "button", class: "bigsearch", onclick: () => openSearch() }, t("Joueur, équipe, « neon haven »"), h("kbd", {}, "Ctrl K")), regionPills(() => home(page))),
        champions.length ? h("ol", { class: "rank", "aria-label": t("Palmarès") }, champions.map((row) => h("li", {}, h("a", { href: to("tournoi", row.tournament_name), style: `--w:100%;--accent:${teamColor(row.vainqueur)};grid-template-columns:40px minmax(0,1fr) auto` }, crest(row.vainqueur, 40),
          h("span", { style: "min-width:0" }, h("strong", {}, row.vainqueur ?? t("Sans vainqueur")), h("small", {}, shortName(row.tournament_name))), h("small", {}, day(row.fin)))))) : null)),
    h("div", { class: "wrap", style: "padding-top:12px" },
      section(t("Derniers matchs"), more(t("Tous les matchs"), to("matchs")), last.length ? h("div", { class: "matches" }, last.map(matchCard)) : empty(t("Aucun match sur cette période."))),
      section(t("Top joueurs"), more(t("Tous les joueurs"), to("joueurs")), h("div", { class: "stack" }, tabs, board)),
      h("div", { class: "duo" },
        section(t("Meilleures équipes"), more(t("Toutes"), to("equipes")), h("ol", { class: "rank" }, teams.map((row, index) => h("li", {}, h("a", { href: to("equipe", row.team), style: `--w:${row.victoires}%;--accent:${teamColor(row.team)}` },
          h("span", { class: "n" }, String(index + 1)), crest(row.team, 36), h("span", { style: "min-width:0" }, h("strong", {}, row.team), h("small", {}, t`${row.cartes} cartes`)), h("span", { class: "v" }, t`${format(row.victoires)} %`)))))),
        section(t("Agents les plus joués"), more(t("Tous"), to("agents")), h("ol", { class: "rank" }, agents.map((row, index) => h("li", {}, h("a", { href: to("joueurs", null, { agent: row.agent }), style: `--w:${row.presence}%;--accent:${agentColor(row.agent)}` },
          h("span", { class: "n" }, String(index + 1)), agentIcon(row.agent, 36), h("span", { style: "min-width:0" }, h("strong", {}, row.agent), h("small", {}, t(images.agents[row.agent]?.role ?? ""))), h("span", { class: "v" }, t`${format(row.presence)} %`))))))),
      maps.length ? section(t("Cartes"), more(t("Toutes"), to("cartes")), h("div", { class: "tiles", style: "--min:200px" }, maps.map((row) => h("a", { class: "tile map", href: to("carte", row.map_name) }, splash(row.map_name), h("h3", {}, row.map_name),
        h("span", { class: "small" }, t`Attaque ${format(row.attaque)} % des manches`), meter(row.attaque, "var(--accent)"))))) : null));
}
