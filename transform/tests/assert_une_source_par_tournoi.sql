-- Un tournoi lu chez Liquipedia et chez GRID compterait chaque match deux fois.

select tournament_key
from {{ ref('fct_series') }}
where tournament_key is not null
group by tournament_key
having count(distinct source_name) > 1
