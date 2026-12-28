// Rend à pytest les requêtes livrées avec le site, filtres remplacés.
import { bind } from "../../site/js/parameters.js";
import { DASHBOARDS, EXAMPLES } from "../../site/js/presets.js";

const filtered = { competition: "VALORANT Champions 2026", carte: "Haven", equipe: "NRG" };
const queries = [
  ...DASHBOARDS.flatMap((board) => board.widgets.flatMap((widget) => [
    { ...widget, nom: `${board.id} / ${widget.titre}`, sql: bind(widget.sql, board.valeurs ?? {}) },
    { ...widget, nom: `${board.id} / ${widget.titre} (filtré)`, filtre: true, sql: bind(widget.sql, { ...board.valeurs, ...filtered }) },
  ])),
  ...EXAMPLES.map((example) => ({ ...example, nom: `exemple / ${example.titre}` })),
];
process.stdout.write(JSON.stringify(queries));
