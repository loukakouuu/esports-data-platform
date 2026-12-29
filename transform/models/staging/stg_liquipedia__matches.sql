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

    -- La ligue chinoise, et toutes les autres avant l'été 2024 : ces matchs n'ont pas de
    -- page, leur feuille est saisie dans celle du tournoi, équipes en abrégé.
    select
        wiki, page_title, played_at, tournament_page,
        team_1, team_2, score_1, score_2, map_count, document, refreshed_at
    from {{ source('raw', 'liquipedia_embedded_matches') }} as matches
    where status = 'finished'
        -- Une page de match, si elle finit par exister, en dit davantage.
        and not exists (
            select 1 from match_pages
            where match_pages.wiki = matches.wiki
                and match_pages.page_title = matches.page_title
        )

),

combined as (

    select * from match_pages
    union all
    select * from embedded

),

finished as (

    -- Une équipe s'écrit de plusieurs façons, abrégée ou sous un ancien titre de page.
    select
        combined.* replace (
            {% for side in [1, 2] %}
            coalesce(alias_{{ side }}.name, team_{{ side }}.team, combined.team_{{ side }})
                as team_{{ side }}{{ "," if not loop.last }}
            {% endfor %}
        )
    from combined
    {% for side in [1, 2] %}
    left join {{ ref('liquipedia_alias') }} as alias_{{ side }}
        on alias_{{ side }}.kind = 'team'
        and lower(combined.team_{{ side }}) = alias_{{ side }}.written
    left join {{ ref('valorant_team') }} as team_{{ side }}
        on lower(combined.team_{{ side }}) = lower(team_{{ side }}.team)
    {% endfor %}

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
    -- Un match en une carte affiche ses manches, « 13-8 », là où les autres affichent
    -- leurs cartes. Une rencontre n'en compte jamais treize : l'ambiguïté n'existe pas.
    case when map_count = 1 and greatest(score_1, score_2) >= 13
        then cast(score_1 > score_2 as integer) else score_1 end as side_1_maps,
    case when map_count = 1 and greatest(score_1, score_2) >= 13
        then cast(score_2 > score_1 as integer) else score_2 end as side_2_maps,
    map_count,

    document,
    refreshed_at

from finished
