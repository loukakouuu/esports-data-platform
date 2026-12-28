// Les statistiques d'un joueur, calculées d'une seule façon partout sur le site.

import { t } from "./i18n.js";
import { quote } from "./parameters.js";
import { images, params, region, where } from "./state.js";

export const METRICS = {
  rating: { label: "Rating", title: t("Rating du projet : 1,00 est le joueur moyen du circuit"), digits: 2 },
  acs: { label: "ACS", title: t("Score de combat moyen par manche") },
  kd: { label: "K/D", title: t("Kills par mort"), digits: 2 },
  adr: { label: "ADR", title: t("Dégâts moyens par manche") },
  kast: { label: "KAST", title: t("Manches avec kill, assistance, survie ou échange"), unit: t(" %") },
  hs: { label: t("Têtes"), title: t("Tirs à la tête"), unit: t(" %") },
  fk: { label: t("PK/100"), long: t("Premiers kills"), title: t("Premiers kills pour 100 manches") },
  fd: { label: t("PM/100"), long: t("Premières morts"), title: t("Premières morts pour 100 manches") },
  clutchs: { label: t("Clutchs"), title: t("Clutchs gagnés, au sens de Liquipedia") },
};

const mean = (name, digits = 1) => `round(sum(${name} * rounds_played) / sum(rounds_played) FILTER (WHERE ${name} IS NOT NULL), ${digits})`;
// La ligue chinoise n'a ni dégâts, ni KAST, ni duels d'ouverture. Un taux qui couvrirait
// moins de la moitié des manches affichées passerait pour celui de la saison : on le tait.
const known = (name, value) => `CASE WHEN 2 * sum(rounds_played) FILTER (WHERE ${name} IS NOT NULL) >= sum(rounds_played) THEN ${value} END`;
const per100 = (name) => known(name, `round(100 * sum(${name}) / sum(rounds_played) FILTER (WHERE ${name} IS NOT NULL), 1)`);
export const RATES = `count(*) AS cartes, sum(rounds_played) AS manches, ${mean("rating", 2)} AS rating, bool_or(rating_estimated) AS estime, ${mean("acs")} AS acs, round(sum(kills) / nullif(sum(deaths), 0), 2) AS kd,
  ${known("adr", mean("adr"))} AS adr, ${known("kast_pct", mean("kast_pct"))} AS kast, ${known("headshot_pct", mean("headshot_pct"))} AS hs, ${per100("first_kills")} AS fk, ${per100("first_deaths")} AS fd,
  round(100 * avg(won_map::INT), 1) AS victoires`;

// Le rôle d'un joueur : celui de plus de la moitié de ses cartes, sinon il est polyvalent.
export const ROLES = ["Duelliste", "Initiateur", "Contrôleur", "Sentinelle"];
export const FLEX = "Polyvalent";
export function roleSql() {
  const share = (role) => `count(*) FILTER (WHERE agent IN (${Object.entries(images.agents).filter(([, agent]) => agent.role === role).map(([name]) => quote(name)).join(", ") || "''"}))`;
  return `CASE WHEN count(agent) = 0 THEN NULL ${ROLES.map((role) => `WHEN 2 * ${share(role)} > count(agent) THEN ${quote(role)}`).join(" ")} ELSE ${quote(FLEX)} END`;
}

// Sans seuil demandé, un quart du plus gros volume : assez pour écarter les passages éclair.
// `asked` filtre les feuilles, avant de compter ; `scope` précise la portée de `where`.
export function playersSql({ use = [], order = "rating", desc = true, limit = 100, asked = "TRUE", least = params.manches, scope = {}, rank = false } = {}) {
  const minimum = least !== undefined && least !== "" ? String(Number(least) || 0) : "(SELECT 0.25 * max(manches) FROM lignes)";
  const metric = order in METRICS || ["manches", "cartes", "victoires"].includes(order) ? order : "rating";
  return `WITH feuilles AS (SELECT * FROM fct_player_map WHERE ${where({ use, sheet: true, ...scope })} AND ${asked}),
  clutchs AS (SELECT manche.clutch_player AS player, count(*) AS clutchs FROM fct_round AS manche
    JOIN feuilles ON feuilles.map_key = manche.map_key AND feuilles.player = manche.clutch_player GROUP BY 1),
  lignes AS (SELECT player, arg_max(player_name, played_at) AS nom, arg_max(team, played_at) AS equipe, mode(agent) AS agent, ${roleSql()} AS role,
    list_slice(list(DISTINCT agent), 1, 3) AS agents, ${RATES} FROM feuilles GROUP BY player)
  SELECT lignes.* EXCLUDE (agents), CASE WHEN fk IS NOT NULL THEN coalesce(clutchs, 0) END AS clutchs${rank ? `, ${Object.keys(METRICS).map((name) => `percent_rank() OVER (ORDER BY ${name} ${name === "fd" ? "DESC" : ""} NULLS FIRST) AS p_${name}`).join(", ")}` : ""}
  FROM lignes LEFT JOIN clutchs USING (player)
  WHERE manches >= ${minimum} ORDER BY ${metric} ${desc ? "DESC" : "ASC"} NULLS LAST, nom LIMIT ${limit}`;
}
// Une ligne par équipe et par carte jouée, ligue chinoise comprise.
export const teamMaps = ({ use = [], scope = {}, asked = "TRUE" } = {}) => `SELECT * FROM (SELECT map_key, map_name, unnest([side_1_team, side_2_team]) AS team, unnest([1, 2]) = winning_side AS won_map FROM fct_map WHERE ${where({ use, ...scope })})
  WHERE team IS NOT NULL AND ${asked}${region() ? ` AND team IN (SELECT team FROM dim_team WHERE region = ${quote(region())})` : ""}`;

export const isPlayer = (id, alias = "") => `lower(${alias}player) = lower(${quote(id)})`;
