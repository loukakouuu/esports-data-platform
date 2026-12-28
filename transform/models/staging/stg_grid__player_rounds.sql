-- Un joueur sur une manche, tel que GRID le décrit : kills, survie, armes.
--
-- Le nom du joueur et celui de l'équipe ne figurent qu'au niveau de la carte ;
-- la manche ne porte que des identifiants. On les rapproche ici.

{{ config(materialized='table') }}

with series as (

    select
        states.series_id,
        states.document,
        listing.tournament_name,
        listing.scheduled_at
    from {{ source('raw', 'grid_series_states') }} as states
    inner join {{ source('raw', 'grid_series') }} as listing
        on states.series_id = listing.series_id
    where states.status = 'finished'

),

games as (

    select
        series_id,
        tournament_name,
        scheduled_at,
        unnest(cast(document -> 'games' as json[])) as game
    from series

),

rosters as (

    select
        series_id,
        cast(game ->> 'sequenceNumber' as integer) as map_number,
        team ->> 'id' as team_id,
        team ->> 'name' as team,
        unnest(cast(team -> 'players' as json[])) as player
    from (
        select series_id, game, unnest(cast(game -> 'teams' as json[])) as team from games
    )

),

segments as (

    select
        series_id,
        tournament_name,
        scheduled_at,
        cast(game ->> 'sequenceNumber' as integer) as map_number,
        -- Summit s'appelait « plummet » chez GRID ses dix premiers jours : cinq cartes
        -- communes avec Liquipedia, même match et même score, le confirment.
        replace(game -> 'map' ->> 'name', 'plummet', 'summit') as map_name,
        unnest(cast(game -> 'segments' as json[])) as segment
    from games

),

sides as (

    select
        * exclude (segment),
        cast(segment ->> 'sequenceNumber' as integer) as round_number,
        unnest(cast(segment -> 'teams' as json[])) as team
    from segments
    where (segment ->> 'type') = 'round' and cast(segment ->> 'finished' as boolean)

),

players as (

    select
        * exclude (team),
        team ->> 'id' as team_id,
        cast(team ->> 'won' as boolean) as won_round,
        team ->> 'side' as side,
        unnest(cast(team -> 'players' as json[])) as sheet
    from sides

)

select
    players.series_id
        || '#' || players.map_number
        || '#' || players.round_number
        || '#' || (players.sheet ->> 'id') as player_round_key,
    players.series_id || '#' || players.map_number as map_key,
    players.series_id,
    players.tournament_name,
    players.scheduled_at,
    players.map_number,
    players.map_name,
    players.round_number,

    players.sheet ->> 'id' as player_id,
    rosters.player ->> 'name' as player_name,
    -- Aucun champ de GRID n'identifie sûrement une personne : six joueurs ont
    -- deux identifiants, deux identifiants désignent chacun deux joueurs, et des
    -- pseudos changent en cours d'année. Le pseudo sans la casse sert de clé ; la
    -- graine `grid_player_identity` arbitre les exceptions, et deux tests
    -- échouent dès qu'un cas nouveau apparaît.
    coalesce(identity.player_key, lower(rosters.player ->> 'name')) as player_key,
    rosters.team,
    players.team_id,
    rosters.player -> 'character' ->> 'name' as agent,
    players.side,
    players.won_round,

    cast(players.sheet ->> 'kills' as integer) as kills,
    cast(players.sheet ->> 'deaths' as integer) as deaths,
    cast(players.sheet ->> 'firstKill' as boolean) as first_kill,
    cast(players.sheet ->> 'alive' as boolean) as survived,
    players.sheet -> 'weaponKills' as weapon_kills,
    players.sheet -> 'damageDealtSources' as damage_sources

from players
left join rosters
    on players.series_id = rosters.series_id
    and players.map_number = rosters.map_number
    and (players.sheet ->> 'id') = (rosters.player ->> 'id')
left join {{ ref('grid_player_identity') }} as identity
    on (players.sheet ->> 'id') = identity.player_id
    and coalesce(nullif(lower(rosters.player ->> 'name'), ''), '(vide)') = identity.observed_name
-- GRID inscrit parfois un sixième nom sur la feuille d'une équipe, remplaçant ou
-- entraîneur : ni kill ni mort de toute la carte, et « vivant » à chaque manche.
-- Compté, il fausserait les survivants de son équipe.
qualify sum(
    cast(players.sheet ->> 'kills' as integer) + cast(players.sheet ->> 'deaths' as integer)
) over (partition by players.series_id, players.map_number, players.sheet ->> 'id') > 0
