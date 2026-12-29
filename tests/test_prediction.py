"""La prédiction : ne jamais voir le futur, et publier ce que le script mesure."""

from __future__ import annotations

import json
import math
from dataclasses import replace
from datetime import datetime, timedelta

import pytest

from analysis.valorant_prediction import (
    GRIDS,
    OUTPUT,
    PREVIOUS,
    START,
    Match,
    Prediction,
    Settings,
    best,
    calibration,
    expected,
    load,
    quality,
    report,
    walk,
    wilson,
)

DEBUT = datetime(2025, 1, 1)
JOUEURS = Settings(by_player=True, k=40.0, carry=0.5, newcomer=1400.0)


def _cinq(nom: str) -> tuple[str, ...]:
    return tuple(f"{nom}{place}" for place in range(5))


def _match(
    heure: int, equipes: tuple[str, str], gagne: bool, cinqs: tuple[str, str] | None = None
) -> Match:
    joue = DEBUT + timedelta(hours=heure)
    ours, theirs = cinqs or equipes
    return Match(
        f"{heure}{equipes}", joue, joue.year, equipes, (_cinq(ours), _cinq(theirs)), gagne
    )


@pytest.mark.parametrize("reglage", [PREVIOUS, JOUEURS])
def test_aucune_prediction_ne_depend_d_un_resultat_a_venir(reglage: Settings) -> None:
    matchs, _ = load()
    coupe = len(matchs) // 2
    instant = matchs[coupe].played_at
    # Tout ce qui se joue à cet instant ou après change de vainqueur.
    truques = [replace(m, won=not m.won) if m.played_at >= instant else m for m in matchs]

    paires = list(zip(walk(matchs, reglage)[0], walk(truques, reglage)[0], strict=True))
    avant = [(a, b) for a, b in paires if a.match.played_at <= instant]
    apres = [(a, b) for a, b in paires if a.match.played_at > instant]

    assert len(avant) > coupe
    assert all(a.probability == b.probability for a, b in avant)
    assert any(a.probability != b.probability for a, b in apres)


def test_deux_matchs_de_meme_heure_s_ignorent() -> None:
    matchs = [_match(10, ("A", "B"), True), _match(10, ("A", "C"), True)]
    assert [p.probability for p in walk(matchs, JOUEURS)[0]] == [0.5, 0.5]


def test_les_reglages_ne_voient_pas_la_saison_de_mesure() -> None:
    matchs, _ = load()
    derniere = max(m.season for m in matchs)
    truques = [replace(m, won=not m.won) if m.season == derniere else m for m in matchs]
    for nom, grille in GRIDS.items():
        attendu = best(matchs, grille, derniere - 1)
        assert best(truques, grille, derniere - 1) == attendu, nom


def test_un_joueur_transfere_emporte_son_niveau() -> None:
    """Le cinq de A passe chez C : C devient favori, et A repart avec des inconnus."""
    passe = _match(1, ("A", "B"), True)
    transfert = _match(2, ("C", "A"), True, cinqs=("A", "nouveau"))

    par_joueur = walk([passe, transfert], JOUEURS)[0][1].probability
    par_equipe = walk([passe, transfert], PREVIOUS)[0][1].probability

    assert par_joueur > 0.5 > par_equipe


def test_une_nouvelle_saison_resserre_les_niveaux() -> None:
    _, modele = walk([_match(1, ("A", "B"), True)], JOUEURS)
    avant = modele.elo["A0"]
    modele.open(2025)
    assert modele.elo["A0"] == avant
    modele.open(2026)
    assert modele.elo["A0"] == pytest.approx(START + (avant - START) / 2)
    assert not modele.played

    _, oublieux = walk([_match(1, ("A", "B"), True)], PREVIOUS)
    oublieux.open(2026)
    assert set(oublieux.elo.values()) == {START}


def test_un_elo_se_lit_dans_les_deux_sens() -> None:
    assert expected(0) == 0.5
    assert expected(400) == pytest.approx(10 / 11)
    assert expected(120) + expected(-120) == pytest.approx(1)


def test_ce_qu_une_equipe_gagne_l_autre_le_perd() -> None:
    _, modele = walk([_match(h, ("A", "B"), h % 3 == 0) for h in range(20)], JOUEURS)
    assert sum(modele.elo.values()) == pytest.approx(1400 * 10)


def test_les_mesures_sur_un_cas_calcule_a_la_main() -> None:
    gagne, perdu = _match(1, ("A", "B"), True), _match(2, ("A", "B"), False)
    trouve = quality([Prediction(gagne, 0.8, 9), Prediction(perdu, 0.6, 9)])
    assert trouve == {
        "accuracy": 0.5,
        "log_loss": round(-(math.log(0.8) + math.log(0.4)) / 2, 4),
        "brier": 0.2,
    }
    # 0,3 pour A, c'est 0,7 pour B : la calibration lit toujours le favori.
    [ligne] = calibration([Prediction(gagne, 0.68, 9), Prediction(perdu, 0.32, 9)])
    assert (ligne["matches"], ligne["announced"], ligne["observed"]) == (2, 0.68, 1.0)
    assert wilson(5, 10) == pytest.approx((0.2366, 0.7634), abs=1e-4)


def test_chaque_rencontre_publiee_a_deux_cinqs() -> None:
    matchs, regions = load()
    assert {m.season for m in matchs} >= {2024, 2025, 2026}
    for match in matchs:
        ours, theirs = match.lineups
        assert min(len(ours), len(theirs)) >= 5, match.key
        assert not set(ours) & set(theirs), match.key
    recentes = {equipe for m in matchs if m.season == 2026 for equipe in m.teams}
    assert recentes <= set(regions)


def test_le_fichier_publie_est_celui_que_le_script_calcule() -> None:
    """Rouge après un export : relancer analysis/valorant_prediction.py."""
    publie = json.loads(OUTPUT.read_text(encoding="utf-8"))
    matchs, regions = load()
    assert publie == report(matchs, regions)

    modeles = {modele["name"]: modele for modele in publie["models"]}
    assert modeles["previous"]["log_loss"] < modeles["chance"]["log_loss"] == 0.6931
    assert sum(ligne["matches"] for ligne in publie["calibration"]) == publie["test_matches"]
    assert sum(ligne["matches"] for ligne in publie["stages"]) == publie["test_matches"]
    assert len({equipe["team"] for equipe in publie["teams"]}) == len(publie["teams"]) > 40
    # Une équipe disparue avant la dernière saison n'a rien à faire au classement.
    assert all(ligne["last_match"].startswith("2026") for ligne in publie["teams"])
