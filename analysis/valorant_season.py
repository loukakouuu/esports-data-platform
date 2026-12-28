"""Bilan d'une saison Valorant de premier niveau, écrit en Markdown.

    uv run python analysis/valorant_season.py --season 2026

Le script ne calcule presque rien : les totaux et les taux viennent de
`marts.agg_player_season`. Il choisit quoi montrer, et dit ce qui manque.
"""

from __future__ import annotations

import argparse
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import duckdb

from ingestion.core.config import Settings

MIN_ROUNDS = 500
"""En dessous, un taux dit surtout la taille de l'échantillon."""

MIN_WEAPON_ROUNDS = 40
"""Manches où l'arme a touché, en dessous desquelles un rendement ne se classe pas."""

TOP = 10

SCOPE = "discipline = 'valorant' AND tier_rank = 1 AND circuit = 'open' AND season = $season"

TOURNAMENTS = """
SELECT tournament_key, replace(tournament_name, '&nbsp;', ' ') AS name, start_date, page_id
FROM marts.dim_tournament
WHERE discipline = 'valorant' AND tier_rank = 1 AND year(start_date) = $season
    AND series_name IS DISTINCT FROM 'Game Changers' AND start_date <= current_date
"""


def table(headers: Sequence[str], rows: Sequence[Sequence[Any]]) -> str:
    lines = ["| " + " | ".join(headers) + " |", "|" + "---|" * len(headers)]
    lines += ["| " + " | ".join(str(cell) for cell in row) + " |" for row in rows]
    return "\n".join(lines)


class Report:
    def __init__(self, connection: duckdb.DuckDBPyConnection, season: int) -> None:
        self._connection = connection
        self._season = season

    def rows(self, sql: str) -> list[tuple[Any, ...]]:
        return self._connection.execute(sql, {"season": self._season}).fetchall()

    def ranking(
        self,
        headers: Sequence[str],
        columns: str,
        order: str,
        where: str = "true",
        minimum: int = MIN_ROUNDS,
        rounds: str = "rounds_with_openings",
    ) -> str:
        """`rounds` : les manches dont la statistique est connue, qui font le seuil."""
        found = self.rows(
            f"SELECT player_name, last_team, main_agent, {rounds}, {columns} "
            f"FROM marts.agg_player_season WHERE {SCOPE} AND {rounds} >= {minimum} "
            f"AND {where} ORDER BY {order}, player LIMIT {TOP}"
        )
        numbered = [(rank, *row) for rank, row in enumerate(found, start=1)]
        return table(("#", "Joueur", "Équipe", "Agent", "Manches", *headers), numbered)

    def coverage(self) -> str:
        return table(
            ("Tournoi", "Début", "Matchs lus", "Matchs désignés"),
            self.rows(
                f"""
                WITH tournois AS ({TOURNAMENTS})
                SELECT name, start_date,
                    (SELECT count(*) FROM marts.fct_series AS s
                     WHERE s.tournament_key = tournois.tournament_key AND s.map_count > 0
                        AND s.source_name = 'liquipedia'),
                    (SELECT count(*) FROM raw.liquipedia_tournament_matches AS l
                     WHERE l.wiki = 'valorant' AND l.tournament_page_id = tournois.page_id)
                FROM tournois ORDER BY start_date, name
                """
            ),
        )

    def volume(self) -> tuple[int, int, int, int]:
        series, maps, rounds = self.rows(
            f"""
            SELECT count(DISTINCT series_key), count(*), sum(rounds_played)
            FROM marts.fct_map WHERE source_name = 'liquipedia'
                AND tournament_key IN (SELECT tournament_key FROM ({TOURNAMENTS}))
            """
        )[0]
        eligible = self.rows(
            f"SELECT count(*) FROM marts.agg_player_season "
            f"WHERE {SCOPE} AND rounds_played >= {MIN_ROUNDS}"
        )[0][0]
        return series, maps, int(rounds or 0), eligible

    def rounds_summary(self) -> tuple[Any, ...]:
        return self.rows(
            f"""
            SELECT round(100 * avg(first_kill_converted::INT), 1),
                round(100 * avg((winning_role = 'atk')::INT), 1)
            FROM marts.fct_round
            WHERE tournament_key IN (SELECT tournament_key FROM ({TOURNAMENTS}))
            """
        )[0]

    def weapon(self, weapon: str, order: str, minimum: int = 0) -> str:
        """Le rendement d'une arme, joueur par joueur (GRID)."""
        found = self.rows(
            f"""
            WITH jouees AS (
                SELECT player_key, count(*) AS manches
                FROM marts.fct_player_round WHERE season = $season GROUP BY 1
            ),
            arme AS (
                SELECT player_key, arg_max(player_name, scheduled_at) AS joueur,
                    arg_max(team, scheduled_at) AS equipe, sum(kills) AS kills,
                    sum(hits) AS coups, sum(damage) AS degats,
                    sum(rounds_with_hit) AS manches_touchees
                FROM marts.fct_player_weapon
                WHERE season = $season AND weapon = '{weapon}' GROUP BY 1
            )
            SELECT joueur, equipe, kills, round(100 * kills / manches, 2),
                manches_touchees, round(kills / manches_touchees, 2),
                round(coups / nullif(kills, 0), 2), round(degats / nullif(coups, 0))::INT
            FROM arme JOIN jouees USING (player_key)
            WHERE manches >= {MIN_ROUNDS} AND manches_touchees >= {minimum}
            ORDER BY {order}, joueur LIMIT {TOP}
            """
        )
        return table(
            (
                "#",
                "Joueur",
                "Équipe",
                "Kills",
                "Pour 100 manches",
                "Manches où il touche",
                "Kills par manche où il touche",
                "Coups au but par kill",
                "Dégâts par coup",
            ),
            [(rank, *row) for rank, row in enumerate(found, start=1)],
        )

    def last_standing(self, order: str) -> str:
        found = self.rows(
            f"""
            SELECT arg_max(player_name, scheduled_at), arg_max(team, scheduled_at) AS equipe,
                count(*) AS manches, count(*) FILTER (WHERE last_standing) AS debout,
                round(100 * avg(last_standing::INT), 1) AS taux,
                count(*) FILTER (WHERE last_standing AND won_round) AS gagnees,
                round(100 * avg(survived::INT), 1)
            FROM marts.fct_player_round WHERE season = $season
            GROUP BY player_key HAVING count(*) >= {MIN_ROUNDS}
            ORDER BY {order}, player_key LIMIT {TOP}
            """
        )
        return table(
            (
                "#",
                "Joueur",
                "Équipe",
                "Manches",
                "Seul survivant",
                "Pour 100 manches",
                "Dont manches gagnées",
                "Survie (%)",
            ),
            [(rank, *row) for rank, row in enumerate(found, start=1)],
        )

    def grid_coverage(self) -> str:
        return table(
            ("Compétition", "Matchs lus", "Cartes"),
            self.rows(
                """
                SELECT split_part(tournament_name, ' (', 1), count(DISTINCT series_id),
                    count(DISTINCT map_key)
                FROM marts.fct_player_round WHERE season = $season
                GROUP BY 1 ORDER BY min(scheduled_at)
                """
            ),
        )

    def agents(self) -> str:
        return table(
            ("Agent", "Présence par équipe et par carte (%)", "Cartes gagnées (%)"),
            self.rows(
                f"""
                WITH feuilles AS (
                    SELECT * FROM marts.fct_player_map
                    WHERE tournament_key IN (SELECT tournament_key FROM ({TOURNAMENTS}))
                )
                SELECT agent,
                    round(100 * count(*)
                        / (SELECT 2 * count(DISTINCT map_key) FROM feuilles), 1),
                    round(100 * avg(won_map::INT), 1)
                FROM feuilles GROUP BY agent ORDER BY count(*) DESC, agent LIMIT {TOP}
                """
            ),
        )

    def finals(self) -> str:
        return table(
            ("Tournoi", "Vainqueur", "Finale"),
            self.rows(
                f"""
                WITH tournois AS ({TOURNAMENTS}),
                dernieres AS (
                    SELECT tournois.name, s.*,
                        row_number() OVER (PARTITION BY s.tournament_key
                            ORDER BY s.played_at DESC) AS rang
                    FROM marts.fct_series AS s JOIN tournois USING (tournament_key)
                    WHERE s.winner_team IS NOT NULL
                        AND (tournois.name LIKE '%Masters%' OR tournois.name LIKE '%Champions%'
                            OR tournois.name = 'Esports World Cup ' || $season)
                )
                SELECT name, winner_team, side_1_team || ' ' || side_1_maps || '-'
                    || side_2_maps || ' ' || side_2_team
                FROM dernieres WHERE rang = 1 ORDER BY played_at
                """
            ),
        )

    def render(self) -> str:
        series, maps, rounds, eligible = self.volume()
        converted, attack = self.rounds_summary()
        pct = "round(100 * {}, 1)".format
        first_deaths = ("Premières morts", "Pour 100 manches", "Duels d'ouverture gagnés (%)")
        first_deaths_sql = (
            f"first_deaths, {pct('first_death_rate')}, {pct('opening_duel_win_rate')}"
        )
        return f"""# Valorant {self._season} : le bilan du S-Tier

VCT, Masters, Champions et Esports World Cup : **{series} matchs, {maps} cartes,
{rounds} manches**. Les Game Changers, circuit distinct, ne sont pas mêlés aux
classements. Ceux-ci retiennent les {eligible} joueurs à {MIN_ROUNDS} manches ou plus.

Fichier produit par `analysis/valorant_season.py` ; ne pas l'éditer à la main.

## Les grands titres

{self.finals()}

## Qui meurt en premier

En total, donc à l'avantage de ceux qui ont le plus joué :

{self.ranking(first_deaths, first_deaths_sql, "first_deaths DESC")}

En fréquence, à temps de jeu égal :

{self.ranking(first_deaths, first_deaths_sql, "first_death_rate DESC")}

Les duellistes entrent les premiers : c'est leur rôle. Parmi ceux qui jouent
duelliste moins d'une manche sur quatre :

{self.ranking(first_deaths, first_deaths_sql, "first_death_rate DESC", "duelist_share < 0.25")}

## Qui meurt tard

**Aucune source ouverte ne donne l'ordre des morts**, seulement la première. Mais
GRID dit qui est encore en vie à la fin de la manche. Voici ceux qui finissent le
plus souvent **seuls survivants de leur équipe** :

{self.last_standing("debout DESC")}

À temps de jeu égal :

{self.last_standing("taux DESC")}

Quand l'équipe entière tombe, le dernier mort reste inconnu. Les classements
suivants, tirés de Liquipedia, complètent le portrait.

Quand ils meurent, ce n'est presque jamais en premier :

{
            self.ranking(
                ("Premières morts parmi ses morts (%)", "Morts"),
                f"{pct('first_death_share')}, deaths",
                "first_death_share",
            )
        }

Ils meurent le moins souvent :

{
            self.ranking(
                ("Morts par manche", "K/D"),
                "round(deaths_per_round, 3), round(kd_ratio, 2)",
                "deaths_per_round",
                rounds="rounds_played",
            )
        }

Derniers en vie, et vainqueurs de la manche (clutchs au sens de Liquipedia, dont
le seuil n'est pas documenté ; les clutchs perdus ne sont pas publiés) :

{
            self.ranking(
                ("Clutchs gagnés", "Pour 100 manches"),
                "clutches_won, round(100 * clutch_rate, 2)",
                "clutches_won DESC, clutch_rate DESC",
            )
        }

## Qui ouvre et qui marque

Meilleurs duels d'ouverture, à partir de 150 disputés :

{
            self.ranking(
                ("Duels gagnés (%)", "Premiers kills", "Premières morts"),
                f"{pct('opening_duel_win_rate')}, first_kills, first_deaths",
                "opening_duel_win_rate DESC",
                "first_kills + first_deaths >= 150",
            )
        }

Meilleurs ACS :

{
            self.ranking(
                ("ACS", "ADR", "K/D"),
                # Un ADR connu sur une poignée de manches n'est pas celui de la saison.
                "round(acs, 1), CASE WHEN 2 * rounds_with_openings >= rounds_played "
                "THEN round(adr, 1)::VARCHAR ELSE '-' END, round(kd_ratio, 2)",
                "acs DESC",
                rounds="rounds_played",
            )
        }

## Le Sheriff

Le plus de kills au Sheriff :

{self.weapon("sheriff", "kills DESC")}

Le meilleur rendement, à partir de {MIN_WEAPON_ROUNDS} manches où le joueur a touché
au Sheriff. **Ce n'est pas une précision** : les tirs manqués ne sont pas publiés.

{self.weapon("sheriff", "kills / manches_touchees DESC, kills DESC", MIN_WEAPON_ROUNDS)}

## Le jeu

L'équipe qui prend le premier kill gagne **{converted} %** des manches. L'attaque
en gagne **{attack} %**.

{self.agents()}

## Ce qui manque

- **L'ordre des morts** après la première, et **les tirs manqués**.
- **La ligue chinoise à moitié.** Liquipedia en donne les kills, les morts et l'ACS,
  pas les dégâts ni les duels d'ouverture : ses joueurs ne figurent dans ces derniers
  classements que s'ils ont assez joué ailleurs.
- **Deux périmètres.** Le Sheriff et les survivants viennent de GRID ; tout le
  reste, de Liquipedia. Aucune des deux sources ne couvre toute la saison, et les
  totaux de l'une ne se comparent pas à ceux de l'autre.

Liquipedia — les matchs lus, sur ceux que la page du tournoi désigne :

{self.coverage()}

GRID :

{self.grid_coverage()}

Données : [Liquipedia](https://liquipedia.net/valorant), CC-BY-SA 3.0, et
[Riot Games Open Access](https://grid.gg/riot-open-access/), servi par GRID.
"""


def main() -> None:
    parser = argparse.ArgumentParser(description="Bilan d'une saison Valorant S-Tier")
    parser.add_argument("--season", type=int, required=True)
    parser.add_argument("--output", type=Path, help="défaut : analysis/valorant_<saison>.md")
    options = parser.parse_args()
    output = options.output or Path(__file__).parent / f"valorant_{options.season}.md"

    warehouse = Settings.from_env().warehouse_path
    with duckdb.connect(str(warehouse), read_only=True) as connection:
        content = Report(connection, options.season).render()
    output.write_text(content, encoding="utf-8", newline="\n")
    print(f"Bilan ecrit : {output}")


if __name__ == "__main__":
    main()
