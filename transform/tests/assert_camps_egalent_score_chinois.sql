-- Le score d'une carte et ses manches, comptées une à une, viennent de deux
-- endroits de la réponse de GRID : ils doivent dire la même chose.

select map_key
from {{ ref('stg_grid__league_maps') }}
where side_1_atk_rounds + side_1_def_rounds is distinct from side_1_rounds
    or side_2_atk_rounds + side_2_def_rounds is distinct from side_2_rounds
