// Tout ce que la recherche connaît : joueurs, équipes, agents, cartes, armes, tournois.

import { SERIES, SHEETS, WEAPONS } from "./conditions.js";
import { records } from "./db.js";
import { t } from "./i18n.js";
import { images, params, REGIONS, shortName, teams, to } from "./state.js";
import { fold, understand } from "./words.js";

let ready;
export const lexicon = () => { ready ??= build(); return ready; };

async function build() {
  const [players, grid, sides, events] = await Promise.all([
    records("SELECT player, arg_max(player_name, played_at) AS nom, arg_max(team, played_at) AS equipe, mode(agent) AS agent FROM fct_player_map GROUP BY 1 ORDER BY count(*) DESC"),
    records("SELECT player_name, last_team, main_agent FROM agg_player_survival ORDER BY rounds_played DESC"),
    records("SELECT team FROM (SELECT unnest([side_1_team, side_2_team]) AS team FROM fct_series) WHERE team IS NOT NULL GROUP BY 1 ORDER BY count(*) DESC"),
    records("SELECT tournament_name, count(*) AS matchs FROM fct_series GROUP BY 1 ORDER BY max(played_at) DESC"),
  ]);
  const known = new Set(players.flatMap((row) => [fold(row.nom), fold(row.player)]));
  const team = (name) => ({ kind: "equipe", value: name, name, note: REGIONS[teams.get(name)?.region] ?? "", team: name, also: [teams.get(name)?.short_name] });
  return [
    ...sides.map((row) => ({ ...team(row.team), href: () => to("equipe", row.team) })),
    ...players.map((row) => ({ kind: "joueur", value: row.player, name: row.nom, also: [row.player], note: row.equipe, agent: row.agent, href: () => to("joueur", row.player) })),
    ...Object.entries(images.agents).map(([name, agent]) => ({ kind: "agent", value: name, name, note: t(agent.role), agent: name, href: () => to("joueurs", null, { agent: name }) })),
    ...Object.entries(images.maps).map(([name, map]) => ({ kind: "carte", value: name, name, note: t("Carte"), image: map.splash, href: () => to("carte", name) })),
    ...events.map((row) => ({ kind: "tournoi", value: row.tournament_name, name: shortName(row.tournament_name), also: [row.tournament_name], note: t`${row.matchs} matchs`, href: () => to("tournoi", row.tournament_name) })),
    ...Object.entries(images.weapons).map(([value, weapon]) => ({ kind: "arme", value, name: weapon.name, note: t(weapon.category), image: weapon.icon, gun: true, href: () => to("armes", null, { recherche: weapon.name }) })),
    ...Object.entries(REGIONS).map(([value, name]) => ({ kind: "region", value, name, also: value === "china" ? [t("Chine"), "CN"] : value === "americas" ? ["America", "Amérique", "NA"] : [], note: t("Région"), href: () => to("equipes", null, { region: value }) })),
    ...[...new Set(Object.values(images.agents).map((agent) => agent.role))].map((name) => ({ kind: "role", value: name, name: t(name), also: [name], note: t("Rôle"), href: () => to("joueurs", null, { role: name }) })),
    ...[...new Set(Object.values(images.weapons).map((weapon) => weapon.category))].map((name) => ({ kind: "categorie", value: name, name: t(name), also: [name], note: t("Catégorie d'arme"), href: () => to("armes", null, { categorie: name }) })),
    // Chez GRID, un joueur n'est connu que par son pseudo. `hidden` : déjà listé plus haut.
    ...grid.map((row) => ({ kind: "grid", value: row.player_name, name: row.player_name, note: row.last_team, agent: row.main_agent, hidden: known.has(fold(row.player_name)), href: () => to("armes", null, { recherche: row.player_name }) })),
    ...[...teams.keys()].filter((name) => !sides.some((row) => row.team === name)).map((name) => ({ ...team(name), href: () => to("armes", null, { recherche: name }) })),
  ].map((entry) => ({ ...entry, keys: [...new Set([entry.name, ...(entry.also ?? [])].map(fold).filter(Boolean))] }));
}

// Le texte de la page, lu avec les sortes de noms que sa table connaît.
// { sql, kinds, parts } ; sql vaut null quand la phrase ne désigne rien ici.
export async function asked(table) {
  const text = params.recherche?.trim();
  if (!text) return { sql: "TRUE", kinds: [], parts: [] };
  const groups = understand(text, (await lexicon()).filter((entry) => Object.hasOwn(table, entry.kind)));
  if (!groups) return { sql: null, kinds: [], parts: [] };
  const parts = groups.map((entries) => {
    const kinds = new Map();
    for (const entry of entries) kinds.set(entry.kind, [...(kinds.get(entry.kind) ?? []), entry.value]);
    return { kinds: [...kinds.keys()], sql: `(${[...kinds].map(([kind, values]) => table[kind](values)).join(" OR ")})` };
  });
  return { sql: parts.map((part) => part.sql).join(" AND "), kinds: parts.flatMap((part) => part.kinds), parts };
}

export { SERIES, SHEETS, WEAPONS };
