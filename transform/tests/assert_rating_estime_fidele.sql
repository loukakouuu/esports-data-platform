-- Le Rating estimé de la ligue chinoise vaut ce que vaut sa régression : on la rejoue
-- là où le vrai Rating est connu. Un écart qui grandit, ou un biais, et les
-- coefficients de `fct_player_map` sont à réapprendre.

with known as (

    select rating_from_basics - rating as gap
    from {{ ref('fct_player_map') }}
    where not rating_estimated and rating is not null and rating_from_basics is not null
        and tier_rank = 1 and played_at >= '2026-01-01' and played_at < '2027-01-01'

)

select avg(abs(gap)) as mean_error, avg(gap) as bias, count(*) as sheets
from known
-- Sur quelques feuilles, comme dans les tests, l'écart ne dit rien.
having count(*) >= 1000 and (avg(abs(gap)) > 0.055 or abs(avg(gap)) > 0.01)
