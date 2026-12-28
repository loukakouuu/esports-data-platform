"""GRID — données officielles Valorant, par l'offre Riot Games Open Access.

GRID publie ce que Liquipedia n'a pas : l'arme de chaque kill, les dégâts et les
coups portés par arme, et qui est encore en vie à la fin de chaque manche.

Deux flux, parce que GRID a deux services et deux quotas :

- `series` liste les rencontres, cinquante par requête, vingt requêtes par minute ;
- `series_states` lit l'état final de chaque rencontre, une par requête, **six
  par minute**. Sa file est dans l'entrepôt : le circuit d'élite, le plus récent
  d'abord, moins ce qui est déjà lu.

L'état d'une rencontre est un bilan, pas un film. Il dit qui a fait le premier
kill, avec quoi chacun a tué et qui a survécu, mais ni l'ordre des kills suivants
ni les tirs manqués. Le fil des événements existe chez GRID ; l'offre gratuite
en refuse le téléchargement (403), et on ne le contourne pas.
"""

from __future__ import annotations

import json
import logging
import re
import time
from collections.abc import Callable, Mapping
from datetime import datetime
from typing import TYPE_CHECKING, Any

from ingestion.core.config import Settings
from ingestion.core.http import HttpClient
from ingestion.core.quality import Check, Severity
from ingestion.core.source import Page, SourceError, TokenScanSource
from ingestion.core.state import SourceKey, utcnow
from ingestion.core.table import Column, TableSpec

if TYPE_CHECKING:
    from ingestion.core.warehouse import Warehouse

logger = logging.getLogger(__name__)

CENTRAL_DATA = "https://api-op.grid.gg/central-data/graphql"
SERIES_STATE = "https://api-op.grid.gg/live-data-feed/series-state/graphql"

VALORANT_TITLE = "6"

SERIES_INTERVAL = 3.1
"""Vingt requêtes par minute, annoncées par l'en-tête `x-ratelimit-limit`."""

STATE_INTERVAL = 10.2
"""Six requêtes par minute, annoncées de même."""

SERIES_PER_REQUEST = 50
STATE_BATCH = 3
"""Rencontres lues entre deux écritures : une coupure en coûte trente secondes."""

FIRST_DAY = "2026-01-01T00:00:00Z"
"""Début du relevé : la saison 2026, celle que le projet analyse."""

SETTLED_AFTER_DAYS = 1
"""Une rencontre se lit le lendemain : les données de l'offre gratuite sont différées."""

ELITE = ("VCT %", "VALORANT Masters - %", "Champions - %")
"""Le circuit d'élite, reconnu au nom : GRID ne publie pas de niveau de tournoi."""

SERIES_KEY = SourceKey("grid", "valorant", "series")
STATES_KEY = SourceKey("grid", "valorant", "series_states")

SERIES = TableSpec(
    schema="raw",
    name="grid_series",
    columns=(
        Column("series_id", "BIGINT NOT NULL"),
        Column("tournament_id", "BIGINT"),
        Column("tournament_name", "VARCHAR"),
        Column("series_type", "VARCHAR"),
        Column("scheduled_at", "TIMESTAMPTZ NOT NULL"),
        Column("team_1", "VARCHAR"),
        Column("team_2", "VARCHAR"),
        Column("ingested_at", "TIMESTAMPTZ NOT NULL"),
        Column("refreshed_at", "TIMESTAMPTZ NOT NULL"),
    ),
    primary_key="series_id",
    write_once=frozenset({"ingested_at"}),
)

STATES = TableSpec(
    schema="raw",
    name="grid_series_states",
    columns=(
        Column("series_id", "BIGINT NOT NULL"),
        Column("status", "VARCHAR NOT NULL"),
        Column("started_at", "TIMESTAMPTZ"),
        Column("map_count", "INTEGER NOT NULL"),
        Column("document", "JSON NOT NULL"),
        Column("ingested_at", "TIMESTAMPTZ NOT NULL"),
        Column("refreshed_at", "TIMESTAMPTZ NOT NULL"),
    ),
    primary_key="series_id",
    write_once=frozenset({"ingested_at"}),
)

STATE_CHECKS = (
    Check.rows_where(
        "etat_lisible",
        description="état de rencontre illisible en JSON",
        table=STATES.qualified_name,
        violation="document IS NULL OR NOT json_valid(document)",
    ),
    Check.rows_where(
        "rencontre_terminee_avec_cartes",
        description="rencontre terminée sans aucune carte — forfait, sans doute",
        table=STATES.qualified_name,
        violation="status = 'finished' AND map_count = 0",
        severity=Severity.WARN,
    ),
    Check.rows_where(
        "etat_disponible",
        description="rencontre listée par GRID mais sans état lisible",
        table=STATES.qualified_name,
        violation="status <> 'finished'",
        severity=Severity.WARN,
    ),
)

_SERIES_QUERY = """
query Series($after: Cursor, $filter: SeriesFilter, $first: Int) {
  allSeries(first: $first, after: $after, filter: $filter,
            orderBy: StartTimeScheduled, orderDirection: ASC) {
    pageInfo { hasNextPage endCursor }
    edges { node {
      id type startTimeScheduled
      tournament { id name }
      teams { baseInfo { name } }
    } }
  }
}
"""

_STATE_QUERY = """
query SeriesState($id: ID!) {
  seriesState(id: $id) {
    id version started finished valid startedAt updatedAt
    teams { id name score won }
    games {
      sequenceNumber started finished
      map { name }
      teams { id name score won side
        players { id name character { name } kills deaths } }
      segments {
        type sequenceNumber finished
        teams { id side won
          ... on SegmentTeamStateValorant {
            winType
            players { id kills deaths firstKill
              ... on SegmentPlayerStateValorant {
                alive headshots
                weaponKills { weaponName count }
                damageDealtSources { source { name } damageAmount occurrenceCount }
              } }
          } }
      }
    }
  }
}
"""

_QUEUE = f"""
SELECT series.series_id
FROM {SERIES.qualified_name} AS series
LEFT JOIN {STATES.qualified_name} AS states USING (series_id)
WHERE ({" OR ".join("series.tournament_name LIKE ?" for _ in ELITE)})
    AND series.scheduled_at < now() - INTERVAL {SETTLED_AFTER_DAYS} DAY
    AND (states.series_id IS NULL
        OR (states.status = 'unfinished' AND states.refreshed_at < now() - INTERVAL 3 DAY))
ORDER BY series.scheduled_at DESC, series.series_id
LIMIT ?
"""


class GridClient:
    """Lectures GraphQL authentifiées, quota compris.

    GRID répond 200 quand il refuse : le quota dépassé est une erreur dans le
    corps, avec le temps à attendre. Le client HTTP n'y verrait qu'un succès.
    """

    MAX_ATTEMPTS = 4

    def __init__(
        self,
        settings: Settings,
        *,
        min_interval: float,
        client: HttpClient | None = None,
        sleeper: Callable[[float], None] = time.sleep,
    ) -> None:
        if not settings.grid_api_key:
            raise SourceError(
                "GRID_API_KEY n'est pas renseignée : inscription gratuite sur "
                "https://grid.gg/riot-open-access/, puis clé dans .env"
            )
        self._headers = {"x-api-key": settings.grid_api_key}
        self._client = client or HttpClient(
            user_agent=settings.user_agent, min_interval=min_interval
        )
        self._sleeper = sleeper

    def query(self, url: str, query: str, variables: Mapping[str, Any]) -> dict[str, Any]:
        body = {"query": query, "variables": dict(variables)}
        for _ in range(self.MAX_ATTEMPTS):
            payload = self._client.post_json(url, body, self._headers)
            errors = payload.get("errors") if isinstance(payload, dict) else None
            if not errors:
                data = payload.get("data") if isinstance(payload, dict) else None
                if not isinstance(data, dict):
                    raise SourceError(f"{url} : réponse GraphQL sans données")
                return data
            wait = _quota_wait(errors)
            if wait is None:
                raise SourceError(f"{url} : {errors[0].get('message')}")
            logger.warning("GRID : quota atteint, reprise dans %.0fs", wait)
            self._sleeper(wait)
        raise SourceError(f"{url} : quota toujours atteint après {self.MAX_ATTEMPTS} essais")

    def close(self) -> None:
        self._client.close()


def _quota_wait(errors: Any) -> float | None:
    """Secondes à attendre si l'erreur est un quota, `None` si c'en est une autre."""
    for error in errors:
        details = error.get("extensions") or {}
        if details.get("errorDetail") == "ENHANCE_YOUR_CALM":
            found = re.fullmatch(
                r"PT(?:(\d+)M)?(?:(\d+)(?:\.\d+)?S)?", str(details.get("rateLimitResetsIn"))
            )
            if found is None:
                return 60.0
            return int(found[1] or 0) * 60.0 + int(found[2] or 0) + 1.0
    return None


class GridSeries(TokenScanSource):
    """Les rencontres Valorant connues de GRID, tous circuits confondus."""

    def __init__(self, *, settings: Settings, client: GridClient | None = None) -> None:
        super().__init__(
            key=SERIES_KEY,
            table=SERIES,
            checks=(
                Check.rows_where(
                    "tournoi_nomme",
                    description="rencontre sans nom de tournoi : elle échappe à la file",
                    table=SERIES.qualified_name,
                    violation="tournament_name IS NULL",
                    severity=Severity.WARN,
                ),
            ),
        )
        self._client = client or GridClient(settings, min_interval=SERIES_INTERVAL)

    def fetch(self, cursor: str | None) -> Page:
        data = self._client.query(
            CENTRAL_DATA,
            _SERIES_QUERY,
            {
                "after": cursor,
                "first": SERIES_PER_REQUEST,
                "filter": {
                    "titleId": VALORANT_TITLE,
                    "startTimeScheduled": {"gte": FIRST_DAY},
                },
            },
        )
        found = data["allSeries"]
        info = found["pageInfo"]
        return Page(
            records=tuple(edge["node"] for edge in found["edges"]),
            next_cursor=info["endCursor"] if info["hasNextPage"] else None,
        )

    def normalize(self, record: Mapping[str, Any]) -> dict[str, Any]:
        now = utcnow()
        tournament = record.get("tournament") or {}
        teams = [(team.get("baseInfo") or {}).get("name") for team in record["teams"]]
        return {
            "series_id": int(record["id"]),
            "tournament_id": int(tournament["id"]) if tournament.get("id") else None,
            "tournament_name": tournament.get("name"),
            "series_type": record.get("type"),
            "scheduled_at": _instant(record["startTimeScheduled"]),
            "team_1": teams[0] if teams else None,
            "team_2": teams[1] if len(teams) > 1 else None,
            "ingested_at": now,
            "refreshed_at": now,
        }

    def close(self) -> None:
        self._client.close()


class GridSeriesStates(TokenScanSource):
    """L'état final des rencontres du circuit d'élite. La file vit dans l'entrepôt."""

    def __init__(
        self,
        *,
        settings: Settings,
        client: GridClient | None = None,
        batch_size: int = STATE_BATCH,
    ) -> None:
        super().__init__(key=STATES_KEY, table=STATES, checks=STATE_CHECKS)
        self._client = client or GridClient(settings, min_interval=STATE_INTERVAL)
        self._batch_size = batch_size
        self._warehouse: Warehouse | None = None

    def attach(self, warehouse: Warehouse) -> None:
        self._warehouse = warehouse

    def pending(self, limit: int) -> list[int]:
        if self._warehouse is None:
            raise SourceError(f"{self.key} : aucun entrepôt attaché, la file est illisible")
        if not self._warehouse.table_exists(SERIES.qualified_name):
            raise SourceError(f"{self.key} : collecter d'abord {SERIES_KEY}")
        return [int(row[0]) for row in self._warehouse.query(_QUEUE, [*ELITE, limit])]

    def fetch(self, cursor: str | None) -> Page:
        del cursor  # la file se lit dans l'entrepôt, pas dans un jeton
        waiting = self.pending(self._batch_size + 1)
        records = []
        for series_id in waiting[: self._batch_size]:
            data = self._client.query(SERIES_STATE, _STATE_QUERY, {"id": str(series_id)})
            records.append({"series_id": series_id, "state": data.get("seriesState")})
        return Page(
            records=tuple(records),
            next_cursor="file" if len(waiting) > len(records) else None,
        )

    def normalize(self, record: Mapping[str, Any]) -> dict[str, Any]:
        now = utcnow()
        state = record["state"]
        if state is None:
            status = "missing"
        else:
            status = "finished" if state.get("finished") else "unfinished"
        started = (state or {}).get("startedAt")
        return {
            "series_id": record["series_id"],
            "status": status,
            "started_at": _instant(started) if started else None,
            "map_count": len((state or {}).get("games") or []),
            "document": json.dumps(state or {}, ensure_ascii=False),
            "ingested_at": now,
            "refreshed_at": now,
        }

    def close(self) -> None:
        self._client.close()


def _instant(value: str) -> datetime:
    return datetime.fromisoformat(value)
