"""La prédiction : ne jamais voir le futur, et publier ce que le script mesure."""

from __future__ import annotations

import json
import math
from dataclasses import replace
from datetime import datetime, timedelta

import pytest

from analysis.valorant_prediction import (
    BASE,
    GRIDS,
    OUTPUT,
    SPLIT,
    Match,
    Model,
    Prediction,
    Settings,
    Sheet,
    best,
    calibration,
    expected,
    load,
    quality,
    report,
    walk,
    wilson,
)

DEBUT = datetime(2026, 1, 1)
TOUT = Settings(
    margin=1.0, map_weight=1.0, form_weight=100.0, rating_weight=500.0, region_k=8.0
)
"""Tous les signaux allumés : c'est là qu'une fuite se cacherait."""


def _match(
    numero: int, equipes: tuple[str, str], score: tuple[int, int], heure: int | None = None
) -> Match:
    return Match(
        key=str(numero),
        played_at=DEBUT + timedelta(hours=24 * numero if heure is None else heure),
        tournament="Essai",
        teams=equipes,
        score=score,
        maps=(("Haven", score[0] > score[1]),),
        veto=("Haven",),
        sheets=tuple(
            Sheet(f"{equipe}{i}", equipe, 20, 15 + gagne, 15 - gagne, 140.0, 70.0, 0)
            for equipe, gagne in zip(equipes, score, strict=True)
            for i in range(5)
        ),
    )


def _inverse(match: Match) -> Match:
    return replace(
        match,
        score=match.score[::-1],
        maps=tuple((nom, not gagnee) for nom, gagnee in match.maps),
        sheets=tuple(replace(feuille, kills=feuille.deaths) for feuille in match.sheets),
    )


def test_aucune_prediction_ne_depend_d_un_resultat_a_venir() -> None:
    matchs, regions = load()
    coupe = len(matchs) // 2
    instant = matchs[coupe].played_at
    # Tout ce qui se joue à cet instant ou après change de vainqueur.
    truques = [_inverse(m) if m.played_at >= instant else m for m in matchs]

    vraies = walk(matchs, TOUT, regions)[0]
    fausses = walk(truques, TOUT, regions)[0]

    avant = [
        (a.probability, b.probability)
        for a, b in zip(vraies, fausses, strict=True)
        if a.match.played_at <= instant
    ]
    apres = [
        (a.probability, b.probability)
        for a, b in zip(vraies, fausses, strict=True)
        if a.match.played_at > instant
    ]
    assert len(avant) > coupe and all(a == b for a, b in avant)
    assert any(a != b for a, b in apres)


def test_deux_matchs_de_meme_heure_s_ignorent() -> None:
    matchs = [_match(1, ("A", "B"), (2, 0), 10), _match(2, ("A", "C"), (2, 0), 10)]
    assert [p.probability for p in walk(matchs, BASE, {})[0]] == [0.5, 0.5]


def test_les_reglages_ne_voient_pas_la_partie_de_mesure() -> None:
    matchs, regions = load()
    truques = [_inverse(m) if m.played_at >= SPLIT else m for m in matchs]
    for nom, grille in GRIDS.items():
        attendu = best(matchs, BASE, grille, regions)
        assert best(truques, BASE, grille, regions) == attendu, nom


def test_un_elo_se_lit_dans_les_deux_sens() -> None:
    assert expected(0) == 0.5
    assert expected(400) == pytest.approx(10 / 11)
    _, modele = walk([_match(1, ("A", "B"), (2, 0))], TOUT, {"A": "emea", "B": "china"})
    aller = modele.predict("A", "B", ("Haven",))
    assert aller > 0.5
    assert aller + modele.predict("B", "A", ("Haven",)) == pytest.approx(1)


def test_ce_qu_une_equipe_gagne_l_autre_le_perd() -> None:
    matchs, regions = load()
    _, modele = walk(matchs, BASE, regions)
    assert sum(modele.elo.values()) == pytest.approx(1500 * len(modele.elo))


def test_le_rating_est_neutre_sans_feuille() -> None:
    modele = Model(TOUT, {})
    modele.learn(_match(1, ("A", "B"), (2, 0)))
    assert modele.rating("A") > 1 > modele.rating("B")
    modele.learn(replace(_match(2, ("A", "C"), (2, 0)), sheets=()))
    assert modele.rating("A") == modele.rating("C") == modele.rating("inconnue") == 1


def test_les_mesures_sur_un_cas_calcule_a_la_main() -> None:
    gagne, perdu = _match(1, ("A", "B"), (2, 0)), _match(2, ("A", "B"), (0, 2))
    trouve = quality([Prediction(gagne, 0.8, 9), Prediction(perdu, 0.6, 9)])
    assert trouve == {
        "accuracy": 0.5,
        "log_loss": round(-(math.log(0.8) + math.log(0.4)) / 2, 4),
        "brier": 0.2,
    }
    # 0,3 pour A, c'est 0,7 pour B : la calibration lit toujours le favori.
    [ligne] = calibration([Prediction(gagne, 0.7, 9), Prediction(perdu, 0.3, 9)])
    assert (ligne["matches"], ligne["announced"], ligne["observed"]) == (2, 0.7, 1.0)
    assert wilson(5, 10) == pytest.approx((0.2366, 0.7634), abs=1e-4)


def test_le_fichier_publie_est_celui_que_le_script_calcule() -> None:
    """Rouge après un export : relancer analysis/valorant_prediction.py."""
    publie = json.loads(OUTPUT.read_text(encoding="utf-8"))
    assert publie == report(*load())

    modeles = {modele["name"]: modele for modele in publie["models"]}
    assert modeles["base"]["log_loss"] < modeles["chance"]["log_loss"] == 0.6931
    assert sum(ligne["matches"] for ligne in publie["calibration"]) == publie["test_matches"]
    assert len({equipe["team"] for equipe in publie["teams"]}) == len(publie["teams"]) > 40
