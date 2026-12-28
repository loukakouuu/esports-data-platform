-- Une équipe du circuit d'élite absente de la graine n'aurait ni région ni logo.
--
-- Sans ce test, elle disparaîtrait en silence dès qu'on choisit une région.

select distinct player_maps.team
from {{ ref('fct_player_map') }} as player_maps
left join {{ ref('valorant_team') }} as teams on player_maps.team = teams.team
where player_maps.discipline = 'valorant'
    and player_maps.tier_rank = 1
    and player_maps.team is not null
    and teams.team is null
