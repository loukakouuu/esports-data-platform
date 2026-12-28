-- Un identifiant GRID qui mène à deux joueurs est soit un changement de pseudo,
-- soit une erreur de GRID. Le calcul ne peut pas trancher : la graine
-- `grid_player_identity` le fait, et ce test échoue sur tout cas non arbitré.

select sheets.player_id, sheets.player_key
from {{ ref('stg_grid__player_rounds') }} as sheets
where
    sheets.player_id in (
        select player_id
        from {{ ref('stg_grid__player_rounds') }}
        group by player_id
        having count(distinct player_key) > 1
    )
    and not exists (
        select 1
        from {{ ref('grid_player_identity') }} as identity
        where
            identity.player_id = sheets.player_id
            and identity.player_key = sheets.player_key
    )
group by sheets.player_id, sheets.player_key
