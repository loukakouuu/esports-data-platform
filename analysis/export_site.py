"""Exporte les tables Valorant que le site interroge dans le navigateur.

    uv run python analysis/export_site.py             # site/data, publiable
    uv run python analysis/export_site.py --complet   # site/data-local, jamais publié

Les deux sources n'ont pas le même statut. Liquipedia est sous CC-BY-SA : ses
tables sortent en entier, avec attribution. GRID ne publie pas ses conditions de
redistribution : l'export public n'en donne que des totaux par joueur. Le détail
manche par manche reste sur la machine qui l'a collecté.
"""

from __future__ import annotations

import argparse
import json
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import duckdb

from ingestion.core.config import PROJECT_ROOT, Settings

SITE = PROJECT_ROOT / "site"
PUBLIC = SITE / "data"
LOCAL = SITE / "data-local"

LIQUIPEDIA = "Liquipedia"
GRID = "GRID"
PROJECT = "Projet"

NOTES = {
    "acs": "Score de combat moyen par manche",
    "aces": "Manches à cinq kills ou plus",
    "adr": "Dégâts moyens par manche",
    "agent": "Agent joué",
    "basis": "place, victoire_poule (par match gagné) ou points_saison (places aux points)",
    "checked_on": "Jour où la source a été lue",
    "circuit": "open, ou game_changers",
    "clutch_player": "Joueur resté seul et vainqueur de la manche, selon Liquipedia",
    "clutches_won": "Manches gagnées en restant seul, selon Liquipedia",
    "damage": "Dégâts infligés avec l'arme",
    "duelist_share": "Part des manches jouées avec un duelliste, de 0 à 1",
    "first_death_rate": "Premières morts par manche jouée",
    "first_death_share": "Part de ses morts qui ont ouvert la manche",
    "first_deaths": "Fois où le joueur est mort le premier de la manche",
    "first_kill_converted": "L'équipe du premier kill a gagné la manche",
    "first_kills": "Fois où le joueur a fait le premier kill de la manche",
    "headshot_pct": "Tirs à la tête, en pourcentage",
    "hits": "Coups au but ; les tirs manqués ne sont pas publiés",
    "kast_pct": "Manches avec kill, assistance, survie ou échange, en pourcentage",
    "last_standing": "Seul survivant de son équipe en fin de manche",
    "map_key": "Identifiant d'une carte jouée",
    "opening_duel_win_rate": "Premiers kills sur premiers kills et premières morts",
    "outcome": "Façon dont la manche s'est finie",
    "picked_by": "Équipe qui a choisi la carte au veto",
    "player": "Titre de la page Liquipedia : l'identité stable du joueur",
    "players": "Pages Liquipedia des joueurs, séparées par un point-virgule",
    "player_key": "Identité du joueur chez GRID, arbitrée par le projet",
    "player_name": "Pseudo affiché",
    "rounds_played": "Manches jouées",
    "rounds_with_openings": "Manches dont on connaît le premier kill et la première mort",
    "rounds_with_hit": "Manches où l'arme a touché au moins une fois",
    "points_kind": "vct pour les points de championnat, ewc pour les points de club",
    "prize_usd": "Gain de chaque équipe à cette place, en dollars",
    "qualifies_for": "Tournois où la place envoie, séparés par un point-virgule",
    "quadra_kills": "Manches à quatre kills",
    "rating": "Rating du projet : 1,00 pour le joueur moyen de son circuit",
    "rating_estimated": "Vrai quand le Rating est estimé, faute de KAST, dégâts et duels",
    "rating_from_basics": "Rating estimé d'après kills, morts, assistances et ACS seuls",
    "region": "Ligue régionale de l'équipe : americas, emea, pacific ou china",
    "season": "Année de début du tournoi",
    "series_key": "Identifiant d'une rencontre (Bo1, Bo3 ou Bo5)",
    "side": "Camp 1 ou 2 de la feuille de match ; attaque ou défense chez GRID",
    "source_name": "Source du match : liquipedia",
    "tier_rank": "Niveau du tournoi : 1 pour l'élite, 5 pour l'amateur",
    "tournament_name": "Compétition",
    "triple_kills": "Manches à trois kills",
    "weapon": "Arme ou compétence",
    "won": "Vrai si l'équipe a gagné la rencontre",
    "winning_role": "Camp vainqueur : atk ou def",
}
"""Ce qu'un visiteur ne devine pas en lisant le nom de la colonne."""


@dataclass(frozen=True, slots=True)
class Export:
    """Une table du site : d'où elle vient, et ce qu'elle contient."""

    name: str
    source: str
    description: str
    sql: str
    public: bool = True


LAST_TEAM = """coalesce(
    arg_max(teams.team, scheduled_at),
    regexp_replace(arg_max(joueurs.team, scheduled_at), ' \\(\\d+\\)$', '')
)"""
JOIN_TEAM = """LEFT JOIN staging.valorant_team AS teams
    ON lower(regexp_replace(joueurs.team, ' \\(\\d+\\)$', ''))
        IN (lower(teams.grid_name), lower(teams.team))"""
"""GRID suffixe certains noms d'équipe, et en tire d'autres de leurs partenaires."""


SHOWN_SEASON = """(
    SELECT max(year(start_date)) FROM marts.dim_tournament
    WHERE tournament_key IN (SELECT tournament_key FROM marts.fct_series)
)"""
"""Le site ne montre que la dernière saison jouée. Les précédentes ne servent qu'à la
prédiction : `fct_lineup` est la seule table à les publier."""


def _with_tournament(table: str) -> str:
    """La table, plus le nom et la saison du tournoi : la jointure que tout le monde ferait."""
    return f"""
        SELECT replace(tournois.tournament_name, '&nbsp;', ' ') AS tournament_name,
            year(tournois.start_date) AS season,
            CASE WHEN tournois.series_name = 'Game Changers' THEN 'game_changers'
                ELSE 'open' END AS circuit,
            faits.* EXCLUDE (discipline)
        FROM marts.{table} AS faits
        LEFT JOIN marts.dim_tournament AS tournois USING (tournament_key)
        WHERE faits.discipline = 'valorant' AND year(tournois.start_date) = {SHOWN_SEASON}
    """


EXPORTS = (
    Export(
        "dim_team",
        LIQUIPEDIA,
        "Les équipes du circuit d'élite : abréviation et région, tenues par le projet.",
        "SELECT team, short_name, region FROM staging.valorant_team",
    ),
    Export(
        "dim_award",
        PROJECT,
        "Ce que rapporte chaque place d'un tournoi : gains, points, qualification. "
        "Relevé à la main, source et date sur chaque ligne.",
        "SELECT * REPLACE (CAST(checked_on AS VARCHAR) AS checked_on) "
        "FROM staging.valorant_award",
    ),
    Export(
        "dim_tournament",
        LIQUIPEDIA,
        "Un tournoi par ligne, tous niveaux confondus.",
        "SELECT replace(tournament_name, '&nbsp;', ' ') AS tournament_name, "
        "* EXCLUDE (discipline, tournament_name) "
        "FROM marts.dim_tournament WHERE discipline = 'valorant'",
    ),
    Export(
        "fct_series",
        LIQUIPEDIA,
        "Une rencontre par ligne : équipes, score en cartes, vainqueur.",
        _with_tournament("fct_series"),
    ),
    Export(
        "fct_map",
        LIQUIPEDIA,
        "Une carte jouée par ligne : score, camps, veto, statistiques d'équipe. "
        "Ligue chinoise sans durée ni statistiques d'équipe.",
        _with_tournament("fct_map"),
    ),
    Export(
        "fct_player_map",
        LIQUIPEDIA,
        "La feuille d'un joueur sur une carte. Ligue chinoise sans KAST, dégâts ni duels "
        "d'ouverture, et donc au Rating estimé.",
        _with_tournament("fct_player_map"),
    ),
    Export(
        "fct_round",
        LIQUIPEDIA,
        "Une manche par ligne : score avant, issue, premier kill, clutch.",
        _with_tournament("fct_round"),
    ),
    Export(
        "fct_veto",
        LIQUIPEDIA,
        "Le veto, une étape par ligne : interdiction, choix, carte décisive.",
        _with_tournament("fct_veto"),
    ),
    Export(
        "agg_player_season",
        LIQUIPEDIA,
        "La saison d'un joueur : totaux et taux.",
        "SELECT * EXCLUDE (discipline) FROM marts.agg_player_season "
        f"WHERE discipline = 'valorant' AND season = {SHOWN_SEASON}",
    ),
    Export(
        "fct_lineup",
        LIQUIPEDIA,
        "Les joueurs alignés à chaque rencontre du circuit principal depuis 2024. "
        "La prédiction s'en sert pour suivre les joueurs d'une équipe à l'autre.",
        """
        SELECT year(tournois.start_date) AS season, faits.played_at, faits.team, faits.won,
            faits.players, faits.side, faits.series_key
        FROM marts.fct_lineup AS faits
        INNER JOIN marts.dim_tournament AS tournois USING (tournament_key)
        WHERE faits.discipline = 'valorant' AND faits.tier_rank = 1
            AND tournois.series_name IS DISTINCT FROM 'Game Changers'
        """,
    ),
    Export(
        "agg_player_weapon",
        GRID,
        "Totaux d'un joueur par arme sur la saison, circuit d'élite.",
        f"""
        SELECT season, player_key, arg_max(player_name, scheduled_at) AS player_name,
            {LAST_TEAM} AS last_team, weapon,
            sum(kills) AS kills, sum(damage) AS damage, sum(hits) AS hits,
            sum(rounds_with_hit) AS rounds_with_hit
        FROM marts.fct_player_weapon AS joueurs {JOIN_TEAM}
        GROUP BY season, player_key, weapon
        """,
    ),
    Export(
        "agg_player_survival",
        GRID,
        "La saison d'un joueur chez GRID, ligue chinoise comprise : duels, 3K à aces, survie.",
        f"""
        SELECT season, player_key, arg_max(player_name, scheduled_at) AS player_name,
            {LAST_TEAM} AS last_team, mode(upper(agent[1]) || agent[2:]) AS main_agent,
            count(DISTINCT joueurs.map_key) AS maps_played, count(*) AS rounds_played,
            sum(kills) AS kills, sum(deaths) AS deaths,
            count(*) FILTER (WHERE first_kill) AS first_kills,
            count(*) FILTER (WHERE kills = 3) AS triple_kills,
            count(*) FILTER (WHERE kills = 4) AS quadra_kills,
            count(*) FILTER (WHERE kills >= 5) AS aces,
            count(*) FILTER (WHERE survived) AS rounds_survived,
            count(*) FILTER (WHERE last_standing) AS last_standing,
            count(*) FILTER (WHERE last_standing AND won_round) AS last_standing_won
        FROM marts.fct_player_round AS joueurs {JOIN_TEAM}
        GROUP BY season, player_key
        """,
    ),
    Export(
        "fct_player_round",
        GRID,
        "Un joueur sur une manche : kills, survie, dernier debout. Local seulement.",
        "SELECT * FROM marts.fct_player_round",
        public=False,
    ),
    Export(
        "fct_player_weapon",
        GRID,
        "Un joueur, une carte, une arme. Local seulement.",
        "SELECT * FROM marts.fct_player_weapon",
        public=False,
    ),
)


def _web_types(connection: duckdb.DuckDBPyConnection, sql: str) -> str:
    """Ramène les types à ce qu'un navigateur lit sans extension, clés en dernier.

    HUGEINT n'a pas d'équivalent en JavaScript, et TIMESTAMPTZ réclame ICU.
    Les clés sont longues et illisibles : devant, elles cacheraient le reste.
    """
    described = connection.execute(f"DESCRIBE {sql}").fetchall()
    described.sort(key=lambda column: column[0].endswith(("_key", "page_id")))
    columns = []
    for name, kind, *_ in described:
        if kind == "HUGEINT":
            columns.append(f'CAST("{name}" AS BIGINT) AS "{name}"')
        elif kind == "TIMESTAMP WITH TIME ZONE":
            columns.append(f'"{name}" AT TIME ZONE \'UTC\' AS "{name}"')
        else:
            columns.append(f'"{name}"')
    return f"SELECT {', '.join(columns)} FROM ({sql})"


def export(
    connection: duckdb.DuckDBPyConnection, target: Path, *, complete: bool = False
) -> dict[str, Any]:
    """Écrit les fichiers Parquet et leur manifeste, et rend ce dernier."""
    target.mkdir(parents=True, exist_ok=True)
    tables = []
    for item in EXPORTS:
        if not (item.public or complete):
            continue
        sql = _web_types(connection, item.sql)
        path = target / f"{item.name}.parquet"
        # L'ordre fixe rend l'export reproductible : mêmes données, même fichier.
        connection.execute(
            f"COPY ({sql} ORDER BY ALL) TO '{path.as_posix()}' "
            f"(FORMAT parquet, COMPRESSION zstd)"
        )
        described = connection.execute(f"DESCRIBE {sql}").fetchall()
        rows = connection.execute(f"SELECT count(*) FROM ({sql})").fetchone()
        tables.append(
            {
                "name": item.name,
                "source": item.source,
                "description": item.description,
                "file": path.name,
                "bytes": path.stat().st_size,
                "rows": rows[0] if rows else 0,
                "columns": [
                    {"name": name, "type": kind, "note": NOTES.get(name)}
                    for name, kind, *_ in described
                ],
            }
        )
    last = connection.execute(
        "SELECT max(played_at) AT TIME ZONE 'UTC' FROM marts.fct_series"
    ).fetchone()
    games = connection.execute(
        "SELECT discipline, count(*) FROM marts.dim_tournament GROUP BY 1 ORDER BY 1"
    ).fetchall()
    manifest = {
        "games": dict(games),
        "exported_at": datetime.now(tz=UTC).date().isoformat(),
        "last_match": last[0].date().isoformat() if last and last[0] else None,
        "complete": complete,
        "tables": tables,
    }
    (target / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=1) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    return manifest


def main(arguments: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Exporte les tables Valorant pour le site")
    parser.add_argument(
        "--complet",
        action="store_true",
        help="ajoute le détail GRID, dans site/data-local, à ne pas publier",
    )
    options = parser.parse_args(arguments)
    target = LOCAL if options.complet else PUBLIC
    with duckdb.connect(str(Settings.from_env().warehouse_path), read_only=True) as connection:
        manifest = export(connection, target, complete=options.complet)
    size = sum(table["bytes"] for table in manifest["tables"]) // 1024
    print(f"{len(manifest['tables'])} tables, {size} ko : {target}")


if __name__ == "__main__":
    main()
