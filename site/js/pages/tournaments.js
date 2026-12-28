// Les tournois : la saison dans l'ordre, puis l'affiche.

import { h, format } from "../dom.js";
import { t } from "../i18n.js";
import { quote } from "../parameters.js";
import { keepUrl, params, season, setParams, shortName, teams as known, to, where } from "../state.js";
import { METRICS, playersSql, roleSql } from "../stats.js";
import { finalTable, phases, podium, qualified, regionOf } from "../tournament.js";
import { agentColor, agentIcon, CIRCUITS, crest, dataTable, day, empty, fact, listPage, longDay, MATCH, matchCard, meter, metricText, playerLink, records, section, splash, teamColor, teamLink } from "../ui.js";

const TINTS = { international: "#ff4655", americas: "#e76624", emea: "#7cc21a", pacific: "#1fa7c9", china: "#d9a441", gc: "#a45be0" };
const MATCHES = `${MATCH}, page_title`;

const INFO = `SELECT tournament_name, start_date, end_date, city, country, prize_pool_usd, team_count, setting FROM dim_tournament WHERE tournament_key IN (SELECT tournament_key FROM fct_series)`;
const COUNTRIES = { "South Korea": t("Corée du Sud"), "United States": t("États-Unis"), Germany: t("Allemagne"), Chile: t("Chili"), "Great Britain": t("Royaume-Uni"), China: t("Chine"), Brazil: t("Brésil"), Europe: t("En ligne, Europe"), "Asia-Pacific": t("En ligne, Asie-Pacifique"), "North America": t("En ligne, Amériques") };
const place = (info) => [info?.city, COUNTRIES[info?.country] ?? info?.country].filter(Boolean).join(", ");
const money = (value) => value ? t`${format(value)} $` : null;
const span = (info) => `${day(info.start_date)} – ${day(info.end_date)}`;

const grouped = (rows, key) => rows.reduce((map, row) => map.set(key(row), [...(map.get(key(row)) ?? []), row]), new Map());

// Un rendez-vous mondial prend toute la largeur et montre son podium ; les ligues
// régionales se suivent entre deux, dans l'ordre où elles ont commencé.
function major(event) {
  return h("a", { class: "tile event major", href: to("tournoi", event.name), style: `--c:${TINTS[event.region]}` }, splash(event.map),
    h("div", { class: "stack", style: "gap:6px" }, h("h2", {}, shortName(event.name)), h("span", { class: "small" }, when(event)), h("span", { class: "small" }, details(event))),
    h("ol", {}, event.winners.map((team, index) => h("li", { title: team }, crest(team, index ? 40 : 60), index ? null : h("span", {}, h("small", {}, t("Vainqueur")), h("strong", {}, team))))));
}
const when = (event) => event.info ? span(event.info) : day(event.end);
const details = (event) => [place(event.info), money(event.info?.prize_pool_usd)].filter(Boolean).join(" · ");
const league = (event) => h("a", { class: "tile event", href: to("tournoi", event.name), style: `--c:${TINTS[event.region]}` },
  h("div", { class: "stack", style: "gap:4px" }, h("h3", {}, shortName(event.name)), h("span", { class: "small muted" }, when(event)), h("span", { class: "small muted" }, details(event))),
  event.winners[0] ? h("div", { class: "row", style: "flex-wrap:nowrap" }, crest(event.winners[0], 48), h("span", { style: "min-width:0" }, h("small", { class: "muted", style: "display:block" }, t("Vainqueur")), h("strong", {}, event.winners[0])))
    : h("div", { class: "stack", style: "gap:6px" }, h("small", { class: "muted" }, t("Qualifiés")), h("div", { class: "row", style: "gap:6px" }, event.through.map((team) => crest(team, 40)))));

export async function tournamentList(page) {
  await listPage(page, {
    title: t("Tournois"), intro: t("La saison dans l'ordre. Les tournois internationaux sont en grand."),
    render: async () => {
      const [infos, rows, maps] = await Promise.all([records(INFO), records(`SELECT ${MATCHES} FROM fct_series WHERE season = ${season} ORDER BY played_at`),
        records(`SELECT tournament_name, mode(map_name) AS map_name FROM fct_map WHERE season = ${season} GROUP BY 1`)]);
      const info = new Map(infos.map((row) => [row.tournament_name, row]));
      const played = new Map(maps.map((row) => [row.tournament_name, row.map_name]));
      const wanted = params.region === "gc" ? ["gc"] : params.region ? ["international", params.region] : Object.keys(CIRCUITS);
      const events = [...grouped(rows, (row) => row.tournament_name)].filter(([name]) => wanted.includes(regionOf(name))).map(([name, matches]) => {
        const found = phases(matches);
        return { name, region: regionOf(name), winners: podium(found), through: qualified(found), info: info.get(name), map: played.get(name), end: matches.at(-1).played_at };
      });
      return h("div", { class: "tiles", style: "--min:300px" }, events.map((event) => ["international", "gc"].includes(event.region) ? major(event) : league(event)));
    },
  });
}

// --- L'affiche

const row = (match, side) => {
  const team = match[`side_${side}_team`];
  const won = match.winning_side === side;
  return h("span", { class: won ? "won" : null, "data-team": team }, crest(team, 24), h("span", { title: team }, known.get(team)?.short_name ?? team), h("b", {}, String(match[`side_${side}_maps`])));
};
const tie = (match) => h("a", { class: "tie", href: to("match", match.series_key), "aria-label": `${match.side_1_team} ${match.side_1_maps}, ${match.side_2_team} ${match.side_2_maps}` }, row(match, 1), row(match, 2));

// Le même match, avec le score de chacune de ses cartes.
const detailed = (match) => h("div", { class: "full" }, tie(match), match.cartes?.length ? h("small", {}, match.cartes.map((map) => `${map.map_name} ${map.side_1_rounds}-${map.side_2_rounds}`).join(", ")) : null);

function roundName(side, index, upper) {
  const [size, left] = [side[index].length, side.length - 1 - index];
  if (left === 0 && size === 1) return t("Finale");
  if (upper && left === 1 && size === 2 && side.at(-1).length === 1) return t("Demi-finales");
  if (upper && left === 2 && size === 4 && side.at(-1).length === 1) return t("Quarts");
  return t`Tour ${index + 1}`;
}

const SVG = "http://www.w3.org/2000/svg";
const tiesOf = (column) => [...column.querySelectorAll(".tie")];
// Relier chaque match à celui d'où vient l'équipe qui l'a gagné.
function link(tree) {
  const lines = document.createElementNS(SVG, "svg");
  lines.classList.add("links");
  lines.setAttribute("aria-hidden", "true");
  tree.prepend(lines);
  new ResizeObserver(() => {
    const origin = tree.getBoundingClientRect();
    if (!origin.width) return;
    lines.setAttribute("width", tree.scrollWidth);
    lines.setAttribute("height", tree.scrollHeight);
    const sides = [...tree.querySelectorAll(".rounds-of")].map((side) => [...side.querySelectorAll(".col:not(.apart)")].map(tiesOf));
    const pairs = sides.flatMap((columns) => columns.slice(1).map((column, index) => [columns[index], column]));
    // La grande finale reçoit le dernier match de chaque côté du tableau.
    const grand = tree.querySelector(".grand");
    if (grand) pairs.push([sides.flatMap((columns) => columns.at(-1)), tiesOf(grand)]);
    lines.replaceChildren(...pairs.flatMap(([before, column]) => column.flatMap((next) => [...next.children].flatMap((entrant) => {
      const { team } = entrant.dataset;
      const from = before.find((tie) => tie.querySelector(".won")?.dataset.team === team);
      if (!from) return [];
      const [a, b] = [from.getBoundingClientRect(), next.getBoundingClientRect()];
      const [x, y, u, v] = [a.right - origin.left, (a.top + a.bottom) / 2 - origin.top, b.left - origin.left, (b.top + b.bottom) / 2 - origin.top];
      const path = document.createElementNS(SVG, "path");
      path.setAttribute("d", `M${x} ${y}H${u - 14}V${v}H${u}`);
      path.dataset.team = team;
      return [path];
    }))));
  }).observe(tree);
  return tree;
}

function drawBracket(phase) {
  const names = phase.sides.length === 3 ? [t("Tableau haut"), t("Tableau médian"), t("Tableau bas")] : phase.sides.length === 2 ? [t("Tableau haut"), t("Tableau bas")] : [null];
  const column = (label, matches, kind = "") => h("div", { class: `col ${kind}` }, h("small", {}, label), h("div", { class: "ties" }, matches.map(tie)));
  const title = (side, index, level) => phase.final && index === side.length - 1 ? (level ? t("Finale basse") : t("Finale haute")) : roundName(side, index, level === 0);
  // La grande finale vient après les deux côtés, à mi-hauteur : elle les réunit.
  const box = h("div", { class: "bracket", tabindex: "0", role: "region", "aria-label": phase.title }, link(h("div", { class: "tree" },
    h("div", { class: "sides" }, phase.sides.map((side, level) => h("div", {}, names[level] ? h("h4", {}, names[level]) : null,
      h("div", { class: "rounds-of" }, side.map((round, index) => column(title(side, index, level), round)), level === 0 && phase.third ? column(t("Troisième place"), [phase.third], "apart") : null)))),
    phase.final ? column(t("Grande finale"), [phase.final], "grand") : null)));
  return follow(box);
}

// Survoler une équipe suit son parcours.
function follow(box) {
  const light = (event) => {
    const team = event.target.closest?.("[data-team]")?.dataset.team;
    box.classList.toggle("follow", Boolean(team));
    for (const node of box.querySelectorAll("[data-team]")) node.classList.toggle("lit", node.dataset.team === team);
  };
  box.addEventListener("mouseover", light);
  box.addEventListener("mouseleave", light);
  return box;
}

// La phase suisse, tour par tour, puis qui passe et qui sort.
function drawSwiss(phase) {
  const pool = (label, kind, content) => h("div", { class: `pool ${kind}` }, h("small", {}, label), content);
  const outcome = (label, kind, lines) => pool(label, kind, h("ul", {}, lines.map((line) => h("li", { "data-team": line.team }, crest(line.team, 24), h("a", { href: to("equipe", line.team), title: line.team }, known.get(line.team)?.short_name ?? line.team), h("b", {}, `${line.won}-${line.lost}`)))));
  return follow(h("div", { class: "bracket", tabindex: "0", role: "region", "aria-label": phase.title }, h("div", { class: "swiss" },
    phase.rounds.map((pools, index) => h("div", { class: "col" }, h("h4", {}, t`Tour ${index + 1}`), pools.map(({ record, matches }) => pool(t`Bilan ${record}`, "", h("div", { class: "ties" }, matches.map(detailed)))))),
    h("div", { class: "col" }, h("h4", {}, t("Issue")), outcome(t("Qualifiées"), "through", phase.through), outcome(t("Éliminées"), "out", phase.out)))));
}
const DRAW = { bracket: drawBracket, swiss: drawSwiss, groups: (phase) => drawGroups(phase) };

const signed = (value) => h("span", { class: value > 0 ? "win" : value < 0 ? "loss" : "muted" }, value > 0 ? `+${value}` : String(value));
const drawGroups = (phase) => h("div", { class: "tiles", style: "--min:440px" }, phase.tables.map((table) => h("div", { class: "card group" }, table.name ? h("h3", {}, table.name) : null,
  h("table", {}, h("thead", {}, h("tr", {}, ["", t("Équipe"), t("V-D"), t("Cartes"), "+/-"].map((label, index) => h("th", { scope: "col", class: index > 1 ? "num" : null }, label)))),
    h("tbody", {}, table.rows.map((line, index) => h("tr", {}, h("td", { class: "muted" }, String(index + 1)), h("td", {}, teamLink(line.team, 26)), h("td", { class: "num" }, `${line.won}-${line.lost}`), h("td", { class: "num muted" }, `${line.mapsWon}-${line.mapsLost}`), h("td", { class: "num" }, signed(line.mapsWon - line.mapsLost)))))),
  h("details", {}, h("summary", {}, t`Voir les ${table.matches.length} matchs`), [...grouped(table.matches, (match) => longDay(match.played_at))].map(([date, played]) => [h("h4", {}, date), h("div", { class: "played" }, played.map(detailed))]).flat()))));

const onlyScores = (matches) => matches[0].page_title.startsWith("GRID") ? h("p", { class: "note" }, t("D'après GRID, qui nous donne les scores de la ligue chinoise mais pas ses feuilles de match : ni Rating ni agents ici.")) : null;

const AWARDS = "SELECT tournament_name, basis, rank_from, rank_to, prize_usd, points, points_kind, qualifies_for, source_url, checked_on FROM dim_award";
const KINDS = { vct: [t("Points VCT"), t("Points de championnat du circuit VCT, victoires de poule comprises.")], ewc: [t("Points de club"), t("Points du championnat des clubs de l'Esports World Cup.")] };
const host = (url) => new URL(url).hostname.replace(/^www\./, "");

// Le classement final : la place vient des matchs, ce qu'elle rapporte d'un relevé sourcé.
async function drawStandings({ name }) {
  const [awards, rows] = await Promise.all([records(AWARDS), records(`SELECT ${MATCHES} FROM fct_series WHERE season = (SELECT max(season) FROM fct_series WHERE tournament_name = ${quote(name)}) ORDER BY played_at`)]);
  const { lines, kind } = finalTable(name, grouped(rows, (match) => match.tournament_name), awards);
  const mine = awards.filter((award) => award.tournament_name === name);
  const some = (key) => lines.some((line) => line[key]);
  const none = () => h("span", { class: "muted" }, "–");
  const ticket = (line, target) => h("a", { class: "ticket", href: to("tournoi", target) }, shortName(target), line.byPoints ? h("small", {}, t("aux points")) : null);
  const sources = [...new Set(mine.flatMap((award) => award.source_url.split(";")))];
  const tickets = (line) => line.qualifies.map((target) => ticket(line, target));
  // Sur un écran étroit, la qualification passe sous le nom de l'équipe.
  return [section(t("Classement final"), null, h("div", { class: "standings" }, dataTable(lines, [
    { label: t("Place"), num: true, cell: (line) => h("strong", {}, line.from === line.to ? String(line.from) : `${line.from}–${line.to}`) },
    { label: t("Équipe"), cell: (line) => [teamLink(line.team, 30), h("a", { class: "brief", href: to("equipe", line.team), title: line.team }, crest(line.team, 26), known.get(line.team)?.short_name ?? line.team), line.qualifies.length ? h("div", { class: "under" }, tickets(line)) : null] },
    some("prize") ? { label: t("Gains"), num: true, cell: (line) => line.prize ? money(line.prize) : none() } : null,
    kind ? { label: KINDS[kind][0], title: KINDS[kind][1], num: true, cell: (line) => line.points ? h("span", { title: line.fromWins ? t`Dont ${line.fromWins} en poules` : null }, `+${line.points}`) : none() } : null,
    kind === "vct" ? { label: t("Total saison"), title: t("Points VCT de l'équipe depuis janvier, ce tournoi compris."), num: true, cell: (line) => String(line.total) } : null,
    lines.some((line) => line.qualifies.length) ? { label: t("Qualification"), class: "last", cell: (line) => line.qualifies.length ? h("div", { class: "row", style: "gap:6px" }, tickets(line)) : none() } : null,
  ].filter(Boolean)))),
  h("div", { class: "stack note", style: "gap:4px" },
    some("prize") ? null : h("p", {}, t("Nous n'avons trouvé aucune dotation publiée pour ce tournoi.")),
    h("p", {}, t("Les places viennent des matchs joués ; les équipes tombées au même tour se partagent la leur.")),
    sources.length ? h("p", {}, t`Gains, points et qualifications relevés à la main le ${day(mine[0].checked_on)} :`, " ", sources.flatMap((url, index) => [index ? ", " : null, h("a", { href: url, target: "_blank", rel: "noopener" }, host(url))])) : null)];
}

const VIEWS = {
  affiche: [t("Affiche"), async ({ found, name }) => [name === "VCT 2026: China Kickoff" ? h("p", { class: "note" }, t("GRID n'a pas gardé un match du premier tour, FunPlus Phoenix contre TYLOO : il manque au tableau.")) : null, ...found.map((phase) => section(phase.title, null, DRAW[phase.kind](phase)))]],
  classement: [t("Classement"), drawStandings],
  equipes: [t("Équipes"), async ({ name, winners, teams, matches }) => {
    const rows = await records(`SELECT team, player, arg_max(player_name, played_at) AS nom, mode(agent) AS agent, ${roleSql()} AS role, count(*) AS cartes, round(sum(rating * rounds_played) / sum(rounds_played), 2) AS rating
      FROM fct_player_map WHERE ${where({ competition: name, fiche: true })} AND team IS NOT NULL GROUP BY 1, 2 ORDER BY cartes DESC, rating DESC`);
    const order = (team) => { const at = winners.indexOf(team); return at < 0 ? 9 : at; };
    return [onlyScores(matches), h("div", { class: "tiles", style: "--min:300px" }, [...teams].map((team) => [team, rows.filter((line) => line.team === team)]).sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b)).map(([team, players]) => h("div", { class: "card stack", style: `gap:12px;border-top:3px solid ${teamColor(team)}` }, teamLink(team, 40),
      !players.length ? null : h("ul", { class: "lines" }, players.map((line) => h("li", {}, playerLink(line.player, line.nom, line.agent, 34, line.role), h("b", { title: "Rating" }, metricText("rating", line.rating))))))))];
  }],
  stats: [t("Statistiques"), async ({ name, matches }) => {
    const scope = where({ competition: name, fiche: true });
    const [players, agents, maps] = await Promise.all([
      records(playersSql({ scope: { competition: name, fiche: true }, least: undefined, limit: 15 })),
      records(`SELECT agent, round(100 * count(*) / (2 * (SELECT count(DISTINCT map_key) FROM fct_player_map WHERE ${scope})), 1) AS presence FROM fct_player_map WHERE ${scope} AND agent IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 8`),
      records(`SELECT map_name, count(*) AS cartes, round(100 * sum(side_1_atk_rounds + side_2_atk_rounds) / sum(rounds_played), 1) AS attaque FROM fct_map WHERE ${scope} AND map_name IS NOT NULL GROUP BY 1 ORDER BY 2 DESC`),
    ]);
    return [
      onlyScores(matches),
      !players.length ? null : section(t("Meilleurs joueurs"), h("span", { class: "muted small" }, t("Au moins un quart des manches du plus présent")), dataTable(players, [
        { label: "", num: true, cell: (_, index) => h("span", { class: "muted" }, String(index + 1)) }, { label: t("Joueur"), cell: (line) => playerLink(line.player, line.nom, line.agent, 34, line.role) }, { label: t("Équipe"), cell: (line) => line.equipe ? teamLink(line.equipe) : "" },
        ...Object.entries(METRICS).map(([key, metric]) => ({ label: metric.label, title: metric.title, num: true, cell: (line) => metricText(key, line[key], metric) })),
      ])),
      h("div", { class: "duo" },
        !agents.length ? null : section(t("Agents les plus joués"), null, h("ol", { class: "rank" }, agents.map((line, index) => h("li", {}, h("a", { href: to("joueurs", null, { agent: line.agent, competition: name }), style: `--w:${line.presence}%;--accent:${agentColor(line.agent)}` }, h("span", { class: "n" }, String(index + 1)), agentIcon(line.agent, 36), h("strong", {}, line.agent), h("span", { class: "v" }, t`${format(line.presence)} %`)))))),
        section(t("Cartes"), null, h("div", { class: "tiles", style: "--min:180px" }, maps.map((line) => h("a", { class: "tile map", style: "min-height:140px", href: to("carte", line.map_name, { competition: name }) }, splash(line.map_name), h("h3", {}, line.map_name), h("span", { class: "small" }, t`${line.cartes} fois, attaque ${format(line.attaque)} %`), meter(line.attaque, "var(--accent)")))))),
    ];
  }],
  matchs: [t("Matchs"), async ({ matches }) => [h("div", {}, [...grouped([...matches].reverse(), (match) => longDay(match.played_at))].flatMap(([date, found]) => [h("h3", { class: "day" }, date), h("div", { class: "matches" }, found.map(matchCard))]))]],
};

export async function tournamentPage(page, name) {
  const [matches, [info]] = await Promise.all([records(`SELECT ${MATCHES} FROM fct_series WHERE tournament_name = ${quote(name)} ORDER BY played_at`), records(`${INFO} AND tournament_name = ${quote(name)}`)]);
  if (!matches.length) return page.replaceChildren(h("div", { class: "wrap" }, h("h1", {}, t("Tournoi introuvable")), h("a", { href: to("tournois") }, t("Voir tous les tournois"))));
  const played = grouped(await records(`SELECT series_key, map_name, side_1_rounds, side_2_rounds FROM fct_map WHERE tournament_name = ${quote(name)} AND map_name IS NOT NULL ORDER BY series_key, map_number`), (map) => map.series_key);
  for (const match of matches) match.cartes = played.get(match.series_key);
  const found = phases(matches);
  const winners = podium(found);
  const through = qualified(found);
  const region = regionOf(name);
  const teams = new Set(matches.flatMap((match) => [match.side_1_team, match.side_2_team]));
  const context = { name, matches, found, winners, teams };
  const body = h("div", { class: "stack", style: "gap:36px" });
  const tabs = h("div", { class: "tabs", role: "group", "aria-label": t("Sections du tournoi") });
  const choose = async (view) => {
    const current = Object.hasOwn(VIEWS, view ?? "") ? view : "affiche";
    tabs.replaceChildren(...Object.entries(VIEWS).map(([key, [label]]) => h("button", { type: "button", "aria-pressed": String(key === current), onclick: async () => { setParams({ ...params, vue: key === "affiche" ? undefined : key }); keepUrl(); await choose(key); } }, label)));
    body.replaceChildren(...(await VIEWS[current][1](context)).filter(Boolean));
  };
  const maps = await records(`SELECT map_name FROM fct_map WHERE tournament_name = ${quote(name)} AND map_name IS NOT NULL GROUP BY 1 ORDER BY count(*) DESC LIMIT 1`);
  const PLACES = [t("Vainqueur"), t("Deuxième"), t("Troisième")];
  const line = (team, label, size) => h("li", { style: `--c:${teamColor(team)}` }, h("a", { href: to("equipe", team) }, crest(team, size), h("span", { style: "min-width:0" }, h("small", {}, label), h("strong", {}, team))));
  // Le MVP : le meilleur Rating parmi ceux qui ont joué au moins la moitié du parcours le plus long.
  const [mvp] = await records(`SELECT player, arg_max(player_name, played_at) AS nom, mode(agent) AS agent, sum(rounds_played) AS manches, round(sum(rating * rounds_played) / sum(rounds_played), 2) AS rating
    FROM fct_player_map WHERE ${where({ competition: name, fiche: true })} AND rating IS NOT NULL GROUP BY player QUALIFY 2 * manches >= max(manches) OVER () ORDER BY sum(rating * rounds_played) / sum(rounds_played) DESC LIMIT 1`);
  const award = mvp ? h("ol", { class: "podium even", title: t("Meilleur Rating du tournoi d'après le calcul de ce projet, parmi ceux qui ont joué au moins la moitié des manches du plus présent. Ce n'est pas le trophée officiel.") },
    h("li", { style: `--c:${agentColor(mvp.agent)}` }, h("a", { href: to("joueur", mvp.player) }, agentIcon(mvp.agent, 48), h("span", { style: "min-width:0;flex:1" }, h("small", {}, t("MVP, selon notre Rating")), h("strong", {}, mvp.nom)), h("b", { class: "big" }, metricText("rating", mvp.rating))))) : null;
  await choose(params.vue);
  page.replaceChildren(
    h("section", { class: "hero", style: `--tint:${winners[0] ? teamColor(winners[0]) : TINTS[region]}` }, splash(maps[0]?.map_name ?? "Ascent", { loading: "eager" }), h("div", { class: "inner" },
      h("div", { class: "lead" }, h("a", { class: "more", href: to("tournois") }, CIRCUITS[region]), h("h1", {}, shortName(name)), h("p", {}, [info ? span(info) : null, place(info)].filter(Boolean).join(" · ")),
        h("div", { class: "facts" }, info?.prize_pool_usd ? fact(money(info.prize_pool_usd), t("dotation")) : null, fact(String(info?.team_count ?? teams.size), t("équipes")), fact(String(matches.length), "matchs"))),
      h("div", { class: "stack", style: "gap:8px" }, winners.length ? h("ol", { class: "podium" }, winners.map((team, index) => line(team, PLACES[index], index ? 44 : 84))) : through.length ? h("ol", { class: "podium even" }, through.map((team) => line(team, t("Qualifiée"), 48))) : null, award))),
    h("div", { class: "wrap" }, tabs, body));
}
