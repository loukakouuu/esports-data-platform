// Du nom reconnu dans une recherche à la condition SQL.

import { quote } from "./parameters.js";
import { images } from "./state.js";

const list = (values) => values.map(quote).join(", ");
const REGION_TEAMS = (values) => `(SELECT team FROM dim_team WHERE region IN (${list(values)}))`;
const byRole = (roles) => Object.entries(images.agents).filter(([, agent]) => roles.includes(agent.role)).map(([name]) => name);
const byCategory = (names) => Object.entries(images.weapons).filter(([, weapon]) => names.includes(weapon.category)).map(([name]) => name);

// Comment chaque sorte de nom se traduit en condition, selon la table lue.
export const SHEETS = {
  joueur: (values) => `player IN (${list(values)})`, equipe: (values) => `team IN (${list(values)})`, agent: (values) => `agent IN (${list(values)})`, carte: (values) => `map_name IN (${list(values)})`,
  tournoi: (values) => `tournament_name IN (${list(values)})`, region: (values) => `team IN ${REGION_TEAMS(values)}`, role: (values) => `agent IN (${list(byRole(values))})`,
};
export const SERIES = {
  equipe: (values) => `(side_1_team IN (${list(values)}) OR side_2_team IN (${list(values)}))`, tournoi: SHEETS.tournoi,
  carte: (values) => `series_key IN (SELECT series_key FROM fct_map WHERE map_name IN (${list(values)}))`,
  joueur: (values) => `series_key IN (SELECT series_key FROM fct_player_map WHERE player IN (${list(values)}))`,
  agent: (values) => `series_key IN (SELECT series_key FROM fct_player_map WHERE agent IN (${list(values)}))`,
  region: (values) => `(side_1_team IN ${REGION_TEAMS(values)} OR side_2_team IN ${REGION_TEAMS(values)})`,
};
export const WEAPONS = {
  arme: (values) => `weapon IN (${list(values)})`, categorie: (values) => `weapon IN (${list(byCategory(values))})`, grid: (values) => `player_name IN (${list(values)})`,
  equipe: (values) => `last_team IN (${list(values)})`, region: (values) => `last_team IN ${REGION_TEAMS(values)}`,
};
