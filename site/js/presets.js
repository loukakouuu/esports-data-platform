// Dashboards et requêtes livrés avec le site. Un dashboard n'est que des
// données : les mêmes que celles qu'un visiteur crée, copie ou partage.

// Sans choix de compétition, le bilan porte sur l'année choisie du circuit principal.
// Choisir une compétition prime, Game Changers compris.
const scope = (table) => `CASE WHEN $competition IS NULL THEN ${table}circuit = 'open' AND ($annee IS NULL OR ${table}season = $annee)\n        ELSE ${table}tournament_name = $competition END`;
const OPEN = scope("");
const TEAM = "($equipe IS NULL OR team = $equipe) AND ($agent IS NULL OR agent = $agent)";
const MAP = "($carte IS NULL OR map_name = $carte)";

export const DASHBOARDS = [
  {
    id: "saison", titre: "Vue d'ensemble", resume: "VCT, Masters, Champions et Esports World Cup, hors ligue chinoise.", valeurs: { annee: "2026" },
    widgets: [
      { titre: "Rencontres", type: "stat", y: "rencontres", largeur: 3, sql: `SELECT count(*) AS rencontres FROM fct_series\nWHERE ${OPEN}` },
      { titre: "Cartes jouées", type: "stat", y: "cartes", largeur: 3, sql: `SELECT count(*) AS cartes FROM fct_map\nWHERE ${OPEN}` },
      { titre: "Manches gagnées après le premier kill", type: "stat", y: "part", unite: " %", largeur: 3, sql: `SELECT round(100 * avg(first_kill_converted::INT), 1) AS part\nFROM fct_round\nWHERE ${OPEN}` },
      { titre: "Manches gagnées en attaque", type: "stat", y: "part", unite: " %", largeur: 3, sql: `SELECT round(100 * avg((winning_role = 'atk')::INT), 1) AS part\nFROM fct_round\nWHERE ${OPEN}` },
      { titre: "Manches gagnées en attaque, par carte", type: "bar", x: "carte", y: "attaque", unite: " %", largeur: 6, sql: `SELECT map_name AS carte,\n    round(100 * avg((winning_role = 'atk')::INT), 1) AS attaque,\n    count(*) AS manches\nFROM fct_round\nWHERE ${OPEN}\nGROUP BY carte HAVING count(*) >= 100\nORDER BY attaque DESC` },
      { titre: "Comment finissent les manches", type: "bar", x: "issue", y: "part", unite: " %", largeur: 6, sql: `SELECT CASE outcome\n        WHEN 'Enemy eliminated' THEN 'Équipe éliminée'\n        WHEN 'Spike detonated' THEN 'Spike explosé'\n        WHEN 'Spike defused' THEN 'Spike désamorcé'\n        WHEN 'Timer expired' THEN 'Temps écoulé'\n    END AS issue,\n    round(100 * count(*) / sum(count(*)) OVER (), 1) AS part\nFROM fct_round\nWHERE ${OPEN} AND outcome IS NOT NULL\nGROUP BY issue ORDER BY part DESC` },
      { titre: "Premier kill converti, selon le numéro de manche", type: "line", x: "manche", y: "conversion", unite: " %", largeur: 12, note: "Les manches 1 et 13 se jouent au pistolet.", sql: `SELECT round_number AS manche,\n    round(100 * avg(first_kill_converted::INT), 1) AS conversion,\n    count(*) AS manches\nFROM fct_round\nWHERE ${OPEN} AND round_number <= 24\nGROUP BY manche ORDER BY manche` },
    ],
  },
  {
    id: "joueurs", titre: "Joueurs", resume: "ACS, duels d'ouverture, premières morts et clutchs.", valeurs: { annee: "2026" },
    widgets: [
      { titre: "Meilleurs ACS", type: "bar", x: "joueur", y: "acs", largeur: 6, sql: `SELECT any_value(player_name) AS joueur,\n    round(sum(acs * rounds_played) / sum(rounds_played), 1) AS acs,\n    sum(rounds_played) AS manches\nFROM fct_player_map\nWHERE ${OPEN} AND ${TEAM}\nGROUP BY player HAVING sum(rounds_played) >= $manches_min\nORDER BY acs DESC LIMIT 12` },
      { titre: "Premières morts pour 100 manches", type: "bar", x: "joueur", y: "premieres_morts", largeur: 6, sql: `SELECT any_value(player_name) AS joueur,\n    round(100 * sum(first_deaths) / sum(rounds_played), 1) AS premieres_morts,\n    sum(first_deaths) AS total\nFROM fct_player_map\nWHERE ${OPEN} AND ${TEAM}\nGROUP BY player HAVING sum(rounds_played) >= $manches_min\nORDER BY premieres_morts DESC LIMIT 12` },
      { titre: "Prise de risque : premiers kills et premières morts", type: "scatter", x: "premieres_morts", y: "premiers_kills", serie: "joueur", largeur: 6, note: "Pour 100 manches. Plus haut : ouvre souvent. Plus à droite : tombe souvent le premier.", sql: `SELECT any_value(player_name) AS joueur,\n    round(100 * sum(first_deaths) / sum(rounds_played), 2) AS premieres_morts,\n    round(100 * sum(first_kills) / sum(rounds_played), 2) AS premiers_kills\nFROM fct_player_map\nWHERE ${OPEN} AND ${TEAM}\nGROUP BY player HAVING sum(rounds_played) >= $manches_min` },
      { titre: "Clutchs gagnés", type: "bar", x: "joueur", y: "clutchs", largeur: 6, note: "Au sens de Liquipedia, dont le seuil n'est pas documenté.", sql: `SELECT feuille.player_name AS joueur, count(*) AS clutchs\nFROM fct_round AS manche\nJOIN fct_player_map AS feuille\n    ON feuille.map_key = manche.map_key AND feuille.player = manche.clutch_player\nWHERE ${scope("manche.")}\n    AND ($equipe IS NULL OR feuille.team = $equipe)\n    AND ($agent IS NULL OR feuille.agent = $agent)\nGROUP BY joueur ORDER BY clutchs DESC, joueur LIMIT 12` },
      { titre: "Toutes les statistiques", type: "table", largeur: 12, sql: `SELECT any_value(player_name) AS joueur, arg_max(team, played_at) AS equipe,\n    mode(agent) AS agent, sum(rounds_played) AS manches,\n    round(sum(acs * rounds_played) / sum(rounds_played), 1) AS acs,\n    round(sum(adr * rounds_played) / sum(rounds_played), 1) AS adr,\n    round(sum(kills) / sum(deaths), 2) AS kd,\n    sum(first_kills) AS premiers_kills, sum(first_deaths) AS premieres_morts\nFROM fct_player_map\nWHERE ${OPEN} AND ${TEAM}\nGROUP BY player HAVING sum(rounds_played) >= $manches_min\nORDER BY acs DESC` },
    ],
  },
  {
    id: "fiche", titre: "Fiche joueur", resume: "La saison d'un joueur, compétition par compétition.", valeurs: { joueur: "Mada", annee: "2026" },
    widgets: [
      { titre: "ACS", type: "stat", y: "acs", largeur: 3, sql: "SELECT round(sum(acs * rounds_played) / sum(rounds_played), 1) AS acs\nFROM fct_player_map WHERE player = $joueur AND ($annee IS NULL OR season = $annee)" },
      { titre: "Kills par mort", type: "stat", y: "kd", largeur: 3, sql: "SELECT round(sum(kills) / sum(deaths), 2) AS kd\nFROM fct_player_map WHERE player = $joueur AND ($annee IS NULL OR season = $annee)" },
      { titre: "Duels d'ouverture gagnés", type: "stat", y: "part", unite: " %", largeur: 3, sql: "SELECT round(100 * sum(first_kills) / sum(first_kills + first_deaths), 1) AS part\nFROM fct_player_map WHERE player = $joueur AND ($annee IS NULL OR season = $annee)" },
      { titre: "Cartes gagnées", type: "stat", y: "part", unite: " %", largeur: 3, sql: "SELECT round(100 * avg(won_map::INT), 1) AS part\nFROM fct_player_map WHERE player = $joueur AND ($annee IS NULL OR season = $annee)" },
      { titre: "ACS par compétition, dans l'ordre de la saison", type: "bar", x: "competition", y: "acs", largeur: 12, sql: "SELECT regexp_replace(replace(tournament_name, 'Esports World Cup', 'EWC'),\n        '^(VCT [0-9]+: |VALORANT )', '') AS competition,\n    round(sum(acs * rounds_played) / sum(rounds_played), 1) AS acs,\n    count(*) AS cartes\nFROM fct_player_map WHERE player = $joueur AND ($annee IS NULL OR season = $annee)\nGROUP BY competition ORDER BY min(played_at)" },
      { titre: "Cartes jouées par agent", type: "bar", x: "agent", y: "cartes", largeur: 6, sql: "SELECT agent, count(*) AS cartes\nFROM fct_player_map WHERE player = $joueur AND ($annee IS NULL OR season = $annee)\nGROUP BY agent ORDER BY cartes DESC, agent" },
      { titre: "ACS par carte", type: "bar", x: "carte", y: "acs", largeur: 6, sql: "SELECT map_name AS carte,\n    round(sum(acs * rounds_played) / sum(rounds_played), 1) AS acs,\n    count(*) AS jouees\nFROM fct_player_map WHERE player = $joueur AND ($annee IS NULL OR season = $annee)\nGROUP BY carte ORDER BY acs DESC" },
      { titre: "Ses dernières cartes", type: "table", largeur: 12, sql: "SELECT played_at::DATE AS jour, tournament_name AS competition, map_name AS carte,\n    agent, won_map AS gagnee, kills, deaths, assists, acs, first_kills, first_deaths\nFROM fct_player_map WHERE player = $joueur AND ($annee IS NULL OR season = $annee)\nORDER BY played_at DESC, map_number DESC LIMIT 30" },
    ],
  },
  {
    id: "equipes", titre: "Équipes", resume: "Victoires, force par carte et choix au veto.", valeurs: { annee: "2026" },
    widgets: [
      { titre: "Cartes gagnées, à partir de 20 jouées", type: "bar", x: "equipe", y: "victoires", unite: " %", largeur: 6, sql: `WITH feuilles AS (\n    SELECT DISTINCT map_key, team, won_map FROM fct_player_map\n    WHERE ${OPEN} AND ${MAP}\n)\nSELECT team AS equipe, round(100 * avg(won_map::INT), 1) AS victoires, count(*) AS cartes\nFROM feuilles GROUP BY equipe\nHAVING count(*) >= CASE WHEN $competition IS NULL AND $carte IS NULL THEN 20 ELSE 1 END\nORDER BY victoires DESC, cartes DESC LIMIT 15` },
      { titre: "Premiers kills convertis en manche", type: "bar", x: "equipe", y: "conversion", unite: " %", largeur: 6, sql: `SELECT CASE manche.first_kill_side WHEN 1 THEN carte.side_1_team ELSE carte.side_2_team END AS equipe,\n    round(100 * avg(manche.first_kill_converted::INT), 1) AS conversion,\n    count(*) AS premiers_kills\nFROM fct_round AS manche JOIN fct_map AS carte USING (map_key)\nWHERE ${scope("manche.")}\n    AND manche.first_kill_side IS NOT NULL\n    AND ($carte IS NULL OR manche.map_name = $carte)\nGROUP BY equipe\nHAVING count(*) >= CASE WHEN $competition IS NULL AND $carte IS NULL THEN 200 ELSE 1 END\nORDER BY conversion DESC LIMIT 15` },
      { titre: "Cartes gagnées, par équipe et par carte", type: "heatmap", x: "carte", y: "victoires", serie: "equipe", unite: " %", largeur: 12, note: "Les 15 équipes qui ont le plus joué ; cases à partir de 3 cartes jouées.", sql: `WITH feuilles AS (\n    SELECT DISTINCT map_key, map_name, team, won_map FROM fct_player_map\n    WHERE ${OPEN}\n),\ngrandes AS (\n    SELECT team FROM feuilles GROUP BY team ORDER BY count(*) DESC, team LIMIT 15\n)\nSELECT team AS equipe, map_name AS carte,\n    round(100 * avg(won_map::INT)) AS victoires, count(*) AS jouees\nFROM feuilles WHERE team IN (FROM grandes)\nGROUP BY equipe, carte HAVING count(*) >= 3\nORDER BY equipe, carte` },
      { titre: "Cartes les plus choisies et interdites", type: "column", x: "carte", y: "fois", serie: "action", largeur: 12, sql: `SELECT map_name AS carte,\n    CASE action WHEN 'pick' THEN 'choisie' ELSE 'interdite' END AS action,\n    count(*) AS fois\nFROM fct_veto\nWHERE ${OPEN} AND action IN ('pick', 'ban')\nGROUP BY 1, 2 ORDER BY sum(count(*)) OVER (PARTITION BY map_name) DESC, 1, 2` },
    ],
  },
  {
    id: "agents", titre: "Agents et cartes", resume: "Qui est joué, où, et avec quel résultat.", valeurs: { annee: "2026" },
    widgets: [
      { titre: "Présence des agents", type: "bar", x: "agent", y: "presence", unite: " %", largeur: 6, note: "Part des compositions d'équipe où l'agent figure.", sql: `SELECT agent,\n    round(100 * count(*) / (SELECT 2 * count(DISTINCT map_key) FROM fct_player_map WHERE ${OPEN} AND ${MAP}), 1) AS presence\nFROM fct_player_map\nWHERE ${OPEN} AND ${MAP}\nGROUP BY agent ORDER BY presence DESC LIMIT 15` },
      { titre: "Cartes gagnées avec l'agent", type: "bar", x: "agent", y: "victoires", unite: " %", largeur: 6, note: "Agents joués au moins 50 fois.", sql: `SELECT agent, round(100 * avg(won_map::INT), 1) AS victoires, count(*) AS fois\nFROM fct_player_map\nWHERE ${OPEN} AND ${MAP}\nGROUP BY agent HAVING count(*) >= 50\nORDER BY victoires DESC LIMIT 15` },
      { titre: "Présence des agents, carte par carte", type: "heatmap", x: "carte", y: "presence", serie: "agent", unite: " %", largeur: 12, sql: `WITH feuilles AS (SELECT * FROM fct_player_map WHERE ${OPEN}),\ncartes AS (SELECT map_name, 2 * count(DISTINCT map_key) AS equipes FROM feuilles GROUP BY 1),\nagents AS (SELECT agent, count(*) AS total FROM feuilles GROUP BY 1 ORDER BY 2 DESC LIMIT 18)\nSELECT agent, map_name AS carte, round(100 * count(*) / any_value(equipes), 1) AS presence\nFROM feuilles JOIN cartes USING (map_name) JOIN agents USING (agent)\nGROUP BY agent, map_name\nORDER BY any_value(total) DESC, agent, carte` },
    ],
  },
  {
    id: "armes", titre: "Armes et survie", resume: "Sheriff, kills par arme et derniers survivants, d'après GRID.", valeurs: { annee: "2026" },
    widgets: [
      { titre: "Kills au Sheriff", type: "bar", x: "joueur", y: "kills", largeur: 6, sql: "SELECT player_name AS joueur, kills\nFROM agg_player_weapon WHERE ($annee IS NULL OR season = $annee) AND weapon = 'sheriff'\nORDER BY kills DESC LIMIT 12" },
      { titre: "Kills par manche où le Sheriff touche", type: "bar", x: "joueur", y: "rendement", largeur: 6, note: "À partir de 40 manches. Les tirs manqués ne sont pas publiés : ce n'est pas une précision.", sql: "SELECT player_name AS joueur, round(kills / rounds_with_hit, 2) AS rendement,\n    kills, rounds_with_hit\nFROM agg_player_weapon WHERE ($annee IS NULL OR season = $annee) AND weapon = 'sheriff' AND rounds_with_hit >= 40\nORDER BY rendement DESC, kills DESC LIMIT 12" },
      { titre: "Part des kills par arme", type: "bar", x: "arme", y: "part", unite: " %", largeur: 6, sql: "SELECT weapon AS arme, round(100 * sum(kills) / sum(sum(kills)) OVER (), 1) AS part\nFROM agg_player_weapon WHERE ($annee IS NULL OR season = $annee) GROUP BY arme HAVING sum(kills) > 0\nORDER BY part DESC LIMIT 12" },
      { titre: "Seul survivant de son équipe", type: "bar", x: "joueur", y: "fois", largeur: 6, sql: "SELECT player_name AS joueur, last_standing AS fois, last_standing_won AS gagnees\nFROM agg_player_survival WHERE ($annee IS NULL OR season = $annee) AND rounds_played >= $manches_min\nORDER BY fois DESC, joueur LIMIT 12" },
      { titre: "Survie et derniers survivants", type: "table", largeur: 12, sql: "SELECT player_name AS joueur, last_team AS equipe, rounds_played AS manches,\n    round(100 * rounds_survived / rounds_played, 1) AS survie_pct,\n    last_standing AS seul_survivant,\n    round(100 * last_standing / rounds_played, 1) AS pour_100_manches,\n    last_standing_won AS dont_gagnees\nFROM agg_player_survival WHERE ($annee IS NULL OR season = $annee) AND rounds_played >= $manches_min\nORDER BY survie_pct DESC" },
    ],
  },
];

export const EXAMPLES = [
  { titre: "Premières morts par agent", type: "bar", x: "agent", y: "pour_100_manches", sql: "SELECT agent,\n    round(100 * sum(first_deaths) / sum(rounds_played), 1) AS pour_100_manches,\n    count(*) AS cartes\nFROM fct_player_map\nGROUP BY agent\nHAVING count(*) >= 50\nORDER BY pour_100_manches DESC;" },
  { titre: "Plus grandes remontées", type: "table", sql: "-- L'équipe qui gagne la carte, et son plus gros retard en cours de route\nSELECT carte.played_at::DATE AS jour, carte.tournament_name AS competition,\n    carte.map_name AS carte, carte.winner_team AS vainqueur,\n    max(CASE carte.winning_side\n        WHEN 1 THEN side_2_score_before - side_1_score_before\n        ELSE side_1_score_before - side_2_score_before END) AS retard,\n    carte.side_1_rounds || '-' || carte.side_2_rounds AS score\nFROM fct_round AS manche JOIN fct_map AS carte USING (map_key)\nGROUP BY ALL\nORDER BY retard DESC, jour\nLIMIT 20;" },
  { titre: "Gagner sur sa carte choisie", type: "bar", x: "carte", y: "gagnee_par_celui_qui_choisit", unite: " %", sql: "SELECT map_name AS carte,\n    round(100 * avg((winner_team = picked_by)::INT), 1) AS gagnee_par_celui_qui_choisit,\n    count(*) AS cartes\nFROM fct_map\nWHERE picked_by IS NOT NULL AND winner_team IS NOT NULL\nGROUP BY map_name\nHAVING count(*) >= 20\nORDER BY 2 DESC;" },
  { titre: "Meilleur joueur à chaque arme", type: "table", sql: "SELECT weapon AS arme, player_name AS joueur, last_team AS equipe, kills\nFROM agg_player_weapon\nWHERE kills > 0\nQUALIFY row_number() OVER (PARTITION BY weapon ORDER BY kills DESC, player_name) = 1\nORDER BY kills DESC;" },
  { titre: "Durée moyenne d'une carte", type: "bar", x: "carte", y: "minutes", sql: "SELECT map_name AS carte, round(avg(duration_seconds) / 60, 1) AS minutes\nFROM fct_map\nWHERE duration_seconds IS NOT NULL\nGROUP BY carte\nORDER BY minutes DESC;" },
];
