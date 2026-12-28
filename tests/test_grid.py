"""Les deux flux GRID, sur une doublure écrite à la main.

Aucune réponse réelle n'est versée au dépôt : les conditions de GRID sur la
redistribution ne sont pas publiées. La doublure reprend la forme observée.
"""

from __future__ import annotations

import json
from collections.abc import Iterator
from typing import Any

import httpx
import pytest

from ingestion.core import quality, runner
from ingestion.core.config import Settings
from ingestion.core.http import HttpClient
from ingestion.core.source import SourceError
from ingestion.core.state import StopReason
from ingestion.core.warehouse import Warehouse
from ingestion.sources.grid import (
    SERIES,
    STATES,
    GridClient,
    GridSeries,
    GridSeriesStates,
)

QUOTA = {
    "data": None,
    "errors": [
        {
            "message": "You have exceeded your rate limit, please try again later",
            "extensions": {"errorDetail": "ENHANCE_YOUR_CALM", "rateLimitResetsIn": "PT14S"},
        }
    ],
}


def rencontre(identifiant: int, tournoi: str, jour: str = "2026-03-06") -> dict[str, Any]:
    return {
        "id": str(identifiant),
        "type": "ESPORTS",
        "startTimeScheduled": f"{jour}T18:00:00Z",
        "tournament": {"id": "1", "name": tournoi},
        "teams": [{"baseInfo": {"name": "Rouge"}}, {"baseInfo": {"name": "Bleu"}}],
    }


def _joueur(identifiant: str, **valeurs: Any) -> dict[str, Any]:
    return {
        "id": identifiant,
        "kills": 0,
        "deaths": 0,
        "firstKill": False,
        "alive": True,
        "headshots": 0,
        "weaponKills": [],
        "damageDealtSources": [],
        **valeurs,
    }


def etat(identifiant: int) -> dict[str, Any]:
    """Une carte, deux manches, deux contre deux.

    Manche 1 : r1 tue b1 et b2 au Sheriff, r2 est mort ; r1 reste seul debout.
    Manche 2 : b1 tue r1 au Vandal, b2 blesse r2 au Sheriff sans le tuer.
    Un remplaçant, r3, figure sur la feuille sans jouer, comme GRID l'a montré.
    """
    sheriff = {"source": {"name": "sheriff"}, "damageAmount": 300, "occurrenceCount": 4}
    vandal = {"source": {"name": "vandal"}, "damageAmount": 150, "occurrenceCount": 1}
    blessure = {"source": {"name": "sheriff"}, "damageAmount": 55, "occurrenceCount": 1}
    mort = {"deaths": 1, "alive": False}
    r1 = _joueur(
        "r1",
        kills=2,
        firstKill=True,
        weaponKills=[{"weaponName": "sheriff", "count": 2}],
        damageDealtSources=[sheriff],
    )
    b1 = _joueur(
        "b1",
        kills=1,
        firstKill=True,
        weaponKills=[{"weaponName": "vandal", "count": 1}],
        damageDealtSources=[vandal],
    )
    manches = [
        (
            True,
            [r1, _joueur("r2", **mort), _joueur("r3")],
            [_joueur("b1", **mort), _joueur("b2", **mort)],
        ),
        (
            False,
            [_joueur("r1", **mort), _joueur("r2"), _joueur("r3")],
            [b1, _joueur("b2", damageDealtSources=[blessure])],
        ),
    ]
    equipes = {"R": ("Rouge", ["r1", "r2", "r3"]), "B": ("Bleu", ["b1", "b2"])}
    return {
        "id": str(identifiant),
        "finished": True,
        "startedAt": "2026-03-06T18:05:00Z",
        "teams": [],
        "games": [
            {
                "sequenceNumber": 1,
                "finished": True,
                "map": {"name": "haven"},
                "teams": [
                    {
                        "id": cle,
                        "name": nom,
                        "players": [
                            {"id": j, "name": j.upper(), "character": {"name": "sova"}}
                            for j in joueurs
                        ],
                    }
                    for cle, (nom, joueurs) in equipes.items()
                ],
                "segments": [
                    {
                        "type": "round",
                        "sequenceNumber": numero,
                        "finished": True,
                        "teams": [
                            {"id": "R", "side": "attacker", "won": gagne, "players": rouges},
                            {"id": "B", "side": "defender", "won": not gagne, "players": bleus},
                        ],
                    }
                    for numero, (gagne, rouges, bleus) in enumerate(manches, start=1)
                ],
            }
        ],
    }


def etat_de_ligue(identifiant: int) -> dict[str, Any]:
    """Une rencontre avec son score, comme la ligue chinoise : 1-0, carte 13-5.

    XLG attaque les douze premières manches et en gagne dix, puis trois en défense.
    La carte porte le nom que GRID donnait à Summit avant sa sortie.
    """
    gagnees = [True] * 10 + [False] * 2 + [False] * 3 + [True] * 3
    x1 = [_joueur("x1", kills=1, firstKill=True), _joueur("x2", kills=1)]
    e1 = [_joueur("e1", kills=1), _joueur("e2", kills=1)]
    equipes = [
        ("54395", "Xi Lai Gaming", 13, ["x1", "x2"]),
        ("359", "EDward Gaming", 5, ["e1", "e2"]),
    ]
    return {
        "id": str(identifiant),
        "finished": True,
        "startedAt": "2026-07-10T10:05:00Z",
        "teams": [
            {"id": "54395", "name": "Xi Lai Gaming", "score": 1, "won": True},
            {"id": "359", "name": "EDward Gaming", "score": 0, "won": False},
        ],
        "games": [
            {
                "sequenceNumber": 1,
                "finished": True,
                "map": {"name": "plummet"},
                "teams": [
                    {
                        "id": cle,
                        "name": nom,
                        "score": score,
                        "players": [
                            {"id": j, "name": j.upper(), "character": {"name": "sova"}}
                            for j in joueurs
                        ],
                    }
                    for cle, nom, score, joueurs in equipes
                ],
                "segments": [
                    {
                        "type": "round",
                        "sequenceNumber": numero,
                        "finished": True,
                        "teams": [
                            {
                                "id": "54395",
                                "side": "attacker" if numero <= 12 else "defender",
                                "won": gagne,
                                "players": x1,
                            },
                            {
                                "id": "359",
                                "side": "defender" if numero <= 12 else "attacker",
                                "won": not gagne,
                                "players": e1,
                            },
                        ],
                    }
                    for numero, gagne in enumerate(gagnees, start=1)
                ],
            }
        ],
    }


class FakeGrid:
    """Les deux services GraphQL : liste paginée, et état par identifiant."""

    def __init__(self, series: list[dict[str, Any]], *, page_size: int = 2) -> None:
        self.series = series
        self.page_size = page_size
        self.absents: set[int] = set()
        self.etats: dict[int, dict[str, Any]] = {}
        self.queued: list[dict[str, Any]] = []
        self.requests: list[httpx.Request] = []
        self.waits: list[float] = []

    def handle(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.queued:
            return httpx.Response(200, json=self.queued.pop(0))
        variables = json.loads(request.content)["variables"]
        if "id" in variables:
            numero = int(variables["id"])
            trouve = None if numero in self.absents else self.etats.get(numero, etat(numero))
            return httpx.Response(200, json={"data": {"seriesState": trouve}})
        debut = int(variables["after"] or 0)
        fin = debut + self.page_size
        body = {
            "pageInfo": {"hasNextPage": fin < len(self.series), "endCursor": str(fin)},
            "edges": [{"node": node} for node in self.series[debut:fin]],
        }
        return httpx.Response(200, json={"data": {"allSeries": body}})

    def client(self) -> GridClient:
        transport = httpx.Client(transport=httpx.MockTransport(self.handle))
        return GridClient(
            reglages(),
            min_interval=0.0,
            client=HttpClient(user_agent="test", client=transport),
            sleeper=self.waits.append,
        )

    def ingest(self, warehouse: Warehouse, *, max_pages: int = 10) -> StopReason:
        runner.run(
            GridSeries(settings=reglages(), client=self.client()), warehouse, max_pages=10
        )
        states = GridSeriesStates(settings=reglages(), client=self.client(), batch_size=1)
        return runner.run(states, warehouse, max_pages=max_pages).stop_reason


def reglages() -> Settings:
    base = Settings.from_env(use_dotenv=False)
    return Settings(
        warehouse_path=base.warehouse_path, user_agent="test", grid_api_key="cle-de-test"
    )


@pytest.fixture
def warehouse() -> Iterator[Warehouse]:
    with Warehouse.in_memory() as ouvert:
        yield ouvert


CIRCUIT = [
    rencontre(1, "VCT CN - Stage 1 2026 (Playoffs: Playoffs)"),
    rencontre(2, "Challengers NA - Split 1 2026"),
    rencontre(3, "VALORANT Masters - Masters Santiago (Swiss: Swiss)", "2026-03-07"),
    rencontre(4, "Champions - Champions Shanghai (Playoffs: Playoffs)", "2100-01-01"),
    rencontre(5, "Game Changers Championship - 2026 (Playoffs: Playoffs)"),
]


def test_la_liste_se_lit_page_par_page(warehouse: Warehouse) -> None:
    FakeGrid(CIRCUIT).ingest(warehouse)

    assert warehouse.count(SERIES.qualified_name) == 5


def test_seul_le_circuit_d_elite_deja_joue_est_lu(warehouse: Warehouse) -> None:
    """Ni les Challengers, ni les Game Changers, ni une rencontre à venir."""
    FakeGrid(CIRCUIT).ingest(warehouse)

    lus = warehouse.query(f"SELECT series_id FROM {STATES.qualified_name} ORDER BY 1")
    assert lus == [(1,), (3,)]


def test_relancer_ne_redemande_rien(warehouse: Warehouse) -> None:
    faux = FakeGrid(CIRCUIT)
    faux.ingest(warehouse)
    avant = len(faux.requests)

    faux.ingest(warehouse)

    assert len(faux.requests) - avant == 3  # la liste seulement, aucun état relu
    assert warehouse.count(STATES.qualified_name) == 2


def test_une_collecte_coupee_reprend_ou_elle_en_etait(warehouse: Warehouse) -> None:
    faux = FakeGrid(CIRCUIT)

    assert faux.ingest(warehouse, max_pages=1) is StopReason.PAGE_LIMIT
    assert warehouse.count(STATES.qualified_name) == 1
    faux.ingest(warehouse)

    assert warehouse.count(STATES.qualified_name) == 2


def test_un_etat_absent_est_retenu_comme_tel(warehouse: Warehouse) -> None:
    faux = FakeGrid(CIRCUIT)
    faux.absents = {1}
    faux.ingest(warehouse)

    statuts = dict(warehouse.query(f"SELECT series_id, status FROM {STATES.qualified_name}"))
    assert statuts == {1: "missing", 3: "finished"}


def test_un_quota_annonce_en_200_est_attendu() -> None:
    faux = FakeGrid(CIRCUIT)
    faux.queued = [QUOTA]

    page = GridSeries(settings=reglages(), client=faux.client()).fetch(None)

    assert len(page.records) == 2
    assert faux.waits == [15.0]  # les 14 s annoncées, plus une de marge


def test_une_autre_erreur_graphql_arrete_tout() -> None:
    faux = FakeGrid(CIRCUIT)
    faux.queued = [{"errors": [{"message": "Validation error"}]}]

    with pytest.raises(SourceError, match="Validation error"):
        GridSeries(settings=reglages(), client=faux.client()).fetch(None)


def test_la_cle_part_en_en_tete_et_nulle_part_ailleurs() -> None:
    faux = FakeGrid(CIRCUIT)
    GridSeries(settings=reglages(), client=faux.client()).fetch(None)

    requete = faux.requests[0]
    assert requete.headers["x-api-key"] == "cle-de-test"
    assert "cle-de-test" not in str(requete.url)
    assert b"cle-de-test" not in requete.content


def test_sans_cle_le_flux_dit_quoi_faire() -> None:
    sans_cle = Settings.from_env(use_dotenv=False)

    with pytest.raises(SourceError, match="GRID_API_KEY"):
        GridClient(
            Settings(warehouse_path=sans_cle.warehouse_path, user_agent="test"),
            min_interval=0.0,
        )


def test_les_attentes_passent_sur_la_collecte(warehouse: Warehouse) -> None:
    faux = FakeGrid(CIRCUIT)
    faux.ingest(warehouse)
    source = GridSeriesStates(settings=reglages(), client=faux.client())

    resultats = quality.run_checks(warehouse, source.checks)

    assert all(resultat.violations == 0 for resultat in resultats)
