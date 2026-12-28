-- Une rencontre par ligne, d'après sa page rendue ou, à défaut, la page du tournoi.
--
-- Seuls les matchs terminés passent : une page rendue avant le match, une page
-- disparue ou une page sans bloc exploitable restent dans le brut, où elles
-- disent ce qui a été tenté, mais n'ont rien à faire dans une analyse.

with match_pages as (

    select
        wiki, page_title, played_at, tournament_page,
        team_1, team_2, score_1, score_2, map_count, document, refreshed_at
    from {{ source('raw', 'liquipedia_match_pages') }}
    where status = 'finished'

),

embedded as (

    -- La ligue chinoise : ses matchs n'ont pas de page, leur feuille est saisie dans
    -- celle du tournoi, équipes en abrégé.
    select
        matches.wiki, matches.page_title, matches.played_at, matches.tournament_page,
        coalesce(alias_1.name, team_1.team, matches.team_1) as team_1,
        coalesce(alias_2.name, team_2.team, matches.team_2) as team_2,
        matches.score_1, matches.score_2, matches.map_count, matches.document,
        matches.refreshed_at
    from {{ source('raw', 'liquipedia_embedded_matches') }} as matches
    {% for side in [1, 2] %}
    left join {{ ref('liquipedia_alias') }} as alias_{{ side }}
        on alias_{{ side }}.kind = 'team'
        and lower(matches.team_{{ side }}) = alias_{{ side }}.written
    left join {{ ref('valorant_team') }} as team_{{ side }}
        on lower(matches.team_{{ side }}) = lower(team_{{ side }}.team)
    {% endfor %}
    where matches.status = 'finished'
        -- Une page de match, si elle finit par exister, en dit davantage.
        and not exists (
            select 1 from match_pages
            where match_pages.wiki = matches.wiki
                and match_pages.page_title = matches.page_title
        )

),

finished as (

    select * from match_pages
    union all
    select * from embedded

)

select
    'liquipedia:' || wiki || ':' || page_title as series_key,
    'liquipedia' as source_name,
    wiki as discipline,
    page_title,

    played_at,
    tournament_page,

    nullif(trim(team_1), '') as side_1_team,
    nullif(trim(team_2), '') as side_2_team,
    score_1 as side_1_maps,
    score_2 as side_2_maps,
    map_count,

    document,
    refreshed_at

from finished
