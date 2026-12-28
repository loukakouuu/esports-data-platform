-- Les rencontres de la ligue chinoise, que Liquipedia ne nous donne pas.
--
-- Partout ailleurs Liquipedia fait foi : GRID n'entre dans les tables de matchs
-- que là où elle manque, sans quoi chaque rencontre y serait deux fois.

with listed as (

    select
        states.series_id,
        states.document,
        listing.scheduled_at,
        -- « VCT CN - Stage 1 2026 (Playoffs: Playoffs) » : l'étape, l'année, la phase.
        regexp_extract(
            listing.tournament_name,
            '^VCT CN - (.+) (\d{4}) \(.*: (.+)\)$',
            ['stage', 'season', 'phase']
        ) as label
    from {{ source('raw', 'grid_series_states') }} as states
    inner join {{ source('raw', 'grid_series') }} as listing
        on states.series_id = listing.series_id
    where states.status = 'finished'
        and listing.tournament_name like 'VCT CN - %'
        -- Sans ses deux équipes, une réponse ne donne pas de score.
        and json_array_length(states.document -> 'teams') = 2

),

named as (

    select
        listed.*,
        listed.document -> 'teams' -> 0 as side_1,
        listed.document -> 'teams' -> 1 as side_2
    from listed

)

select
    'grid:valorant:' || named.series_id as series_key,
    'grid' as source_name,
    'valorant' as discipline,
    named.series_id,
    -- GRID n'a pas de page : la phase et l'ordre du match en tiennent lieu.
    'GRID ' || named.label.phase || ' #' || lpad(cast(row_number() over (
        partition by named.label.season, named.label.stage, named.label.phase
        order by named.scheduled_at, named.series_id
    ) as varchar), 4, '0') as page_title,

    named.scheduled_at as played_at,
    'VCT/' || named.label.season || '/China League/' || named.label.stage as tournament_page,

    coalesce(team_1.team, named.side_1 ->> 'name') as side_1_team,
    coalesce(team_2.team, named.side_2 ->> 'name') as side_2_team,
    cast(named.side_1 ->> 'score' as integer) as side_1_maps,
    cast(named.side_2 ->> 'score' as integer) as side_2_maps,
    json_array_length(named.document -> 'games') as map_count,

    named.document

from named
-- Le nom change en cours de saison (JDG ESPORTS, JD GAMING) ; l'identifiant, non.
left join {{ ref('valorant_team') }} as team_1
    on (named.side_1 ->> 'id') = cast(team_1.grid_id as varchar)
left join {{ ref('valorant_team') }} as team_2
    on (named.side_2 ->> 'id') = cast(team_2.grid_id as varchar)
