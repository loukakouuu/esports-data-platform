// Les statistiques d'un joueur, calculées d'une seule façon partout sur le site.

import { quote } from "./parameters.js";
import { params, where } from "./state.js";

export const METRICS = {
  acs: { label: "ACS", title: "Score de combat moyen par manche" },
  kd: { label: "K/D", title: "Kills par mort" },
  adr: { label: "ADR", title: "Dégâts moyens par manche" },
  kast: { label: "KAST", title: "Manches avec kill, assistance, survie ou échange", unit: " %" },
  hs: { label: "Têtes", title: "Tirs à la tête", unit: " %" },
  fk: { label: "PK/100", long: "Premiers kills", title: "Premiers kills pour 100 manches" },
  fd: { label: "PM/100", long: "Premières morts", title: "Premières morts pour 100 manches" },
  clutchs: { label: "Clutchs", title: "Clutchs gagnés, au sens de Liquipedia" },
};

const mean = (name) => `round(sum(${name} * rounds_played) / sum(rounds_played) FILTER (WHERE ${name} IS NOT NULL), 1)`;
export const RATES = `count(*) AS cartes, sum(rounds_played) AS manches, ${mean("acs")} AS acs, round(sum(kills) / nullif(sum(deaths), 0), 2) AS kd,
  ${mean("adr")} AS adr, ${mean("kast_pct")} AS kast, ${mean("headshot_pct")} AS hs,
  round(100 * sum(first_kills) / sum(rounds_played), 1) AS fk, round(100 * sum(first_deaths) / sum(rounds_played), 1) AS fd,
  round(100 * avg(won_map::INT), 1) AS victoires`;

// Sans seuil demandé, un quart du plus gros volume : assez pour écarter les passages éclair.
export function playersSql({ use = [], order = "acs", desc = true, limit = 100, extra = "TRUE", rank = false } = {}) {
  const minimum = params.manches ? String(Number(params.manches) || 0) : "(SELECT 0.25 * max(manches) FROM lignes)";
  const metric = order in METRICS || ["manches", "cartes", "victoires"].includes(order) ? order : "acs";
  return `WITH feuilles AS (SELECT * FROM fct_player_map WHERE ${where({ use })}),
  clutchs AS (SELECT manche.clutch_player AS player, count(*) AS clutchs FROM fct_round AS manche
    JOIN feuilles ON feuilles.map_key = manche.map_key AND feuilles.player = manche.clutch_player GROUP BY 1),
  lignes AS (SELECT player, arg_max(player_name, played_at) AS nom, arg_max(team, played_at) AS equipe, mode(agent) AS agent,
    list_slice(list(DISTINCT agent), 1, 3) AS agents, ${RATES} FROM feuilles GROUP BY player)
  SELECT lignes.* EXCLUDE (agents), coalesce(clutchs, 0) AS clutchs${rank ? `, ${Object.keys(METRICS).map((name) => `percent_rank() OVER (ORDER BY ${name} ${name === "fd" ? "DESC" : ""}) AS p_${name}`).join(", ")}` : ""}
  FROM lignes LEFT JOIN clutchs USING (player)
  WHERE manches >= ${minimum} AND ${extra} ORDER BY ${metric} ${desc ? "DESC" : "ASC"} NULLS LAST, nom LIMIT ${limit}`;
}
export const isPlayer = (id, alias = "") => `${alias}player = ${quote(id)}`;
