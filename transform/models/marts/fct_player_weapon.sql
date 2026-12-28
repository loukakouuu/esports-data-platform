-- Un joueur, une carte, une arme : kills, dégâts, coups au but.
--
-- Kills et dégâts viennent de deux listes que GRID tient séparément : une arme
-- peut blesser sans tuer, et le couteau tuer sans dégâts comptés. D'où l'union
-- des deux plutôt qu'une jointure qui en perdrait.
--
-- `hits` compte les coups au but, jamais les tirs manqués : ce n'est pas une
-- précision. Les compétences y figurent aussi, sous leur nom.

with sheets as (

    select * from {{ ref('stg_grid__player_rounds') }}

),

kills as (

    select
        map_key,
        player_id,
        round_number,
        entry ->> 'weaponName' as weapon,
        cast(entry ->> 'count' as integer) as kills,
        0 as damage,
        0 as hits
    from (select *, unnest(cast(weapon_kills as json[])) as entry from sheets)

),

damage as (

    select
        map_key,
        player_id,
        round_number,
        entry -> 'source' ->> 'name' as weapon,
        0 as kills,
        cast(entry ->> 'damageAmount' as integer) as damage,
        cast(entry ->> 'occurrenceCount' as integer) as hits
    from (select *, unnest(cast(damage_sources as json[])) as entry from sheets)

),

combined as (

    select
        map_key,
        player_id,
        weapon,
        cast(sum(kills) as integer) as kills,
        cast(sum(damage) as integer) as damage,
        cast(sum(hits) as integer) as hits,
        -- Les manches où l'arme a servi à quelque chose : le seul dénominateur
        -- honnête, l'achat de l'arme n'étant pas publié manche par manche.
        count(distinct round_number) as rounds_with_hit
    from (select * from kills union all select * from damage)
    group by map_key, player_id, weapon

),

players as (

    select
        map_key,
        player_id,
        any_value(series_id) as series_id,
        any_value(tournament_name) as tournament_name,
        any_value(scheduled_at) as scheduled_at,
        any_value(map_name) as map_name,
        any_value(player_name) as player_name,
        any_value(player_key) as player_key,
        any_value(team) as team
    from sheets
    group by map_key, player_id

)

select
    combined.map_key || '#' || combined.player_id || '#' || combined.weapon
        as player_weapon_key,
    combined.map_key,
    players.series_id,
    players.tournament_name,
    players.scheduled_at,
    year(players.scheduled_at) as season,
    players.map_name,
    combined.player_id,
    players.player_key,
    players.player_name,
    players.team,
    combined.weapon,
    combined.kills,
    combined.damage,
    combined.hits,
    combined.rounds_with_hit
from combined
inner join players
    on combined.map_key = players.map_key
    and combined.player_id = players.player_id
