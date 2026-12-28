// Rend à pytest les requêtes livrées avec le site, filtres remplacés.
import { bind } from "../../site/js/parameters.js";
import { setContext, setParams } from "../../site/js/state.js";
import { METRICS, playersSql } from "../../site/js/stats.js";
import { DASHBOARDS, EXAMPLES } from "../../site/js/presets.js";

const filtered = { annee: "2026", agent: "Neon", competition: "VALORANT Champions 2026", carte: "Haven", equipe: "NRG" };
setContext({ seasons: [{ season: 2026, open: 1 }], images: { agents: { Neon: { role: "Duelliste" } } } });
setParams({ role: "Duelliste", carte: "Haven" });
const rankings = Object.keys(METRICS).map((name) => ({ nom: `classement / ${name}`, y: name, sql: playersSql({ use: ["role", "carte"], order: name, rank: true }) }));

const queries = [
  ...rankings,
  ...DASHBOARDS.flatMap((board) => board.widgets.flatMap((widget) => [
    { ...widget, nom: `${board.id} / ${widget.titre}`, sql: bind(widget.sql, board.valeurs ?? {}) },
    { ...widget, nom: `${board.id} / ${widget.titre} (filtré)`, filtre: true, sql: bind(widget.sql, { ...board.valeurs, ...filtered }) },
  ])),
  ...EXAMPLES.map((example) => ({ ...example, nom: `exemple / ${example.titre}` })),
];
process.stdout.write(JSON.stringify(queries));
