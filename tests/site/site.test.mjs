// Le code du site qui ne dépend pas d'un navigateur. Lancer : node --test tests/site/site.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { actName, gather, periods, readMatches, riotId, summarize } from "../../site/js/account.js";
import { closest, median, profile } from "../../site/js/compare.js";
import { toCsv } from "../../site/js/dom.js";
import { pair, winChance } from "../../site/js/elo.js";
import { COLUMNS, ENGLISH } from "../../site/js/en.js";
import { bind, parametersIn } from "../../site/js/parameters.js";
import { setContext, setParams, to, where } from "../../site/js/state.js";
import { ROLES, roleSql } from "../../site/js/stats.js";
import { decode, encode } from "../../site/js/store.js";
import { phases, podium, qualified, swiss } from "../../site/js/tournament.js";
import { find, fold, typos, understand } from "../../site/js/words.js";
import { files, read, texts } from "./texts.mjs";

test("une valeur de filtre reste une chaîne SQL", () => {
  assert.equal(bind("x = $joueur", { joueur: "a' OR '1'='1" }), "x = 'a'' OR ''1''=''1'");
});

test("un nombre n'accepte qu'un nombre, un filtre vide devient NULL", () => {
  assert.equal(bind("$manches_min", { manches_min: "1; DROP" }), "0");
  assert.equal(bind("$manches_min", {}), "500");
  assert.equal(bind("$equipe", {}), "NULL");
});

test("un nom inconnu n'est pas remplacé", () => {
  assert.equal(bind("$constructor $autre", {}), "$constructor $autre");
  assert.deepEqual(parametersIn("SELECT $equipe, $equipes"), ["equipe"]);
});

test("un dashboard survit à l'aller-retour par un lien", async () => {
  const widget = { titre: "Éà", sql: "SELECT 'é'", type: "bar", x: "a", y: "b", largeur: 12 };
  const back = await decode(await encode({ titre: "Été", widgets: [widget], valeurs: { equipe: "NRG" } }));
  assert.equal(back.titre, "Été");
  assert.equal(back.widgets[0].sql, widget.sql);
  assert.equal(back.widgets[0].largeur, 12);
  assert.deepEqual(back.valeurs, { equipe: "NRG" });
});

test("un lien trafiqué est ramené à ce que le site connaît", async () => {
  const back = await decode(await encode({ titre: 3, valeurs: { a: {} }, widgets: [{ sql: "SELECT 1", type: "constructor", largeur: 99 }, { sql: 3 }, null] }));
  assert.equal(back.titre, "Sans titre");
  assert.deepEqual(back.valeurs, {});
  assert.equal(back.widgets.length, 1);
  assert.equal(back.widgets[0].type, "table");
  assert.equal(back.widgets[0].largeur, 6);
});

test("le CSV échappe les séparateurs et désamorce les formules", () => {
  const columns = [{ name: "nom", kind: "text" }, { name: "n", kind: "number" }];
  assert.equal(toCsv({ columns, rows: [['a,"b"', -1], ["=1+1", null]] }), 'nom,n\r\n"a,""b""",-1\r\n\'=1+1,');
});

const entry = (kind, value, ...also) => ({ kind, value, keys: [value, ...also].map(fold) });
const ENTRIES = [entry("joueur", "Marteen"), entry("joueur", "Neon"), entry("equipe", "NRG"), entry("equipe", "Karmine Corp", "KC"), entry("agent", "Neon"), entry("carte", "Haven"), entry("arme", "vandal"), entry("joueur", "t3xture")];
const values = (text) => understand(text, ENTRIES)?.map((group) => group.map((found) => found.value)) ?? null;

test("la recherche pardonne les fautes et connaît les abréviations", () => {
  assert.deepEqual(values("marteen"), [["Marteen"]]);
  assert.deepEqual(values("MARTEN"), [["Marteen"]]);
  assert.deepEqual(values("vnadal"), [["vandal"]]);
  assert.deepEqual(values("kc"), [["Karmine Corp"]]);
  assert.equal(typos("haven", "havne"), 1);
  assert.equal(find("zzzz", ENTRIES).length, 0);
});

test("plusieurs noms se combinent, un mot inconnu annule tout", () => {
  assert.deepEqual(values("marteen vandal"), [["Marteen"], ["vandal"]]);
  assert.deepEqual(values("karmine corp sur haven"), [["Karmine Corp"], ["Haven"]]);
  // Neon est à la fois un joueur et un agent : la table choisira.
  assert.deepEqual(understand("neon", ENTRIES)[0].map((found) => found.kind), ["joueur", "agent"]);
  assert.equal(values("haven qwertyuiop"), null);
});

test("la région porte sur l'équipe, et une fiche l'ignore", () => {
  setContext({ season: 2026, images: { agents: {} } });
  setParams({});
  assert.equal(where(), "season = 2026 AND circuit = 'open'");
  setParams({ region: "gc" });
  assert.equal(where(), "season = 2026 AND circuit = 'game_changers'");
  setParams({ region: "emea" });
  assert.match(where({ sheet: true }), /team IN \(SELECT team FROM dim_team WHERE region = 'emea'\)$/);
  assert.match(where(), /side_1_team IN .* OR side_2_team IN /);
  assert.equal(where({ fiche: true }), "season = 2026");
});

test("une valeur venue de l'adresse ne sort pas de sa chaîne SQL", () => {
  setParams({ region: "x' OR 1=1", competition: "x' OR 1=1 --", equipe: "o'n" });
  assert.equal(where({ use: ["equipe"] }), "season = 2026 AND tournament_name = 'x'' OR 1=1 --' AND team = 'o''n'");
  setParams({ region: "emea" });
  assert.equal(to("joueur", "a/b"), "#/valorant/joueur/a%2Fb?region=emea");
});

// Un petit tournoi : `code` place le match, `score` donne le vainqueur.
let clock = 0;
const match = (code, a, b, score) => ({ tournament_name: "Essai", page_title: `Match:ID ${code}`, played_at: clock += 1, side_1_team: a, side_2_team: b, side_1_maps: score[0], side_2_maps: score[1], winning_side: score[0] > score[1] ? 1 : 2 });

test("un tableau à double élimination retrouve ses côtés et son podium", () => {
  const found = phases([
    match("P R01-M001", "A", "B", [2, 0]), match("P R01-M002", "C", "D", [2, 1]), match("P R02-M001", "A", "C", [2, 1]),
    match("P R02-M002", "B", "D", [2, 0]), match("P R03-M001", "C", "B", [0, 2]), match("P R04-M001", "A", "B", [1, 3]),
  ]);
  assert.deepEqual(found[0].sides.map((side) => side.map((round) => round.length)), [[2, 1], [1, 1]]);
  assert.deepEqual(podium(found), ["B", "A", "C"]);
});

test("un tableau sans finale unique qualifie au lieu de couronner", () => {
  const found = phases([match("P R01-M001", "A", "B", [2, 0]), match("P R01-M002", "C", "D", [2, 1])]);
  assert.deepEqual(podium(found), []);
  assert.deepEqual(qualified(found), ["A", "C"]);
});

test("les poules se classent aux victoires puis à la différence de cartes", () => {
  const [pool] = phases([match("GrA 0001", "A", "B", [2, 0]), match("GrA 0002", "B", "C", [2, 1]), match("GrA 0003", "C", "A", [2, 1]), match("GrB 0001", "X", "Y", [2, 1])]);
  assert.deepEqual(pool.tables.map((table) => table.name), ["Groupe A", "Groupe B"]);
  assert.deepEqual(pool.tables[0].rows.map((row) => [row.team, row.won, row.mapsWon - row.mapsLost]), [["A", 1, 1], ["C", 1, 0], ["B", 1, -1]]);
});

test("deux côtés sans grande finale donnent deux billets, pas un vainqueur", () => {
  const found = phases([match("Q R01-M001", "A", "B", [2, 0]), match("Q R01-M002", "C", "D", [2, 1]), match("Q R02-M001", "A", "C", [2, 1]), match("Q R02-M002", "B", "D", [2, 0]), match("Q R03-M001", "C", "B", [2, 0])]);
  assert.deepEqual(podium(found), []);
  assert.deepEqual(qualified(found), ["A", "C"]);
});

const catalogue = JSON.parse(readFileSync(new URL("../../site/img/valorant/index.json", import.meta.url), "utf8"));
const written = files.filter((name) => !["en.js", "i18n.js"].includes(name)).flatMap((name) => read(name).map((text) => ({ ...text, name })));

test("chaque page importe ce qu'elle emprunte aux modules communs", () => {
  const source = (name) => readFileSync(new URL(`../../site/js/${name}`, import.meta.url), "utf8");
  for (const shared of ["ui.js", "stats.js", "tournament.js", "state.js", "dom.js"]) {
    const exported = [...source(shared).matchAll(/^export (?:const|let|async function|function) (\w+)/gm)].map((found) => found[1]);
    for (const page of files.filter((name) => name.startsWith("pages/"))) {
      const text = source(page);
      const own = new Set([...text.matchAll(/^import .*?\{(.*?)\}/gm)].flatMap((found) => found[1].split(",").map((name) => name.split(" as ")[0].trim())));
      const forgotten = exported.filter((name) => !own.has(name) && new RegExp(`(?<![\\w.$"])${name}\\((?!\\*|DISTINCT )`).test(text) && !new RegExp(`(?:const|function|let) (?:\\w+, )*${name}\\b`).test(text));
      assert.deepEqual(forgotten, [], `${page} oublie d'importer de ${shared}`);
    }
  }
});

test("chaque texte du site a sa traduction anglaise", () => {
  assert.deepEqual(texts('t("Été") + h(`a ${t`b ${c}`}`)').map((text) => [text.key, text.spoken]), [["Été", true], ["b {0}", true], ["a {0}", false]]);
  const direct = written.filter((text) => text.spoken && /[a-zà-ÿ]{3}/i.test(text.key));
  assert.ok(direct.length > 300);
  // Un texte accentué ne s'affiche jamais sans passer par la traduction.
  const NAMES = ["Leviatán", "KRÜ Esports", "Amérique", "Contrôleur"];
  const forgotten = written.filter((text) => /[à-ÿÀ-Ý«]/.test(text.key) && !NAMES.includes(text.key) && !text.key.includes("SELECT") && !Object.hasOwn(ENGLISH, text.key));
  assert.deepEqual(forgotten.map((text) => `${text.name} : ${text.key}`), []);
  const silent = written.filter((text) => /[à-ÿÀ-Ý«]/.test(text.key) && !NAMES.includes(text.key) && !text.key.includes("SELECT") && !text.spoken);
  assert.deepEqual(silent.map((text) => `${text.name} : ${text.key}`), []);
});

test("la traduction garde les valeurs, et rien n'y traîne", () => {
  const holes = (text) => [...text.matchAll(/\{\d\}/g)].map(([hole]) => hole).sort();
  for (const [french, english] of Object.entries(ENGLISH)) assert.deepEqual(holes(french), holes(english), french);
  const used = new Set([...written.map((text) => text.key), ...Object.keys(COLUMNS), ...Object.values(catalogue.agents).map((agent) => agent.role), ...Object.values(catalogue.weapons).map((weapon) => weapon.category)]);
  assert.deepEqual(Object.keys(ENGLISH).filter((key) => !used.has(key)), []);
});

test("le rôle d'un joueur se lit dans ses agents", () => {
  setContext({ season: 2026, images: catalogue });
  assert.match(roleSql(), /THEN 'Duelliste'.*THEN 'Sentinelle' ELSE 'Polyvalent' END$/);
  assert.deepEqual([...new Set(Object.values(catalogue.agents).map((agent) => agent.role))].filter((role) => !ROLES.includes(role)), []);
});

test("la page prédit comme le script Python, dans les deux sens", () => {
  assert.equal(winChance(1500, 1500), 0.5);
  assert.ok(Math.abs(winChance(1900, 1500) - 10 / 11) < 1e-12);
  assert.ok(Math.abs(winChance(1612, 1498) + winChance(1498, 1612) - 1) < 1e-12);
});

test("le face-à-face oppose toujours deux équipes différentes", () => {
  const teams = ["A", "B", "C"].map((team) => ({ team }));
  const names = (a, b) => pair(teams, a, b).map((entry) => entry.team);
  assert.deepEqual(names(), ["A", "B"]);
  assert.deepEqual(names("C", "B"), ["C", "B"]);
  assert.deepEqual(names("B", "B"), ["B", "A"]);
  assert.deepEqual(names("inconnue", "A"), ["B", "A"]);
});

test("la page avertit contre les paris et connaît chaque modèle publié", () => {
  const source = readFileSync(new URL("../../site/js/pages/predictions.js", import.meta.url), "utf8");
  assert.ok(source.includes('t("Aucun usage pour des paris.")'));
  const { models, over_team: overTeam, stages, calibration, teams } = JSON.parse(readFileSync(new URL("../../site/data/prediction.json", import.meta.url), "utf8"));
  for (const { name } of models) assert.match(source, new RegExp(`\\b${name}: t\\(`), name);
  // La page l'écrit en toutes lettres : ces phrases sont à revoir si les mesures changent.
  const sure = ({ gain, error }) => gain > error;
  const published = models.find((model) => model.name === "player");
  assert.ok(sure(published.tuning) && sure(published.test));
  assert.ok(models.every((model) => published.log_loss <= model.log_loss));
  assert.ok(Math.abs(overTeam.tuning.gain) < overTeam.tuning.error && sure(overTeam.test));
  assert.deepEqual(stages.map((stage) => [stage.name, sure(stage)]), [["early", true], ["later", false]]);
  const [close, strong] = [calibration[0], calibration.at(-1)];
  assert.ok(close.to === 0.55 && close.low < 0.5 && close.high > 0.5);
  assert.ok(strong.from === 0.7 && strong.high < strong.announced);
  assert.ok(teams.every((team) => team.players.length >= 5));
});

test("la phase suisse range chaque tour par bilan, puis dit qui passe", () => {
  const play = (day, side_1_team, side_2_team, winning_side) => ({ played_at: day, slot: 1, side_1_team, side_2_team, winning_side });
  const found = swiss([play(5, "A", "B", 2), play(1, "A", "B", 1), play(2, "C", "D", 2), play(3, "A", "D", 2), play(4, "B", "C", 1)]);
  assert.deepEqual(found.rounds.map((pools) => pools.map((pool) => [pool.record, pool.matches.length])), [[["0-0", 2]], [["1-0", 1], ["0-1", 1]], [["1-1", 1]]]);
  assert.deepEqual(found.through.map((line) => [line.team, line.won, line.lost]), [["D", 2, 0], ["B", 2, 1]]);
  assert.deepEqual(found.out.map((line) => [line.team, line.won, line.lost]), [["A", 1, 2], ["C", 0, 2]]);
});

test("chaque poule garde ses propres matchs, dans l'ordre", () => {
  const play = (code, day, side_1_team, side_2_team) => ({ page_title: `Match:ID ${code}`, tournament_name: "VALORANT Champions 2026", played_at: day, side_1_team, side_2_team, side_1_maps: 2, side_2_maps: 0, winning_side: 1 });
  const [pool] = phases([play("CHAMP26GrB 0001", 2, "C", "D"), play("CHAMP26GrA 0002", 3, "B", "A"), play("CHAMP26GrA 0001", 1, "A", "B")]);
  assert.deepEqual(pool.tables.map((table) => [table.name, table.matches.map((match) => match.played_at)]), [["Groupe A", [1, 3]], ["Groupe B", [2]]]);
});

test("les chiffres recopiés se lisent, une faute de frappe se signale", () => {
  assert.deepEqual(profile({ acs: "215", kd: "1,08", kast: "72 %", premiers: "30", morts: "", manches: "400" }), { mine: { acs: 215, kd: 1.08, kast: 72, fk: 7.5 }, wrong: [] });
  assert.deepEqual(profile({ acs: "abc", hs: "120", kd: "-1", premiers: "12", manches: "10" }), { mine: {}, wrong: ["acs", "kd", "hs", "premiers"] });
  // Sans les manches, un total ne se compare pas ; ce n'est pas une faute.
  assert.deepEqual(profile({ premiers: "12", morts: "3", manches: "0" }), { mine: {}, wrong: [] });
  assert.equal(median([3, null, 1, 2, 10]), 2.5);
  assert.equal(median([null]), null);
});

test("le pro le plus proche se juge sur toutes les statistiques saisies", () => {
  const players = [{ nom: "A", acs: 200, kd: 1.4 }, { nom: "B", acs: 210, kd: 1 }, { nom: "C", acs: 260, kd: 1.2 }, { nom: "Chine", acs: 201, kd: 1, adr: null }];
  // L'ACS seul donnerait A ; le K/D, à son échelle, l'écarte.
  assert.deepEqual(closest({ acs: 202, kd: 1 }, players.slice(0, 3)).map((player) => player.nom), ["B", "A", "C"]);
  // Un ADR que ces pros n'ont pas ne compte pas : il ne reste qu'un critère, trop peu.
  assert.deepEqual(closest({ acs: 202, adr: 140 }, players), []);
  // Un pro à qui manque un critère que les autres ont ne passe pas devant eux.
  const mixed = [...players.slice(0, 3).map((player) => ({ ...player, adr: 150 })), players[3]];
  assert.deepEqual(closest({ acs: 201, kd: 1, adr: 150 }, mixed).map((player) => player.nom), ["B", "A", "C"]);
  assert.deepEqual(closest({ acs: 202 }, players), []);
});

// Une partie inventée, à la forme que décrit la spécification OpenAPI de HenrikDev.
const who = (id) => ({ puuid: id, name: id, tag: "0", team: id === "moi" || id === "ami" ? "Red" : "Blue" });
const kill = (round, time, killer, victim, ...assistants) => ({ round, time_in_round_in_ms: time, killer: who(killer), victim: who(victim), assistants: assistants.map(who) });
let matchId = 0;
const ranked = (agent = "Jett", map = "Haven", queue = "competitive", started_at = "2026-03-02T20:00:00Z", short = "e11a1") => ({
  metadata: { match_id: String(matchId += 1), started_at, season: { short }, is_completed: true, map: { name: map }, queue: { id: queue, name: "" } },
  players: [{ puuid: "moi", team_id: "Red", agent: { name: agent }, stats: { score: 1000, kills: 2, deaths: 3, headshots: 1, bodyshots: 3, legshots: 0, damage: { dealt: 500 } } }],
  rounds: [0, 1, 2, 3, 4, 5].map((id) => ({ id, result: id === 5 ? "Surrendered" : "Elimination" })),
  kills: [
    kill(0, 9000, "ennemi", "ami"), kill(0, 5000, "moi", "ennemi"),
    // Vengé en deux secondes, puis mort sans rien : seule la première manche compte.
    kill(1, 1000, "ennemi", "moi"), kill(1, 3000, "ami", "ennemi"),
    kill(2, 1000, "ennemi", "moi"), kill(2, 9000, "ami", "ennemi"),
    // Un tir ami n'est ni une entrée ni un kill utile, et le tireur survit.
    kill(3, 1000, "moi", "ami"), kill(3, 2000, "autre", "moi"),
    kill(4, 1000, "ami", "ennemi", "moi"),
  ],
});

test("une partie se réduit aux statistiques des pros", () => {
  const line = summarize(ranked(), "moi");
  assert.deepEqual([line.rounds, line.kast, line.first, line.fallen], [5, 3, 1, 3]);
  assert.equal(summarize(ranked(), "absent"), null);
  assert.equal(summarize({ ...ranked(), metadata: { ...ranked().metadata, is_completed: false } }, "moi"), null);
  const lines = [line, summarize(ranked("Sova"), "moi")];
  assert.deepEqual(gather(lines), { matches: 2, values: { acs: "200.0", kd: "0.67", adr: "100.0", kast: "60.0", hs: "25.0", premiers: "2", morts: "6", manches: "10" } });
  assert.equal(gather(lines, { agent: "Sova" }).matches, 1);
  assert.equal(gather(lines, { agent: "Sova", map: "Split" }), null);
  // Ce que l'import écrit, le formulaire sait le lire.
  assert.deepEqual(profile(gather(lines).values).wrong, []);
});

test("seules les parties classées du compte comptent", async () => {
  for (const queue of ["unrated", "swiftplay", "deathmatch", "hurm", "spikerush", "premier", "", undefined]) {
    const match = ranked("Jett", "Haven", queue ?? null);
    assert.equal(summarize(match, "moi"), null, String(queue));
  }
  assert.equal(summarize({ ...ranked(), metadata: { is_completed: true, map: { name: "Haven" } } }, "moi"), null);
  // Même si l'API en glissait une dans sa réponse, elle ne serait pas comptée.
  const urls = [];
  const { lines } = await readMatches({ name: "a", tag: "b", key: "c", limit: 1 }, { fetcher: async (url) => {
    urls.push(url);
    return { ok: true, json: async () => ({ data: url.includes("/account/") ? { puuid: "moi", region: "eu" } : [ranked(), ranked("Jett", "Haven", "deathmatch")] }) };
  } });
  assert.equal(lines.length, 1);
  assert.equal(new URL(urls[1]).searchParams.get("mode"), "competitive");
});

test("un Riot ID se lit avec ses espaces, et rien d'autre ne passe", () => {
  assert.deepEqual(riotId(" Mon Pseudo #EUW "), { name: "Mon Pseudo", tag: "EUW" });
  for (const text of ["", "pseudo", "a#b#c", "#EUW", undefined]) assert.equal(riotId(text), null);
});

// Un faux serveur : `answer` donne la page demandée, ou un code de refus.
const server = (answer, calls = []) => async (url, options) => {
  calls.push([url, options.headers.Authorization]);
  if (url.includes("/account/")) return { ok: true, json: async () => ({ data: { puuid: "moi", region: "eu" } }) };
  const page = answer(Number(new URL(url).searchParams.get("start")) / 10);
  return typeof page === "number" ? { ok: false, status: page, headers: new Headers({ "RateLimit-Reset": "12" }) } : { ok: true, json: async () => ({ data: page }) };
};
const history = (size) => { const all = Array.from({ length: size }, () => ranked()); return (page) => all.slice(10 * page, 10 * page + 10); };
const asked = { name: "a/b", tag: "x", key: "secret" };

test("l'import lit tout l'historique, ou s'arrête au nombre demandé", async () => {
  const calls = [];
  const all = await readMatches(asked, { fetcher: server(history(47), calls) });
  assert.deepEqual([all.lines.length, all.ended], [47, "end"]);
  assert.ok(calls[0][0].endsWith("/v2/account/a%2Fb/x"));
  assert.ok(calls.every(([url, key]) => key === "secret" && !url.includes("secret")));
  const some = await readMatches({ ...asked, limit: 30 }, { fetcher: server(history(47)) });
  assert.deepEqual([some.lines.length, some.ended], [30, "limit"]);
  // Une page incomplète n'est pas la fin ; une partie revenue ne compte qu'une fois.
  const pages = [history(7)(0), history(10)(0)];
  pages[1][0] = pages[0][6];
  assert.equal((await readMatches(asked, { fetcher: server((page) => pages[page] ?? []) })).lines.length, 16);
  // Un serveur qui ignore `start` ne fait pas tourner la lecture sans fin.
  const same = history(10)(0);
  assert.equal((await readMatches(asked, { fetcher: server(() => same) })).lines.length, 10);
});

test("l'import attend le quota, et garde ce qu'il a lu si la suite manque", async () => {
  const pages = history(20);
  let refused = 0;
  const waits = [];
  const wait = async (seconds) => { waits.push(seconds); };
  const patient = await readMatches(asked, { wait, fetcher: server((page) => page === 1 && !refused++ ? 429 : pages(page)) });
  assert.deepEqual([patient.lines.length, patient.ended, waits], [20, "end", [12]]);
  const failed = await readMatches(asked, { wait, fetcher: server((page) => page ? 500 : pages(0)) });
  assert.deepEqual([failed.lines.length, failed.ended], [10, "failed"]);
  await assert.rejects(readMatches(asked, { fetcher: server(() => 401) }), { status: 401 });
  // Trois refus de suite : on n'insiste pas.
  await assert.rejects(readMatches(asked, { wait, fetcher: server(() => 429) }), { status: 429 });
  const reading = new AbortController();
  const stopped = await readMatches(asked, { signal: reading.signal, progress: () => reading.abort(), fetcher: server(pages) });
  assert.deepEqual([stopped.lines.length, stopped.ended], [10, "stopped"]);
});

test("les parties se rangent par année et par acte", () => {
  const lines = [["2026-06-02T20:00:00Z", "e11a3"], ["2026-03-02T20:00:00Z", "e11a1"], ["2025-06-02T20:00:00Z", "e10a3"], ["2025-06-03T20:00:00Z", "e10a3"], ["illisible", null]]
    .map(([at, act]) => summarize(ranked("Jett", "Haven", "competitive", at, act), "moi"));
  const found = periods(lines);
  assert.deepEqual(found.filter((period) => period.kind === "year").map((period) => [period.name, period.matches]), [["2026", 2], ["2025", 2]]);
  assert.deepEqual(found.filter((period) => period.kind === "act").map((period) => [period.name, period.matches]), [["e11a3", 1], ["e11a1", 1], ["e10a3", 2]]);
  // Chaque choix proposé compte exactement les parties annoncées ; sans choix, toutes comptent.
  for (const period of found) assert.equal(gather(lines, { period: period.id }).matches, period.matches);
  assert.equal(gather(lines).matches, 5);
  assert.equal(gather(lines, { period: "annee-2024" }), null);
});

test("un acte porte le nom que lui donne le jeu", () => {
  assert.deepEqual(["e11a6", "E10A1", "e9a3"].map(actName).map(({ version, season, act }) => [version ?? season, act]), [["V26", "VI"], ["V25", "I"], [9, "III"]]);
  for (const code of ["", null, "e11", "e11a7", "v26a1"]) assert.equal(actName(code), null);
});

// Une clé cherchée dans des données doit rester la même dans les deux langues.
test("aucune valeur traduite ne sert de clé", () => {
  const code = files.map((name) => readFileSync(new URL(`../../site/js/${name}`, import.meta.url), "utf8")).join("\n");
  assert.deepEqual(code.match(/[!=]==? t\(|\bsheet\(t\(|\.(?:get|has|includes)\(t\(/g) ?? [], []);
});
