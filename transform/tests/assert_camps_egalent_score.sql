-- Le score d'une carte et ses manches par camp se lisent à deux endroits : quand les
-- mi-temps sont connues, elles doivent faire le score.

select map_key
from {{ ref('fct_map') }}
where side_1_atk_rounds + side_1_def_rounds <> side_1_rounds
    or side_2_atk_rounds + side_2_def_rounds <> side_2_rounds
