// Les filtres qu'une requête peut nommer, et leur remplacement par des valeurs.

import { t } from "./i18n.js";

export const quote = (text) => `'${String(text).replaceAll("'", "''")}'`;
export const identifier = (text) => `"${String(text).replaceAll('"', '""')}"`;

// Les paramètres qu'une requête peut nommer. Un dashboard affiche les filtres que
// ses requêtes emploient, et eux seuls.
export const PARAMETERS = {
  annee: {
    label: t("Année"), all: t("Toutes"), number: true,
    sql: "SELECT DISTINCT season FROM fct_series WHERE season IS NOT NULL ORDER BY 1 DESC",
  },
  competition: {
    label: t("Compétition"), all: t("Toutes"),
    sql: "SELECT tournament_name FROM fct_series WHERE tournament_name IS NOT NULL GROUP BY 1 ORDER BY min(played_at)",
  },
  equipe: {
    label: t("Équipe"), all: t("Toutes"),
    sql: "SELECT DISTINCT team FROM fct_player_map WHERE team IS NOT NULL ORDER BY lower(team)",
  },
  agent: { label: "Agent", all: t("Tous"), sql: "SELECT DISTINCT agent FROM fct_player_map WHERE agent IS NOT NULL ORDER BY 1" },
  carte: { label: t("Carte"), all: t("Toutes"), sql: "SELECT DISTINCT map_name FROM fct_map WHERE map_name IS NOT NULL ORDER BY 1" },
  joueur: { label: t("Joueur"), search: true, sql: "SELECT DISTINCT player FROM fct_player_map ORDER BY lower(player)" },
  manches_min: { label: t("Manches minimum"), number: true, value: 500 },
};

export function parametersIn(sql) {
  return Object.keys(PARAMETERS).filter((name) => new RegExp(`\\$${name}\\b`).test(sql));
}

export function bind(sql, values) {
  return sql.replace(/\$([a-z_]+)\b/g, (match, name) => {
    if (!Object.hasOwn(PARAMETERS, name)) return match;
    const value = values[name] ?? PARAMETERS[name].value ?? null;
    if (value === null || value === "") return "NULL";
    if (PARAMETERS[name].number) return String(Number(value) || 0);
    return quote(value);
  });
}
