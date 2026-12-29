"""Prédit les matchs Valorant du circuit principal, et mesure ce que ça vaut.

    uv run python analysis/valorant_prediction.py            # mesure et écrit le JSON du site
    uv run python analysis/valorant_prediction.py --mesure   # mesure seulement

Le script lit les tables publiées dans `site/data`, pas l'entrepôt : quiconque
clone le dépôt peut refaire le calcul. À relancer après `export_site.py`.

Le modèle est un Elo dont l'unité est le joueur. Une équipe vaut la moyenne de ceux
qu'elle aligne ; tous gagnent ou perdent les mêmes points à la fin du match. Un joueur
transféré emporte son niveau, et un joueur retiré a compté pour ceux qu'il a croisés.

Le protocole :

- les matchs sont parcourus dans l'ordre ; chaque probabilité est calculée avant
  que le résultat ne soit appris, et deux matchs de même heure s'ignorent ;
- la composition est celle du match prédit, connue avant son coup d'envoi ;
- les réglages se choisissent sur l'avant-dernière saison, la qualité se mesure sur
  la dernière, en entier ;
- le même Elo, tenu par équipe, sert de comparaison, avec puis sans les saisons passées.

Ce que ce protocole ne dit pas : les matchs de 2026 avaient déjà servi à juger le
modèle précédent. Ils n'ont choisi aucun réglage, mais la vraie confirmation viendra
d'une saison neuve.

Aucun usage pour des paris : les conditions de GRID et de Riot l'interdisent.
"""

from __future__ import annotations

import argparse
import itertools
import json
import math
from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any

import duckdb

from ingestion.core.config import PROJECT_ROOT

DATA = PROJECT_ROOT / "site" / "data"
OUTPUT = DATA / "prediction.json"

MIN_MATCHES = 5
"""Matchs joués dans la saison pour figurer au classement, et fin de son « début »."""

START = 1500.0
SCALE = 400 / math.log(10)
"""L'échelle usuelle de l'Elo : 400 points valent dix contre un."""


@dataclass(frozen=True, slots=True)
class Match:
    key: str
    played_at: datetime
    season: int
    teams: tuple[str, str]
    lineups: tuple[tuple[str, ...], tuple[str, ...]]
    won: bool
    """La première équipe a gagné."""


@dataclass(frozen=True, slots=True)
class Settings:
    by_player: bool
    k: float
    carry: float
    """Part de l'écart à 1 500 gardée d'une saison à l'autre : 0 repart de zéro."""
    newcomer: float = START
    """Niveau de qui n'a encore jamais joué."""

    def members(self, team: str, lineup: tuple[str, ...]) -> tuple[str, ...]:
        """Ceux qui portent les points. Un Elo d'équipe n'est qu'une équipe d'un seul membre."""
        return lineup if self.by_player else (team,)


PREVIOUS = Settings(by_player=False, k=24.0, carry=0.0)
"""L'ancien modèle du site : un Elo d'équipe, qui oublie tout entre deux saisons."""

_KS = (16.0, 24.0, 32.0, 40.0, 56.0, 72.0)
_CARRIES = (0.5, 0.75, 1.0)
GRIDS: dict[str, tuple[Settings, ...]] = {
    "team": tuple(Settings(False, k, carry) for k in _KS for carry in _CARRIES),
    "player": tuple(
        Settings(True, k, carry, newcomer)
        for k in _KS
        for carry in _CARRIES
        for newcomer in (START, 1450.0, 1400.0)
    ),
}
"""Peu de valeurs, larges : une grille fine se réglerait sur le bruit."""


@dataclass(slots=True)
class Prediction:
    match: Match
    probability: float
    """Chance de la première équipe, estimée avant le match."""
    experience: int
    """Matchs déjà joués cette saison par la moins avancée des deux équipes."""


@dataclass(slots=True)
class Model:
    """L'état du modèle après les matchs qu'il a appris, et rien de plus."""

    settings: Settings
    elo: dict[str, float] = field(default_factory=dict)
    played: dict[str, int] = field(default_factory=lambda: defaultdict(int))
    lineup: dict[str, tuple[str, ...]] = field(default_factory=dict)
    season: int | None = None

    def open(self, season: int) -> None:
        """Change de saison : les écarts se resserrent, le niveau passé pesant moins."""
        if self.season is not None and season != self.season:
            for name, value in self.elo.items():
                self.elo[name] = START + (value - START) * self.settings.carry
            self.played.clear()
        self.season = season

    def strength(self, team: str, lineup: tuple[str, ...]) -> float:
        members = self.settings.members(team, lineup)
        return mean([self.elo.get(name, self.settings.newcomer) for name in members])

    def predict(self, match: Match) -> float:
        first, second = (
            self.strength(team, lineup)
            for team, lineup in zip(match.teams, match.lineups, strict=True)
        )
        return expected(first - second)

    def learn(self, match: Match, probability: float) -> None:
        """Apprend un résultat. L'ordre d'appel est tout ce qui protège du futur."""
        change = self.settings.k * (match.won - probability)
        for team, lineup, sign in zip(match.teams, match.lineups, (1, -1), strict=True):
            for name in self.settings.members(team, lineup):
                current = self.elo.get(name, self.settings.newcomer)
                self.elo[name] = current + sign * change
            self.played[team] += 1
            self.lineup[team] = lineup


def expected(gap: float) -> float:
    return 1 / (1 + math.exp(-gap / SCALE))


def walk(matches: Iterable[Match], settings: Settings) -> tuple[list[Prediction], Model]:
    """Prédit puis apprend, heure par heure."""
    model = Model(settings)
    predictions = []
    ordered = sorted(matches, key=lambda match: (match.played_at, match.key))
    for _, group in itertools.groupby(ordered, key=lambda match: match.played_at):
        simultaneous = list(group)
        model.open(simultaneous[0].season)
        found = [
            Prediction(
                match, model.predict(match), min(model.played[team] for team in match.teams)
            )
            for match in simultaneous
        ]
        for prediction in found:
            model.learn(prediction.match, prediction.probability)
        predictions += found
    return predictions, model


def losses(predictions: Iterable[Prediction]) -> list[float]:
    """Perte logarithmique de chaque prédiction : 0,693 pour un pile ou face."""
    return [-math.log(p.probability if p.match.won else 1 - p.probability) for p in predictions]


def of_season(predictions: Iterable[Prediction], season: int) -> list[Prediction]:
    return [p for p in predictions if p.match.season == season]


def mean(values: Sequence[float]) -> float:
    return sum(values) / len(values)


def paired(
    reference: Sequence[Prediction], candidate: Sequence[Prediction]
) -> dict[str, float]:
    """Gain moyen du candidat, match à match, et son erreur type."""
    pairs = zip(losses(reference), losses(candidate), strict=True)
    gains = [before - after for before, after in pairs]
    average = mean(gains)
    variance = sum((gain - average) ** 2 for gain in gains) / (len(gains) - 1)
    return {"gain": round(average, 4), "error": round(math.sqrt(variance / len(gains)), 4)}


def best(matches: Sequence[Match], grid: Sequence[Settings], season: int) -> Settings:
    """Le meilleur réglage d'une grille sur une saison. Les suivantes ne sont pas même lues."""
    past = [match for match in matches if match.season <= season]
    return min(
        grid, key=lambda settings: mean(losses(of_season(walk(past, settings)[0], season)))
    )


def quality(predictions: Sequence[Prediction]) -> dict[str, float]:
    """Exactitude, perte logarithmique et score de Brier. Un 50 % pile vaut un demi-point."""
    right = [
        0.5 if p.probability == 0.5 else float((p.probability > 0.5) == p.match.won)
        for p in predictions
    ]
    return {
        "accuracy": round(mean(right), 4),
        "log_loss": round(mean(losses(predictions)), 4),
        "brier": round(mean([(p.probability - p.match.won) ** 2 for p in predictions]), 4),
    }


BINS = (0.5, 0.55, 0.6, 0.65, 0.7, 1.0)


def wilson(won: int, total: int, z: float = 1.96) -> tuple[float, float]:
    """L'intervalle à 95 % d'une proportion, tenable sur de petits effectifs."""
    share = won / total
    base = 1 + z * z / total
    center = (share + z * z / (2 * total)) / base
    half = z * math.sqrt(share * (1 - share) / total + z * z / (4 * total * total)) / base
    return center - half, center + half


def calibration(predictions: Sequence[Prediction]) -> list[dict[str, float]]:
    """Quand le modèle annonce 60 % au favori, le favori gagne-t-il 60 fois sur cent ?"""
    favourites = [
        (p.probability, p.match.won)
        if p.probability >= 0.5
        else (1 - p.probability, not p.match.won)
        for p in predictions
    ]
    rows = []
    for low, high in itertools.pairwise(BINS):
        found = [item for item in favourites if low <= item[0] < high]
        if not found:
            continue
        won = sum(item[1] for item in found)
        least, most = wilson(won, len(found))
        rows.append(
            {
                "from": low,
                "to": high,
                "matches": len(found),
                "announced": round(mean([item[0] for item in found]), 4),
                "observed": round(won / len(found), 4),
                "low": round(least, 4),
                "high": round(most, 4),
            }
        )
    return rows


def report(matches: Sequence[Match], regions: dict[str, str]) -> dict[str, Any]:
    """Tout ce que la page affiche. Le même calcul donne toujours le même contenu."""
    season = max(match.season for match in matches)
    tuning = season - 1
    settings = {
        "previous": PREVIOUS,
        **{name: best(matches, grid, tuning) for name, grid in GRIDS.items()},
    }
    walks = {name: walk(matches, chosen) for name, chosen in settings.items()}
    parts = {
        name: {year: of_season(found, year) for year in (tuning, season)}
        for name, (found, _) in walks.items()
    }
    test = parts["player"][season]
    model = walks["player"][1]
    last = {
        team: match.played_at
        for match in sorted(matches, key=lambda match: match.played_at)
        for team in match.teams
    }
    # Les compteurs repartent à chaque saison : seules restent les équipes de celle-ci.
    ranked = {
        team: model.strength(team, model.lineup[team])
        for team, played in model.played.items()
        if played >= MIN_MATCHES
    }

    def stage(name: str, *, early: bool) -> dict[str, Any]:
        """Avant que les deux équipes aient leurs cinq matchs, puis après."""
        before, after = (
            [p for p in parts[of][season] if (p.experience < MIN_MATCHES) == early]
            for of in ("previous", "player")
        )
        return {
            "name": name,
            "matches": len(after),
            "previous": quality(before),
            "player": quality(after),
            **paired(before, after),
        }

    return {
        "last_match": max(match.played_at for match in matches).date().isoformat(),
        "season": season,
        "tuning_season": tuning,
        "first_season": min(match.season for match in matches),
        "min_matches": MIN_MATCHES,
        "matches": len(matches),
        "test_matches": len(test),
        "tuning_matches": len(parts["player"][tuning]),
        "players": len({name for match in matches for line in match.lineups for name in line}),
        "settings": {
            name: {"k": chosen.k, "carry": chosen.carry, "newcomer": chosen.newcomer}
            for name, chosen in settings.items()
        },
        "models": [
            {
                "name": "chance",
                **quality([Prediction(p.match, 0.5, p.experience) for p in test]),
            },
            *(
                {
                    "name": name,
                    **quality(parts[name][season]),
                    **(
                        {
                            "tuning": paired(parts["previous"][tuning], parts[name][tuning]),
                            "test": paired(parts["previous"][season], parts[name][season]),
                        }
                        if name != "previous"
                        else {}
                    ),
                }
                for name in settings
            ),
        ],
        "over_team": {
            name: paired(parts["team"][year], parts["player"][year])
            for name, year in (("tuning", tuning), ("test", season))
        },
        "stages": [stage("early", early=True), stage("later", early=False)],
        "calibration": calibration(test),
        "average": round(mean(list(ranked.values())), 1),
        "teams": [
            {
                "team": team,
                "region": regions.get(team),
                "strength": round(strength, 1),
                "players": list(model.lineup[team]),
                "matches": model.played[team],
                "last_match": last[team].date().isoformat(),
            }
            for team, strength in sorted(ranked.items(), key=lambda item: (-item[1], item[0]))
        ],
    }


def load(data: Path = DATA) -> tuple[list[Match], dict[str, str]]:
    """Les matchs du circuit principal depuis 2024, et la région de chaque équipe."""
    connection = duckdb.connect()

    def rows(sql: str) -> list[tuple[Any, ...]]:
        return connection.execute(sql).fetchall()

    def table(name: str) -> str:
        return f"'{(data / f'{name}.parquet').as_posix()}'"

    matches = [
        Match(
            key,
            played_at,
            season,
            (first, second),
            (tuple(ours.split(";")), tuple(theirs.split(";"))),
            won,
        )
        for key, played_at, season, first, second, ours, theirs, won in rows(
            "SELECT a.series_key, a.played_at, a.season, a.team, b.team, a.players, b.players, "
            f"a.won FROM {table('fct_lineup')} AS a JOIN {table('fct_lineup')} AS b "
            "ON a.series_key = b.series_key AND a.side = 1 AND b.side = 2 "
            "ORDER BY a.played_at, a.series_key"
        )
    ]
    regions = dict(rows(f"SELECT team, region FROM {table('dim_team')}"))
    return matches, regions


def main(arguments: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Prédit les matchs Valorant et se note")
    parser.add_argument("--mesure", action="store_true", help="n'écrit pas le JSON du site")
    options = parser.parse_args(arguments)
    found = report(*load())
    print(
        f"{found['matches']} matchs depuis {found['first_season']}, réglage sur "
        f"{found['tuning_season']}, mesure sur les {found['test_matches']} de {found['season']}"
    )
    print(
        f"{'modele':9} {'exact.':>7} {'perte':>7} {'Brier':>7}   gain au reglage, a la mesure"
    )
    for model in found["models"]:
        gains = ", ".join(
            f"{model[part]['gain']:+.4f} +/- {model[part]['error']:.4f}"
            for part in ("tuning", "test")
            if part in model
        )
        print(
            f"{model['name']:9} {model['accuracy']:7.3f} {model['log_loss']:7.4f} "
            f"{model['brier']:7.4f}   {gains}"
        )
    print("joueurs contre equipes :", found["over_team"])
    for row in found["stages"]:
        print(row)
    if options.mesure:
        return
    OUTPUT.write_text(
        json.dumps(found, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n"
    )
    print(OUTPUT)


if __name__ == "__main__":
    main()
