-- Les gains relevés à la main font la dotation annoncée par Liquipedia : une place
-- oubliée ou un zéro de trop se voit ici.

with paid as (

    select
        tournament_name,
        sum(prize_usd * (rank_to - rank_from + 1)) as total_usd
    from {{ ref('valorant_award') }}
    where basis = 'place'
    group by tournament_name
    having sum(prize_usd) is not null

)

select paid.tournament_name, paid.total_usd, tournaments.prize_pool_usd
from paid
inner join {{ ref('dim_tournament') }} as tournaments
    on paid.tournament_name = tournaments.tournament_name
    and tournaments.discipline = 'valorant'
where paid.total_usd is distinct from tournaments.prize_pool_usd
