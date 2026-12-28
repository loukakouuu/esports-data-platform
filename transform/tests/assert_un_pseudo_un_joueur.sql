-- Le pseudo sert d'identité aux joueurs de GRID. Deux personnes homonymes le
-- mettraient en défaut : elles se verraient sur une même carte, ou dans deux
-- équipes le même jour.

select player_key, cast(scheduled_at as date) as jour
from {{ ref('stg_grid__player_rounds') }}
group by player_key, jour
having count(distinct team) > 1

union all

select player_key, cast(any_value(scheduled_at) as date) as jour
from {{ ref('stg_grid__player_rounds') }}
group by player_key, map_key
having count(distinct player_id) > 1
