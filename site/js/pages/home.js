// Le choix du jeu, puis l'accueil d'un jeu.

import { format, h } from "../dom.js";
import { GAMES } from "../games.js";
import { openSearch } from "../search.js";
import { images, seasonName, shortName, to, where } from "../state.js";
import { METRICS, playersSql } from "../stats.js";
import { agentColor, agentIcon, crest, day, empty, fact, filterBar, MATCH, matchCard, meter, more, picture, records, section, splash, teamColor } from "../ui.js";

// Affiché sans attendre la base : seules les images et le compte des tournois servent.
export function picker(page, counts) {
  const [open, ...others] = Object.entries(GAMES);
  const soon = ([id, game]) => h("div", { class: "game soon", style: `--accent:${game.accent}` },
    h("span", { class: "pill" }, "Bientôt"), h("strong", {}, game.nom),
    counts?.[id] ? h("p", {}, `${format(counts[id])} tournois déjà collectés. Les matchs et les joueurs viendront ensuite.`) : null);
  page.replaceChildren(h("div", { class: "picker" },
    h("div", {}, h("h1", {}, "Choisis ton jeu")),
    h("div", { class: "games" },
      h("a", { class: "game open", href: `#/${open[0]}`, style: `--accent:${open[1].accent}` },
        picture("maps/ascent.webp", { class: "bg", loading: "eager" }),
        h("span", { class: "cast" }, picture("portraits/omen.webp", { loading: "eager" }), picture("portraits/jett.webp", { loading: "eager" })),
        h("strong", {}, open[1].nom), h("p", {}, open[1].resume), h("span", { class: "button primary" }, "Entrer")),
      others.map(soon))));
}

async function titles() {
  return records(`SELECT tournament_name, arg_max(winner_team, played_at) AS vainqueur, max(played_at) AS fin, arg_max(series_key, played_at) AS finale
    FROM fct_series WHERE ${where()} GROUP BY 1
    ORDER BY regexp_matches(tournament_name, 'Champions|Masters|World Cup 2[0-9]+$|Championship') DESC, fin DESC LIMIT 4`);
}

function leaders(rows, metric) {
  if (!rows.length) return empty("Aucun joueur sur cette période.");
  const [first, ...rest] = rows;
  const shown = (row) => format(row[metric]) + (METRICS[metric].unit ?? "");
  const top = Math.max(...rows.map((row) => row[metric]));
  const portrait = images.agents[first.agent]?.portrait;
  return h("div", { class: "leaders" },
    h("a", { class: "first", href: to("joueur", first.player), style: `--c:${agentColor(first.agent)}` }, portrait ? picture(portrait) : null,
      h("b", {}, shown(first)), h("span", {}, METRICS[metric].title), h("strong", { style: "margin-top:14px" }, first.nom),
      h("span", { class: "row", style: "margin-top:8px" }, crest(first.equipe, 26), first.equipe)),
    h("ol", { class: "rank" }, rest.map((row, index) => h("li", {}, h("a", { href: to("joueur", row.player), style: `--w:${(100 * row[metric]) / top}%` },
      h("span", { class: "n" }, String(index + 2)), agentIcon(row.agent, 36), h("span", { style: "min-width:0" }, h("strong", {}, row.nom), h("small", {}, row.equipe)), h("span", { class: "v" }, shown(row)))))));
}

export async function home(page) {
  const [volume, last, champions, maps, teams, agents] = await Promise.all([
    records(`SELECT count(*) AS cartes, sum(rounds_played) AS manches, count(DISTINCT series_key) AS matchs FROM fct_map WHERE ${where()}`),
    records(`SELECT ${MATCH} FROM fct_series WHERE ${where()} ORDER BY played_at DESC LIMIT 9`),
    titles(),
    records(`SELECT map_name, count(*) AS cartes, round(100 * sum(side_1_atk_rounds + side_2_atk_rounds) / sum(rounds_played), 1) AS attaque FROM fct_map WHERE ${where()} AND map_name IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 6`),
    records(`WITH f AS (SELECT DISTINCT map_key, team, won_map FROM fct_player_map WHERE ${where()} AND team IS NOT NULL)
      SELECT team, count(*) AS cartes, round(100 * avg(won_map::INT), 1) AS victoires FROM f GROUP BY 1 HAVING count(*) >= (SELECT 0.25 * max(n) FROM (SELECT count(*) AS n FROM f GROUP BY team)) ORDER BY 3 DESC, 2 DESC LIMIT 8`),
    records(`SELECT agent, round(100 * count(*) / (2 * (SELECT count(DISTINCT map_key) FROM fct_player_map WHERE ${where()})), 1) AS presence FROM fct_player_map WHERE ${where()} AND agent IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 6`),
  ]);
  const bar = await filterBar(["annee", "circuit"], () => home(page));

  let metric = "acs";
  const board = h("div", {});
  const tabs = h("div", { class: "chips" }, ["acs", "kd", "fk", "fd", "clutchs", "hs"].map((name) => h("button", { type: "button", class: "chip", "data-metric": name, onclick: () => { metric = name; paint(); } }, METRICS[name].long ?? METRICS[name].label)));
  const paint = async () => {
    for (const tab of tabs.children) tab.setAttribute("aria-pressed", String(tab.dataset.metric === metric));
    board.replaceChildren(leaders(await records(playersSql({ order: metric, limit: 7 })), metric));
  };
  await paint();

  const [total] = volume;
  page.replaceChildren(
    h("section", { class: "hero" }, splash(maps[0]?.map_name ?? "Ascent", { loading: "eager" }),
      h("div", { class: "inner" },
        h("div", { class: "lead" }, h("h1", {}, seasonName()),
          h("div", { class: "facts" }, fact(format(total.matchs), "matchs"), fact(format(total.cartes), "cartes"), fact(format(total.manches ?? 0), "manches")),
          h("button", { type: "button", class: "bigsearch", onclick: () => openSearch() }, "Un joueur, une équipe, « neon haven »", h("kbd", {}, "Ctrl K")), bar),
        champions.length ? h("ol", { class: "rank", "aria-label": "Palmarès" }, champions.map((row) => h("li", {}, h("a", { href: to("match", row.finale), style: `--w:100%;--accent:${teamColor(row.vainqueur)};grid-template-columns:40px minmax(0,1fr) auto` }, crest(row.vainqueur, 40),
          h("span", { style: "min-width:0" }, h("strong", {}, row.vainqueur ?? "Sans vainqueur"), h("small", {}, shortName(row.tournament_name))), h("small", {}, day(row.fin)))))) : null)),
    h("div", { class: "wrap", style: "padding-top:12px" },
      section("Derniers matchs", more("Tous les matchs", to("matchs")), last.length ? h("div", { class: "matches" }, last.map(matchCard)) : empty("Aucun match sur cette période.")),
      section("Top joueurs", more("Tous les joueurs", to("joueurs")), h("div", { class: "stack" }, tabs, board)),
      h("div", { class: "duo" },
        section("Meilleures équipes", more("Toutes", to("equipes")), h("ol", { class: "rank" }, teams.map((row, index) => h("li", {}, h("a", { href: to("equipe", row.team), style: `--w:${row.victoires}%;--accent:${teamColor(row.team)}` },
          h("span", { class: "n" }, String(index + 1)), crest(row.team, 36), h("span", { style: "min-width:0" }, h("strong", {}, row.team), h("small", {}, `${row.cartes} cartes`)), h("span", { class: "v" }, `${format(row.victoires)} %`)))))),
        section("Agents les plus joués", more("Tous", to("agents")), h("ol", { class: "rank" }, agents.map((row, index) => h("li", {}, h("a", { href: to("joueurs", null, { agent: row.agent }), style: `--w:${row.presence}%;--accent:${agentColor(row.agent)}` },
          h("span", { class: "n" }, String(index + 1)), agentIcon(row.agent, 36), h("span", { style: "min-width:0" }, h("strong", {}, row.agent), h("small", {}, images.agents[row.agent]?.role ?? "")), h("span", { class: "v" }, `${format(row.presence)} %`))))))),
      maps.length ? section("Cartes", more("Toutes", to("cartes")), h("div", { class: "tiles", style: "--min:200px" }, maps.map((row) => h("a", { class: "tile map", href: to("matchs", null, { carte: row.map_name }) }, splash(row.map_name), h("h3", {}, row.map_name),
        h("span", { class: "small" }, `Attaque ${format(row.attaque)} % des manches`), meter(row.attaque, "var(--accent)"))))) : null));
}
