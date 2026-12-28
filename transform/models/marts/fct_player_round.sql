-- Un joueur sur une manche : a-t-il survécu, et était-il le dernier des siens ?
--
-- « Dernier debout » se lit à la fin de la manche : un seul survivant dans
-- l'équipe. Quand l'équipe entière tombe, personne ne l'est — GRID ne donne pas
-- l'ordre des morts, et on ne le devine pas.

with rounds as (

    select * exclude (weapon_kills, damage_sources)
    from {{ ref('stg_grid__player_rounds') }}

),

final as (

    select
        *,
        year(scheduled_at) as season,
        count(*) filter (where survived) over team_round as team_survivors,
        survived and count(*) filter (where survived) over team_round = 1 as last_standing
    from rounds
    window team_round as (partition by map_key, round_number, team_id)

)

select * from final
