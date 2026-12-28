-- L'agrégation ne doit ni perdre ni dupliquer une feuille de carte. La jointure
-- sur les clutchs est le risque : un doublon y gonflerait tous les totaux.

with saison as (

    select sum(maps_played) as cartes, sum(kills) as kills, sum(first_deaths) as morts
    from {{ ref('agg_player_season') }}

),

feuilles as (

    select count(*) as cartes, sum(kills) as kills, sum(first_deaths) as morts
    from {{ ref('fct_player_map') }} as sheets
    inner join {{ ref('dim_tournament') }} as tournaments
        on sheets.tournament_key = tournaments.tournament_key
    where tournaments.start_date is not null

)

select *
from saison, feuilles
where saison.cartes is distinct from feuilles.cartes
    or saison.kills is distinct from feuilles.kills
    or saison.morts is distinct from feuilles.morts
