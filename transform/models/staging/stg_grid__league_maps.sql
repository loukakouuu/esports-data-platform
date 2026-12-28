-- Les cartes de la ligue chinoise : le score, et sa part gagnée en attaque.
--
-- Rien d'autre n'en sort : ni feuille de joueur ni manche une à une.

with games as (

    select
        * exclude (document),
        unnest(cast(document -> 'games' as json[])) as game
    from {{ ref('stg_grid__league_series') }}

),

maps as (

    select
        *,
        series_key || '#' || (game ->> 'sequenceNumber') as map_key,
        cast(game ->> 'sequenceNumber' as integer) as map_number,
        -- Le premier nom de Summit chez GRID, comme dans `stg_grid__player_rounds`.
        replace(game -> 'map' ->> 'name', 'plummet', 'summit') as raw_name
    from games
    where cast(game ->> 'finished' as boolean)

),

sides as (

    -- Une manche a dix lignes, une par joueur : la dédoubler avant de compter.
    select distinct
        series_id, map_number, round_number, team_id, side, won_round
    from {{ ref('stg_grid__player_rounds') }}
    where tournament_name like 'VCT CN - %'

),

halves as (

    select
        series_id,
        map_number,
        team_id,
        count(*) filter (where won_round and side = 'attacker') as atk_rounds,
        count(*) filter (where won_round and side = 'defender') as def_rounds,
        arg_min(side, round_number) as starting_side
    from sides
    group by all

)

select
    maps.map_key,
    maps.series_key,
    maps.source_name,
    maps.discipline,
    maps.played_at,
    maps.map_number,
    upper(maps.raw_name[1]) || maps.raw_name[2:] as map_name,
    maps.side_1_team,
    maps.side_2_team,
    cast(maps.game -> 'teams' -> 0 ->> 'score' as integer) as side_1_rounds,
    cast(maps.game -> 'teams' -> 1 ->> 'score' as integer) as side_2_rounds,
    case first_side.starting_side when 'attacker' then 'atk' when 'defender' then 'def' end
        as side_1_starting_side,
    first_side.atk_rounds as side_1_atk_rounds,
    first_side.def_rounds as side_1_def_rounds,
    second_side.atk_rounds as side_2_atk_rounds,
    second_side.def_rounds as side_2_def_rounds
from maps
left join halves as first_side
    on maps.series_id = first_side.series_id
    and maps.map_number = first_side.map_number
    and (maps.game -> 'teams' -> 0 ->> 'id') = first_side.team_id
left join halves as second_side
    on maps.series_id = second_side.series_id
    and maps.map_number = second_side.map_number
    and (maps.game -> 'teams' -> 1 ->> 'id') = second_side.team_id
