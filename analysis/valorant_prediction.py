"""Prédit les matchs Valorant du circuit principal, et mesure ce que ça vaut.

    uv run python analysis/valorant_prediction.py            # mesure et écrit le JSON du site
    uv run python analysis/valorant_prediction.py --mesure   # mesure seulement

Le script lit les tables publiées dans `site/data`, pas l'entrepôt : quiconque
clone le dépôt peut refaire le calcul. À relancer après `export_site.py`.

Le protocole :

- les matchs sont parcourus dans l'ordre ; chaque probabilité est calculée avant
  que le résultat ne soit appris, et deux matchs de même heure s'ignorent ;
- les réglages se choisissent sur les matchs d'avant `SPLIT`, la qualité se
  mesure sur les suivants ;
- le modèle de départ est un Elo sans réglage. Un signal ne s'y ajoute que si son
  gain de perte logarithmique dépasse une erreur type deux fois : au réglage,
  puis sur la suite de la saison. Sinon le modèle reste simple.

La seconde partie peut donc écarter un signal, jamais en choisir un. Deux points
ont été revus après une première lecture des résultats : la grille du Rating,
élargie, et le Rating neutre des équipes sans feuilles. Aucun n'a changé la
conclusion.

Aucun usage pour des paris : les conditions de GRID et de Riot l'interdisent.
"""

from __future__ import annotations

import argparse
import itertools
import json
import math
from collections import defaultdict, deque
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field, replace
from datetime import datetime
from pathlib import Path
from typing import Any

import duckdb

from ingestion.core.config import PROJECT_ROOT

DATA = PROJECT_ROOT / "site" / "data"
OUTPUT = DATA / "prediction.json"

SPLIT = datetime(2026, 7, 1)
"""Entre Masters London et l'Esports World Cup : aucun tournoi n'est coupé en deux."""

MIN_MATCHES = 5
"""Matchs déjà joués par chaque équipe pour qu'une prédiction soit notée."""

START = 1500.0
SCALE = 400 / math.log(10)
"""L'échelle usuelle de l'Elo : 400 points valent dix contre un."""

RATING_PRIOR = 200
"""Manches d'un joueur moyen ajoutées à chacun : peu de manches, peu d'écart."""

RECENT = 5
"""Matchs que regarde la forme."""


@dataclass(frozen=True, slots=True)
class Sheet:
    """Ce qu'un joueur a fait sur une carte, en totaux."""

    player: str
    team: str
    rounds: int
    kills: int
    deaths: int
    adr: float
    kast: float
    opening: int


@dataclass(frozen=True, slots=True)
class Match:
    key: str
    played_at: datetime
    tournament: str
    teams: tuple[str, str]
    score: tuple[int, int]
    maps: tuple[tuple[str, bool], ...] = ()
    """Les cartes jouées, et si la première équipe les a gagnées."""
    veto: tuple[str, ...] = ()
    """Les cartes retenues au veto, connues avant la première manche."""
    sheets: tuple[Sheet, ...] = ()

    @property
    def won(self) -> bool:
        return self.score[0] > self.score[1]


@dataclass(frozen=True, slots=True)
class Settings:
    """Un poids nul éteint le signal : le modèle de base n'en a aucun."""

    k: float = 24.0
    margin: float = 0.0
    """Part du gain qui dépend de l'écart de cartes : 0 l'ignore."""
    map_weight: float = 0.0
    form_weight: float = 0.0
    rating_weight: float = 0.0
    region_k: float = 0.0


BASE = Settings()
"""L'Elo de base, sans aucun réglage : le modèle à battre."""


@dataclass(slots=True)
class Prediction:
    match: Match
    probability: float
    """Chance de la première équipe, estimée avant le match."""
    experience: int
    """Matchs déjà joués par la moins expérimentée des deux."""


@dataclass(slots=True)
class Model:
    """L'état du modèle après les matchs qu'il a appris, et rien de plus."""

    settings: Settings
    regions: dict[str, str]
    elo: dict[str, float] = field(default_factory=lambda: defaultdict(lambda: START))
    region_elo: dict[str, float] = field(default_factory=lambda: defaultdict(float))
    map_offset: dict[tuple[str, str], float] = field(default_factory=lambda: defaultdict(float))
    recent: dict[str, deque[float]] = field(
        default_factory=lambda: defaultdict(lambda: deque(maxlen=RECENT))
    )
    lineup: dict[str, tuple[str, ...]] = field(default_factory=dict)
    totals: dict[str, list[float]] = field(
        default_factory=lambda: defaultdict(lambda: [0.0] * 6)
    )
    circuit: list[float] = field(default_factory=lambda: [0.0] * 6)
    played: dict[str, int] = field(default_factory=lambda: defaultdict(int))
    uncovered: set[str] = field(default_factory=set)
    """Équipes dont au moins un match est sans feuille de joueur."""

    def strength(self, team: str) -> float:
        """L'Elo de l'équipe, plus celui de sa région s'il sert."""
        return self.elo[team] + self.region_elo[self.regions.get(team, "")]

    def form(self, team: str) -> float:
        """Résultats récents au-dessus de l'attendu, de -1 à 1."""
        results = self.recent[team]
        return sum(results) / RECENT

    def rating(self, team: str) -> float:
        """Rating moyen du dernier cinq aligné, d'après les seuls matchs appris.

        Il est neutre, à 1, dès qu'un match de l'équipe est sans feuille. C'est le cas
        de la ligue chinoise : ses équipes n'ont de feuille complète que face aux meilleures du
        monde, et les plus fortes seraient pénalisées d'y être allées.

        La formule est celle de `fct_player_map`. La colonne publiée ne convient
        pas ici : ses moyennes de circuit portent sur la saison entière, donc sur
        des matchs que le modèle ne doit pas encore connaître.
        """
        players = self.lineup.get(team)
        if not players or team in self.uncovered:
            return 1.0
        mean = [value / self.circuit[0] for value in self.circuit]
        scores = []
        for player in players:
            rounds, kills, deaths, damage, kast, opening = self.totals[player]
            score = (
                0.35 * kills / mean[1]
                + 0.15 * (rounds - deaths) / (1 - mean[2])
                + 0.20 * damage / mean[3]
                + 0.30 * kast / mean[4]
                + 0.50 * opening
            )
            scores.append((score + RATING_PRIOR) / (rounds + RATING_PRIOR))
        return sum(scores) / len(scores)

    def gap(self, first: str, second: str, veto: Sequence[str] = ()) -> float:
        """L'écart de force entre deux équipes, en points Elo, tous signaux compris."""
        settings = self.settings
        gap = self.strength(first) - self.strength(second)
        if settings.form_weight:
            gap += settings.form_weight * (self.form(first) - self.form(second))
        if settings.rating_weight:
            gap += settings.rating_weight * (self.rating(first) - self.rating(second))
        if settings.map_weight and veto:
            offsets = [self.map_offset[first, m] - self.map_offset[second, m] for m in veto]
            gap += settings.map_weight * sum(offsets) / len(offsets)
        return gap

    def predict(self, first: str, second: str, veto: Sequence[str] = ()) -> float:
        return expected(self.gap(first, second, veto))

    def learn(self, match: Match) -> None:
        """Apprend un résultat. L'ordre d'appel est tout ce qui protège du futur."""
        settings = self.settings
        first, second = match.teams
        chance = expected(self.strength(first) - self.strength(second))
        surprise = match.won - chance
        width = abs(match.score[0] - match.score[1]) / max(match.score)
        change = settings.k * (1 + settings.margin * (width - 0.5)) * surprise
        self.elo[first] += change
        self.elo[second] -= change
        ours, theirs = (self.regions.get(team, "") for team in match.teams)
        if settings.region_k and ours != theirs:
            self.region_elo[ours] += settings.region_k * surprise
            self.region_elo[theirs] -= settings.region_k * surprise
        for name, won in match.maps:
            residual = 20 * (won - chance)
            self.map_offset[first, name] += residual
            self.map_offset[second, name] -= residual
        self.recent[first].append(surprise)
        self.recent[second].append(-surprise)
        for team in match.teams:
            self.played[team] += 1
            players = tuple(sorted({s.player for s in match.sheets if s.team == team}))
            if players:
                self.lineup[team] = players
            else:
                self.uncovered.add(team)
        for sheet in match.sheets:
            rounds = sheet.rounds
            values = (rounds, sheet.kills, sheet.deaths, sheet.adr * rounds,
                      sheet.kast * rounds, sheet.opening)  # fmt: skip
            for index, value in enumerate(values):
                self.totals[sheet.player][index] += value
                self.circuit[index] += value


def expected(gap: float) -> float:
    return 1 / (1 + math.exp(-gap / SCALE))


def walk(
    matches: Iterable[Match], settings: Settings, regions: dict[str, str]
) -> tuple[list[Prediction], Model]:
    """Prédit puis apprend, heure par heure."""
    model = Model(settings, regions)
    predictions = []
    ordered = sorted(matches, key=lambda match: (match.played_at, match.key))
    for _, group in itertools.groupby(ordered, key=lambda match: match.played_at):
        simultaneous = list(group)
        for match in simultaneous:
            predictions.append(
                Prediction(
                    match,
                    model.predict(*match.teams, match.veto),
                    min(model.played[team] for team in match.teams),
                )
            )
        for match in simultaneous:
            model.learn(match)
    return predictions, model


def losses(predictions: Iterable[Prediction]) -> list[float]:
    """Perte logarithmique de chaque prédiction : 0,693 pour un pile ou face."""
    return [-math.log(p.probability if p.match.won else 1 - p.probability) for p in predictions]


def scored(predictions: Iterable[Prediction], *, tuning: bool) -> list[Prediction]:
    return [
        p
        for p in predictions
        if p.experience >= MIN_MATCHES and (p.match.played_at < SPLIT) == tuning
    ]


def mean(values: Sequence[float]) -> float:
    return sum(values) / len(values)


def paired(reference: Sequence[float], candidate: Sequence[float]) -> tuple[float, float]:
    """Gain moyen du candidat, match à match, et son erreur type."""
    gains = [a - b for a, b in zip(reference, candidate, strict=True)]
    average = mean(gains)
    variance = sum((gain - average) ** 2 for gain in gains) / (len(gains) - 1)
    return average, math.sqrt(variance / len(gains))


GRIDS: dict[str, dict[str, tuple[float, ...]]] = {
    "elo": {"k": (8, 16, 24, 32, 40, 56, 72, 96), "margin": (0.0, 0.5, 1.0)},
    "map": {"map_weight": (0.5, 1.0, 2.0, 3.0)},
    "form": {"form_weight": (-200.0, -100.0, 100.0, 200.0, 400.0)},
    "rating": {"rating_weight": (250.0, 500.0, 1000.0, 1500.0, 2000.0, 3000.0)},
    "region": {"region_k": (4.0, 8.0, 16.0, 32.0)},
}
"""Peu de valeurs, larges : une grille fine se réglerait sur le bruit."""


def best(
    matches: Sequence[Match], start: Settings, grid: dict[str, tuple[float, ...]],
    regions: dict[str, str],
) -> Settings:  # fmt: skip
    """Le meilleur réglage d'une grille, jugé sur la partie de réglage seule."""
    past = [match for match in matches if match.played_at < SPLIT]
    found = []
    for values in itertools.product(*grid.values()):
        settings = replace(start, **dict(zip(grid, values, strict=True)))
        loss = mean(losses(scored(walk(past, settings, regions)[0], tuning=True)))
        found.append((loss, settings))
    return min(found, key=lambda item: item[0])[1]


@dataclass(slots=True)
class Trial:
    """Un signal essayé : son gain au réglage, puis sur la suite, et ce qu'on en a fait."""

    name: str
    settings: Settings
    tuning: tuple[float, float]
    test: tuple[float, float]

    @property
    def kept(self) -> bool:
        return all(gain > error for gain, error in (self.tuning, self.test))


def select(matches: Sequence[Match], regions: dict[str, str]) -> tuple[Settings, list[Trial]]:
    """Part de l'Elo de base et n'ajoute que ce qui gagne au réglage puis se confirme."""
    current = BASE
    trials = []
    for name, grid in GRIDS.items():
        settings = best(matches, current, grid, regions)
        before = walk(matches, current, regions)[0]
        after = walk(matches, settings, regions)[0]
        tuning, test = (
            paired(losses(scored(before, tuning=part)), losses(scored(after, tuning=part)))
            for part in (True, False)
        )
        trials.append(Trial(name, settings, tuning, test))
        if trials[-1].kept:
            current = settings
    return current, trials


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


BINS = (0.5, 0.55, 0.6, 0.65, 1.0)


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
    settings, trials = select(matches, regions)
    predictions, model = walk(matches, settings, regions)
    test = scored(predictions, tuning=False)
    coin = [Prediction(p.match, 0.5, p.experience) for p in test]
    ordered = sorted(matches, key=lambda match: match.played_at)
    last = {team: m.played_at for m in ordered for team in m.teams}
    ranked = [team for team in model.elo if model.played[team] >= MIN_MATCHES]
    ranked.sort(key=lambda team: (-model.gap(team, ""), team))

    def entry(name: str, found: Sequence[Prediction]) -> dict[str, Any]:
        return {"name": name, **quality(found)}

    gain, error = paired(losses(coin), losses(test))
    return {
        "last_match": ordered[-1].played_at.date().isoformat(),
        "split": SPLIT.date().isoformat(),
        "min_matches": MIN_MATCHES,
        "k": settings.k,
        "matches": len(matches),
        "tuning_matches": len(scored(predictions, tuning=True)),
        "test_matches": len(test),
        "over_chance": {"gain": round(gain, 4), "error": round(error, 4)},
        "models": [
            entry("chance", coin),
            entry("base", scored(walk(matches, BASE, regions)[0], tuning=False)),
            *(
                {
                    **entry(
                        trial.name,
                        scored(walk(matches, trial.settings, regions)[0], tuning=False),
                    ),
                    "tuning_gain": round(trial.tuning[0], 4),
                    "tuning_error": round(trial.tuning[1], 4),
                    "test_gain": round(trial.test[0], 4),
                    "test_error": round(trial.test[1], 4),
                    "kept": trial.kept,
                }
                for trial in trials
            ),
        ],
        "calibration": calibration(test),
        "teams": [
            {
                "team": team,
                "region": regions.get(team),
                "strength": round(START + model.gap(team, ""), 1),
                "matches": model.played[team],
                "last_match": last[team].date().isoformat(),
            }
            for team in ranked
        ],
    }


def load(data: Path = DATA) -> tuple[list[Match], dict[str, str]]:
    """Les matchs du circuit principal et la région de chaque équipe."""
    connection = duckdb.connect()

    def rows(sql: str) -> list[tuple[Any, ...]]:
        return connection.execute(sql).fetchall()

    def table(name: str) -> str:
        return f"'{(data / f'{name}.parquet').as_posix()}'"

    maps: dict[str, list[tuple[str, bool]]] = defaultdict(list)
    for key, name, side in rows(
        f"SELECT series_key, map_name, winning_side FROM {table('fct_map')} "
        "WHERE winning_side IS NOT NULL ORDER BY series_key, map_number"
    ):
        maps[key].append((name, side == 1))
    veto: dict[str, list[str]] = defaultdict(list)
    for key, name in rows(
        f"SELECT DISTINCT series_key, map_name FROM {table('fct_veto')} "
        "WHERE action IN ('pick', 'decider') AND map_name IS NOT NULL ORDER BY ALL"
    ):
        veto[key].append(name)
    sheets: dict[str, list[Sheet]] = defaultdict(list)
    for key, *values in rows(
        "SELECT series_key, player, team, rounds_played, kills, deaths, adr, kast_pct, "
        f"first_kills - first_deaths FROM {table('fct_player_map')} "
        "WHERE rounds_played > 0 AND adr IS NOT NULL AND kast_pct IS NOT NULL "
        "AND first_kills IS NOT NULL ORDER BY series_key, map_key, player"
    ):
        sheets[key].append(Sheet(*values))
    matches = [
        Match(
            key, played_at, tournament, (first, second), (won, lost),
            tuple(maps[key]), tuple(veto[key]), tuple(sheets[key]),
        )
        for key, played_at, tournament, first, second, won, lost in rows(
            "SELECT series_key, played_at, tournament_name, side_1_team, side_2_team, "
            f"side_1_maps, side_2_maps FROM {table('fct_series')} "
            "WHERE circuit = 'open' AND tier_rank = 1 AND winning_side IS NOT NULL "
            "ORDER BY played_at, series_key"
        )
    ]  # fmt: skip
    regions = dict(rows(f"SELECT team, region FROM {table('dim_team')}"))
    return matches, regions


def main(arguments: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Prédit les matchs Valorant et se note")
    parser.add_argument("--mesure", action="store_true", help="n'écrit pas le JSON du site")
    options = parser.parse_args(arguments)
    found = report(*load())
    print(f"{found['test_matches']} matchs notés, à partir du {found['split']}")
    print(
        f"{'modele':8} {'exact.':>7} {'perte':>7} {'Brier':>7}   gain au réglage, puis ensuite"
    )
    for model in found["models"]:
        line = (
            f"{model['name']:8} {model['accuracy']:7.3f} {model['log_loss']:7.4f} "
            f"{model['brier']:7.4f}"
        )
        if "kept" in model:
            line += (
                f"   {model['tuning_gain']:+.4f} +/- {model['tuning_error']:.4f}, "
                f"{model['test_gain']:+.4f} +/- {model['test_error']:.4f}"
                f"  {'retenu' if model['kept'] else 'ecarte'}"
            )
        print(line)
    if options.mesure:
        return
    OUTPUT.write_text(
        json.dumps(found, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n"
    )
    print(OUTPUT)


if __name__ == "__main__":
    main()
