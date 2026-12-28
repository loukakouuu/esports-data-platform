-- Une équipe du circuit d'élite absente de la graine n'aurait ni région ni logo.
--
-- Sans ce test, elle disparaîtrait en silence dès qu'on choisit une région.

with seen as (

    select discipline, tier_rank, team from {{ ref('fct_player_map') }}
    union
    select discipline, tier_rank, unnest([side_1_team, side_2_team]) as team
    from {{ ref('fct_series') }}

)

select distinct seen.team
from seen
left join {{ ref('valorant_team') }} as teams on seen.team = teams.team
where seen.discipline = 'valorant'
    and seen.tier_rank = 1
    and seen.team is not null
    and teams.team is null
