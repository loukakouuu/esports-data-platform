-- Un camp d'une rencontre par ligne : l'équipe, ses joueurs, et si elle a gagné.
--
-- C'est la matière de la prédiction. Une équipe change de joueurs d'une saison à
-- l'autre ; suivre les joueurs demande de savoir qui était là, match par match.

with series as (

    select * from {{ ref('fct_series') }}
    where winning_side is not null

),

sides as (

    {% for side in [1, 2] %}
    select
        series_key,
        discipline,
        tournament_key,
        tier_rank,
        played_at,
        {{ side }} as side,
        side_{{ side }}_team as team,
        winning_side = {{ side }} as won
    from series
    {% if not loop.last %}union all{% endif %}
    {% endfor %}

),

players as (

    -- Un remplaçant entré sur une carte compte comme les autres : six noms, rarement.
    select series_key, side, string_agg(distinct player, ';' order by player) as players
    from {{ ref('stg_liquipedia__match_players') }}
    group by series_key, side

)

select
    sides.series_key || '#' || sides.side as lineup_key,
    sides.*,
    players.players
from sides
inner join players
    on sides.series_key = players.series_key
    and sides.side = players.side
