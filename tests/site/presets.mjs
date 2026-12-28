// Rend à pytest les requêtes livrées avec le site, filtres remplacés.
import { SERIES, SHEETS, WEAPONS } from "../../site/js/conditions.js";
import { bind } from "../../site/js/parameters.js";
import { setContext, setParams, where } from "../../site/js/state.js";
import { METRICS, playersSql } from "../../site/js/stats.js";
import { DASHBOARDS, EXAMPLES } from "../../site/js/presets.js";

const filtered = { annee: "2026", agent: "Neon", competition: "VALORANT Champions 2026", carte: "Haven", equipe: "NRG" };
setContext({ season: 2026, images: { agents: { Neon: { role: "Duelliste" } }, weapons: { sheriff: { category: "Arme de poing" } } } });
setParams({ role: "Duelliste", carte: "Haven" });
const rankings = Object.keys(METRICS).map((name) => ({ nom: `classement / ${name}`, y: name, sql: playersSql({ use: ["role", "carte"], order: name, rank: true }) }));
// Ce que la recherche sait écrire, table par table, puis chaque région.
const NAMES = { joueur: "Marteen", equipe: "NRG", agent: "Neon", carte: "Haven", tournoi: "VALORANT Champions 2026", region: "emea", role: "Duelliste", arme: "sheriff", categorie: "Arme de poing", grid: "OXY" };
const searches = [[SHEETS, "fct_player_map"], [SERIES, "fct_series"], [WEAPONS, "agg_player_weapon"]].flatMap(([table, name]) =>
  Object.entries(table).map(([kind, condition]) => ({ nom: `recherche / ${name} / ${kind}`, sql: `SELECT 1 FROM ${name} WHERE ${condition([NAMES[kind]])} LIMIT 1` })));
setParams({});
const regions = ["americas", "emea", "pacific", "china", "gc"].flatMap((region) => {
  setParams({ region });
  return [["fct_player_map", true], ["fct_series", false], ["fct_map", false], ["fct_veto", false], ["fct_round", false]].map(([name, sheet]) => ({ nom: `région / ${region} / ${name}`, sql: `SELECT 1 FROM ${name} WHERE ${where({ sheet })} LIMIT 1` }));
});

const queries = [
  ...rankings, ...searches, ...regions,
  ...DASHBOARDS.flatMap((board) => board.widgets.flatMap((widget) => [
    { ...widget, nom: `${board.id} / ${widget.titre}`, sql: bind(widget.sql, board.valeurs ?? {}) },
    { ...widget, nom: `${board.id} / ${widget.titre} (filtré)`, filtre: true, sql: bind(widget.sql, { ...board.valeurs, ...filtered }) },
  ])),
  ...EXAMPLES.map((example) => ({ ...example, nom: `exemple / ${example.titre}` })),
];
process.stdout.write(JSON.stringify(queries));
