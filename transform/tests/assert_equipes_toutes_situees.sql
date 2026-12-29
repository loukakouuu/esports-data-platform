-- Une équipe du circuit d'élite absente de la graine n'aurait ni région ni logo.
--
-- Sans ce test, elle disparaîtrait en silence dès qu'on choisit une région. Seule la
-- dernière saison est vérifiée : c'est la seule que montre le site, les précédentes ne
-- servent qu'à la prédiction.

with seen as (

    select discipline, tier_rank, tournament_key, team from {{ ref('fct_player_map') }}
    union
    select discipline, tier_rank, tournament_key, unnest([side_1_team, side_2_team]) as team
    from {{ ref('fct_series') }}

),

seasons as (

    select tournament_key, year(start_date) as season
    from {{ ref('dim_tournament') }}
    where tournament_key in (select tournament_key from seen)

)

select distinct seen.team
from seen
inner join seasons on seen.tournament_key = seasons.tournament_key
left join {{ ref('valorant_team') }} as teams on seen.team = teams.team
where seen.discipline = 'valorant'
    and seen.tier_rank = 1
    and seen.team is not null
    and seasons.season = (select max(season) from seasons)
    and teams.team is null
