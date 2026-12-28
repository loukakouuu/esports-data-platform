-- Deux camps, un seul premier kill : au-delà, GRID se serait contredit. Une
-- manche peut n'en avoir aucun, si personne n'y tue personne.

select map_key, round_number, count(*) as premiers_kills
from {{ ref('fct_player_round') }}
where first_kill
group by map_key, round_number
having count(*) > 1
