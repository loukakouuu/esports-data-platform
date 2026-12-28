-- La saison d'un joueur Valorant : ses feuilles de carte, additionnées.
--
-- Les taux se recalculent depuis les totaux plutôt qu'en moyennant ceux des
-- cartes : un 13-2 ne doit pas peser autant qu'une prolongation. L'ACS et l'ADR,
-- déjà des moyennes par manche, sont pondérés par les manches jouées.
--
-- Les Game Changers forment un circuit à part : les mêler au circuit ouvert
-- comparerait des joueurs qui n'ont pas affronté les mêmes adversaires.

with player_maps as (

    select
        sheets.*,
        year(tournaments.start_date) as season,
        case
            when tournaments.series_name = 'Game Changers' then 'game_changers'
            else 'open'
        end as circuit
    from {{ ref('fct_player_map') }} as sheets
    inner join {{ ref('dim_tournament') }} as tournaments
        on sheets.tournament_key = tournaments.tournament_key
    where tournaments.start_date is not null

),

clutches as (

    select map_key, clutch_player as player, count(*) as clutches_won
    from {{ ref('fct_round') }}
    where clutch_player is not null
    group by map_key, clutch_player

),

totals as (

    select
        player_maps.discipline,
        player_maps.season,
        player_maps.circuit,
        player_maps.tier_rank,
        player_maps.player,

        arg_max(player_maps.player_name, player_maps.played_at) as player_name,
        -- La dernière équipe connue : un joueur peut en changer dans l'année.
        arg_max(player_maps.team, player_maps.played_at) as last_team,
        mode(player_maps.agent) as main_agent,

        count(*) as maps_played,
        cast(sum(player_maps.rounds_played) as integer) as rounds_played,
        cast(sum(player_maps.kills) as integer) as kills,
        cast(sum(player_maps.deaths) as integer) as deaths,
        cast(sum(player_maps.assists) as integer) as assists,
        cast(sum(player_maps.first_kills) as integer) as first_kills,
        cast(sum(player_maps.first_deaths) as integer) as first_deaths,
        cast(coalesce(sum(clutches.clutches_won), 0) as integer) as clutches_won,

        -- Une feuille chinoise n'a ni ADR ni duels d'ouverture : chaque taux ne se
        -- rapporte qu'aux manches où son compte est connu.
        cast(coalesce(sum(player_maps.rounds_played) filter (
            where player_maps.first_deaths is not null
        ), 0) as integer) as rounds_with_openings,
        sum(player_maps.deaths) filter (
            where player_maps.first_deaths is not null
        ) as deaths_with_openings,

        sum(player_maps.acs * player_maps.rounds_played)
            / nullif(sum(player_maps.rounds_played) filter (
                where player_maps.acs is not null
            ), 0) as acs,
        sum(player_maps.adr * player_maps.rounds_played)
            / nullif(sum(player_maps.rounds_played) filter (
                where player_maps.adr is not null
            ), 0) as adr,

        -- Un duelliste entre le premier : ses premières morts font partie du
        -- rôle. Cette part permet de ne pas le comparer à un contrôleur.
        coalesce(sum(player_maps.rounds_played) filter (
            where player_maps.agent in (
                'Iso', 'Jett', 'Neon', 'Phoenix', 'Raze', 'Reyna', 'Waylay', 'Yoru'
            )
        ), 0) / nullif(sum(player_maps.rounds_played), 0) as duelist_share

    from player_maps
    left join clutches
        on player_maps.map_key = clutches.map_key
        and player_maps.player = clutches.player
    group by all

),

final as (

    select
        * exclude (deaths_with_openings),
        kills / nullif(deaths, 0) as kd_ratio,
        first_deaths / nullif(rounds_with_openings, 0) as first_death_rate,
        first_kills / nullif(rounds_with_openings, 0) as first_kill_rate,
        first_kills / nullif(first_kills + first_deaths, 0) as opening_duel_win_rate,
        deaths / nullif(rounds_played, 0) as deaths_per_round,
        -- Parmi ses morts, combien ont ouvert la manche. La source ne donne pas
        -- l'ordre des morts suivantes : c'est ce qui s'approche le plus de
        -- « meurt tôt » ou « meurt tard ».
        first_deaths / nullif(deaths_with_openings, 0) as first_death_share,
        clutches_won / nullif(rounds_with_openings, 0) as clutch_rate
    from totals

)

select * from final
