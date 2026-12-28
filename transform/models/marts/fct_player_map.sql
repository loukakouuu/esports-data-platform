-- La feuille de statistiques d'un joueur sur une carte.
--
-- Les taux par manche sont calculés ici une fois pour toutes : comparer des
-- kills bruts entre un 13-2 et un 13-15 n'a pas de sens.
--
-- Le Rating est celui du projet, pas celui de vlr.gg ni de HLTV, dont les formules
-- ne sont pas publiées. 1,00 est le joueur moyen de son circuit, sur la saison :
--
--   0,35 x kills par manche         / moyenne du circuit
-- + 0,15 x manches sans mourir      / moyenne du circuit
-- + 0,20 x ADR                      / moyenne du circuit
-- + 0,30 x KAST                     / moyenne du circuit
-- + 0,50 x (premiers kills - premières morts) par manche
--
-- Les poids sont un choix, pas une estimation. La formule est linéaire en taux par
-- manche : la moyenne des cartes, pondérée par les manches, est donc exactement le
-- Rating de la saison.

with players as (

    select * from {{ ref('stg_liquipedia__match_players') }}

),

maps as (

    select
        fct_map.map_key,
        fct_map.tournament_key,
        fct_map.tier_rank,
        year(tournaments.start_date) as season,
        coalesce(tournaments.series_name = 'Game Changers', false) as is_game_changers
    from {{ ref('fct_map') }} as fct_map
    left join {{ ref('dim_tournament') }} as tournaments
        on fct_map.tournament_key = tournaments.tournament_key

),

final as (

    select
        players.map_key || '#' || players.player as player_map_key,
        players.map_key,
        players.series_key,
        players.discipline,
        maps.tournament_key,
        maps.tier_rank,

        players.played_at,
        players.map_number,
        players.map_name,

        players.player,
        players.player_name,
        players.team,
        players.side,
        players.agent,
        players.won_map,
        players.rounds_played,

        players.acs,
        players.kills,
        players.deaths,
        players.assists,
        players.kast_pct,
        players.adr,
        players.headshot_pct,
        players.first_kills,
        players.first_deaths,

        players.kills - players.deaths as kill_diff,
        players.first_kills - players.first_deaths as first_kill_diff,
        players.kills / nullif(players.deaths, 0) as kd_ratio,
        players.kills / nullif(players.rounds_played, 0) as kills_per_round,
        players.first_kills / nullif(players.rounds_played, 0) as first_kills_per_round,

        round(
            0.35 * (players.kills / nullif(players.rounds_played, 0))
            / nullif(sum(players.kills) over circuit / sum(players.rounds_played) over circuit, 0)
            + 0.15 * (1 - players.deaths / nullif(players.rounds_played, 0))
            / nullif(1 - sum(players.deaths) over circuit / sum(players.rounds_played) over circuit, 0)
            + 0.20 * players.adr
            / nullif(
                sum(players.adr * players.rounds_played) over circuit
                / sum(players.rounds_played) over circuit, 0
            )
            + 0.30 * players.kast_pct
            / nullif(
                sum(players.kast_pct * players.rounds_played) over circuit
                / sum(players.rounds_played) over circuit, 0
            )
            + 0.50 * (players.first_kills - players.first_deaths)
            / nullif(players.rounds_played, 0),
            3
        ) as rating

    from players
    left join maps on players.map_key = maps.map_key
    window circuit as (
        partition by players.discipline, maps.season, maps.is_game_changers
    )

)

select * from final
