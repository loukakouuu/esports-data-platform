"""Les matchs écrits dans la page de leur tournoi, et le flux qui les rapporte.

Le wikitexte est composé à la main, dans la forme exacte des pages de la ligue
chinoise : tableau, liste de matchs, sous-page de poules, carte non jouée.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

import httpx
import pytest

from ingestion.core import quality, runner
from ingestion.core.config import Settings
from ingestion.core.http import HttpClient
from ingestion.core.source import SourceError
from ingestion.core.warehouse import Warehouse
from ingestion.sources.embedded_match import (
    embedded_matches,
    parse_embedded_match,
    standings_pages,
)
from ingestion.sources.liquipedia import TABLE as TOURNAMENTS
from ingestion.sources.liquipedia import VALORANT
from ingestion.sources.liquipedia_matches import (
    EMBEDDED,
    EMBEDDED_CHECKS,
    LINKS,
    LiquipediaEmbeddedMatches,
    LiquipediaMatchPages,
)
from ingestion.sources.wikitext import find_templates
from tests.test_liquipedia_matches import HIER, FakeMatchWiki, lien, tournoi

LIGUE = "VCT/2026/China League/Stage 1"
POULES = f"{LIGUE}/Group Stage"
FINALE = "Match:ID CnFinal R01-M001"
POULE = "Match:ID CnPoule 0002"


def _joueurs(side: int, prefixe: str) -> str:
    return "".join(
        f"|t{side}p{place}={{{{PSI|player={prefixe}{place}|agent=kayo|kills={10 + place}"
        f"|deaths=9|assists=4|acs={200 + place}}}}}\n"
        for place in range(1, 6)
    )


CARTE = f"""{{{{Map
{_joueurs(1, "au")}{_joueurs(2, "bo")}
|t1firstside=atk|t1atk=7|t1def=5|t2atk=7|t2def=5
|t1firstsideot=def|t1otatk=1|t1otdef=2|t2otatk=0|t2otdef=1
|map=Split|finished=true}}}}"""

MATCH = f"""{{{{Match|date=January 23, 2026 - 17:00 {{{{Abbr/CST}}}}|mvp=au1
|opponent1={{{{TeamOpponent|xlg}}}}|opponent2={{{{TeamOpponent|EDward Gaming}}}}
|mapveto={{{{MapVeto|firstpick=2|types=ban,pick,ban,decider|t1map1=Haven|t2map1=Lotus
|t1map2=Split|t2map2=Bind|t1map3=-|t2map3=-|decider=Pearl}}}}
|map1={CARTE}
|map2={{{{Map|map=Bind|score1=13|score2=7|finished=true}}}}
|map3={{{{Map|map=Pearl|finished=skip}}}}
}}}}"""

PAGE_LIGUE = f"""{{{{ShowStandings|page={POULES}|index=0}}}}
{{{{ShowStandings|page={POULES}|index=1}}}}
{{{{Bracket|Bracket/2|id=CnFinal|R1M1header=Finale|R1M1={MATCH}}}}}"""
PAGE_POULES = f"{{{{Matchlist|id=CnPoule|M1header=July 9|M1={MATCH}|M2={MATCH}}}}}"


# -- Lecture ----------------------------------------------------------------


def test_un_nom_de_modele_est_pris_en_entier() -> None:
    texte = "{{Matchlist|a}} {{match|b={{Match|c}}}} {{Match|d}} {{Match|ouvert"
    assert find_templates(texte, "Match") == ["match|b={{Match|c}}", "Match|d"]


def test_chaque_match_porte_le_titre_que_le_wiki_lui_donne() -> None:
    assert [titre for titre, _ in embedded_matches(PAGE_LIGUE)] == [FINALE]
    assert [titre for titre, _ in embedded_matches(PAGE_POULES)] == [
        "Match:ID CnPoule 0001",
        POULE,
    ]
    assert standings_pages(PAGE_LIGUE) == [POULES]


def test_une_sous_page_saisie_avec_des_soulignes_se_rattache_a_son_tournoi() -> None:
    """MediaWiki rend le titre avec des espaces : la clé doit être la même."""
    saisie = "{{ShowStandings|page=" + POULES.replace(" ", "_") + "}}"

    assert standings_pages(saisie) == [POULES]


def test_un_match_ecrit_a_la_main_rend_le_document_d_une_page() -> None:
    document = parse_embedded_match(MATCH)

    assert document["status"] == "finished"
    assert [equipe["page"] for equipe in document["teams"]] == ["xlg", "EDward Gaming"]
    # 17 h à Pékin.
    assert document["played_at_epoch"] == datetime(2026, 1, 23, 9, tzinfo=UTC).timestamp()
    assert document["score"] == [2, 0]  # la troisième carte, sautée, ne compte pas
    split, bind = document["maps"]
    assert split["score"] == [15, 13]
    assert split["halves"] == [
        [
            {"side": "atk", "rounds": 7},
            {"side": "def", "rounds": 5},
            {"side": "def", "rounds": 2},
            {"side": "atk", "rounds": 1},
        ],
        [
            {"side": "def", "rounds": 5},
            {"side": "atk", "rounds": 7},
            {"side": "atk", "rounds": 0},
            {"side": "def", "rounds": 1},
        ],
    ]
    assert (bind["score"], bind["halves"], bind["players"]) == ([13, 7], [[], []], [])
    assert len(split["players"]) == 10
    # Rien de ce que la source tait n'est inventé : ni ADR, ni KAST, ni premiers kills.
    assert split["players"][0] == {
        "side": 1,
        "page": "Au1",
        "name": "au1",
        "agent": "KAY/O",
        "acs": 201,
        "kills": 11,
        "deaths": 9,
        "assists": 4,
    }


def test_le_veto_alterne_a_partir_de_l_equipe_qui_commence() -> None:
    veto = parse_embedded_match(MATCH)["veto"]
    assert [(etape["action"], etape["map"], etape["side"]) for etape in veto] == [
        ("ban", "Lotus", 2),
        ("ban", "Haven", 1),
        ("pick", "Bind", 2),
        ("pick", "Split", 1),
        ("decider", "Pearl", None),
    ]


@pytest.mark.parametrize(
    ("date", "attendu"),
    [
        ("2026-05-01 17:00 {{Abbr/CST}}", datetime(2026, 5, 1, 9, tzinfo=UTC)),
        ("March 18, 2024 - 16:00 {{Abbr/CET}}", datetime(2024, 3, 18, 15, tzinfo=UTC)),
        ("May 1, 2024 - 17:00 {{Abbr/CEST}}", datetime(2024, 5, 1, 15, tzinfo=UTC)),
        ("April 6, 2024 - 17:00 {{Abbr/KST}}", datetime(2024, 4, 6, 8, tzinfo=UTC)),
        ("April 6, 2024 - 14:00 {{Abbr/PDT}}", datetime(2024, 4, 6, 21, tzinfo=UTC)),
        ("February 16, 2024 - 14:00 {{Abbr/PST}}", datetime(2024, 2, 16, 22, tzinfo=UTC)),
        ("May 1, 2026 - 17:00 {{Abbr/UTC}}", datetime(2026, 5, 1, 17, tzinfo=UTC)),
        ("May 1, 2026 - 17:00 {{Abbr/XYZ}}", None),
        ("May 1, 2026", None),
    ],
)
def test_une_date_se_lit_sous_ses_deux_formes(date: str, attendu: datetime | None) -> None:
    lu = parse_embedded_match(f"{{{{Match|date={date}}}}}")["played_at_epoch"]
    assert lu == (attendu.timestamp() if attendu else None)


def test_un_match_a_venir_n_est_pas_termine() -> None:
    document = parse_embedded_match(
        "{{Match|opponent1={{TeamOpponent|xlg}}|map1={{Map|map=}}}}"
    )
    assert (document["status"], document["score"], document["maps"]) == ("unknown", None, [])


def test_un_pseudo_homonyme_garde_sa_page_et_perd_sa_parenthese() -> None:
    carte = "{{Map|t1p1={{PSI|player=glacier_(Taiwanese player)|agent=sova}}|finished=true}}"
    (joueur,) = parse_embedded_match(f"{{{{Match|map1={carte}}}}}")["maps"][0]["players"]
    assert (joueur["page"], joueur["name"]) == ("Glacier (Taiwanese player)", "glacier")


# -- Collecte ---------------------------------------------------------------


class FakePages:
    """Rend le wikitexte des pages demandées, et retient ce qu'on a demandé."""

    def __init__(self, pages: dict[str, str]) -> None:
        self.pages = pages
        self.asked: list[list[str]] = []

    def handle(self, request: httpx.Request) -> httpx.Response:
        titles = request.url.params["titles"].split("|")
        self.asked.append(titles)
        pages: list[dict[str, Any]] = [
            {
                "title": title,
                "revisions": [{"revid": 7, "slots": {"main": {"content": self.pages[title]}}}],
            }
            if title in self.pages
            else {"title": title, "missing": True}
            for title in titles
        ]
        return httpx.Response(200, json={"query": {"pages": pages}})

    def http_client(self) -> HttpClient:
        return HttpClient(
            user_agent="tests",
            client=httpx.Client(transport=httpx.MockTransport(self.handle)),
            sleeper=lambda _: None,
        )


def collecter_la_ligue(warehouse: Warehouse, settings: Settings) -> FakePages:
    """Deux matchs désignés par un tournoi, sans page à eux, puis lus dans la sienne."""
    warehouse.ensure_table(TOURNAMENTS)
    warehouse.upsert(TOURNAMENTS, [{**tournoi(77, "S-Tier", HIER), "page_title": LIGUE}])
    warehouse.ensure_table(LINKS)
    warehouse.upsert(LINKS, [lien(77, FINALE), lien(77, POULE)])
    absentes = LiquipediaMatchPages(
        VALORANT, settings=settings, client=FakeMatchWiki().http_client()
    )
    runner.run(absentes, warehouse, max_pages=10)
    absentes.close()

    pages = FakePages({LIGUE: PAGE_LIGUE, POULES: PAGE_POULES})
    for _ in range(2):  # la seconde passe ne doit rien redemander
        with LiquipediaEmbeddedMatches(
            VALORANT, settings=settings, client=pages.http_client()
        ) as source:
            runner.run(source, warehouse, max_pages=10)
    return pages


def test_les_matchs_sans_page_se_lisent_en_deux_requetes(
    warehouse: Warehouse, settings: Settings
) -> None:
    pages = collecter_la_ligue(warehouse, settings)

    assert pages.asked == [[LIGUE], [POULES]]
    lignes = warehouse.query(
        f"SELECT page_title, tournament_page, source_page, team_1, score_1, score_2, "
        f"map_count FROM {EMBEDDED.qualified_name} ORDER BY page_title"
    )
    # Le premier match de poule n'est désigné par aucun lien : il n'entre pas.
    assert lignes == [
        (FINALE, LIGUE, LIGUE, "xlg", 2, 0, 2),
        (POULE, LIGUE, POULES, "xlg", 2, 0, 2),
    ]
    assert not quality.has_blocking_failure(quality.run_checks(warehouse, EMBEDDED_CHECKS))


def test_sans_les_pages_de_match_la_file_dit_quoi_collecter(
    warehouse: Warehouse, settings: Settings
) -> None:
    source = LiquipediaEmbeddedMatches(
        VALORANT, settings=settings, client=FakePages({}).http_client()
    )
    with pytest.raises(SourceError, match="aucun entrepôt"):
        source.pending()
    source.attach(warehouse)
    with pytest.raises(SourceError, match="n'existe pas encore"):
        source.pending()
    source.close()
    assert not warehouse.table_exists(EMBEDDED.qualified_name)
