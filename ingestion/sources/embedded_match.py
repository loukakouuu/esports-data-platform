"""Lecture d'un match écrit dans la page de son tournoi.

Riot ne sert pas les matchs de la ligue chinoise à Liquipedia : pas d'`ApiMap`,
donc pas de page de match. Avant l'été 2024, aucune ligue n'en avait. Les
contributeurs saisissent la feuille à la main, dans le tableau ou la liste de matchs
du tournoi, en modèles `{{Match}}` et `{{Map}}`.

Le document rendu a la forme de celui de `match_page` : la transformation ne fait
pas la différence. Il en dit moins — ni dégâts, ni KAST, ni premiers kills, ni
manches — et ce qui manque est absent, jamais mis à zéro.
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta, timezone
from typing import Any

from ingestion.sources.wikitext import find_templates, parse_fields, strip_markup

_ROUND = re.compile(r"r(\d+)m(\d+)")
_LISTED = re.compile(r"m(\d+)")
_SUBPAGE = re.compile(r"\{\{\s*ShowStandings\s*\|\s*page=([^|}\n]+)", re.IGNORECASE)
_DATE = re.compile(
    r"(\w+ \d{1,2}, \d{4}|\d{4}-\d\d-\d\d)[\s-]+(\d{1,2}:\d{2})\s*\{\{Abbr/(\w+)\}\}"
)
_ZONES = {
    "UTC": UTC,
    "CET": timezone(timedelta(hours=1)),
    "CEST": timezone(timedelta(hours=2)),
    "CST": timezone(timedelta(hours=8)),
    "KST": timezone(timedelta(hours=9)),
    "PDT": timezone(timedelta(hours=-7)),
    "PST": timezone(timedelta(hours=-8)),
}
"""Sur ces pages, CST est l'heure de Pékin. Un fuseau inconnu ne donne pas de date."""

_OTHER = {"atk": "def", "def": "atk"}
_SPELLING = {"kayo": "KAY/O", "kay/o": "KAY/O"}


def standings_pages(wikitext: str) -> list[str]:
    """Les sous-pages où le tournoi range ses poules, d'après ses tableaux de classement.

    MediaWiki rend un titre sans soulignés, même demandé avec : on les retire ici, sans
    quoi la page reçue ne se rattache plus à son tournoi.
    """
    names = (name.replace("_", " ").strip() for name in _SUBPAGE.findall(wikitext))
    return list(dict.fromkeys(names))


def embedded_matches(wikitext: str) -> Iterator[tuple[str, str]]:
    """Chaque match de la page, sous le titre que Liquipedia donnerait à la sienne.

    Le titre se compose de l'identifiant du tableau et de la place du match :
    « Match:ID G54NGluMEE R01-M001 », ou « … 0001 » dans une liste.
    """
    for kind, place in (("Bracket", _ROUND), ("Matchlist", _LISTED)):
        for body in find_templates(wikitext, kind):
            fields = parse_fields(body)
            for key, value in fields.items():
                found = place.fullmatch(key)
                if found is None or not value.lower().startswith("{{match"):
                    continue
                numbers = [int(number) for number in found.groups()]
                slot = "R{:02d}-M{:03d}" if len(numbers) == 2 else "{:04d}"
                yield f"Match:ID {fields.get('id', '')} {slot.format(*numbers)}", value


def parse_embedded_match(wikitext: str) -> dict[str, Any]:
    """Le document d'un match, depuis son modèle `{{Match}}`."""
    fields = parse_fields(wikitext[2:-2])
    maps = [
        game
        for number in range(1, 10)
        if (game := _map(fields.get(f"map{number}", ""), number)) is not None
    ]
    won = [sum(1 for game in maps if _winner(game) == side) for side in (1, 2)]
    return {
        # Une rencontre se gagne d'au moins une carte : à égalité, la saisie est en cours.
        "status": "finished" if maps and won[0] != won[1] else "unknown",
        "played_at_epoch": _epoch(fields.get("date", "")),
        "teams": [{"page": _opponent(fields.get(f"opponent{side}", ""))} for side in (1, 2)],
        "score": won if maps else None,
        "veto": _veto(fields.get("mapveto", "")),
        "maps": maps,
    }


def _winner(game: dict[str, Any]) -> int:
    first, second = game["score"]
    return 1 if first > second else 2


def _opponent(template: str) -> str | None:
    """Le nom tel que saisi, souvent une abréviation : la transformation le traduit."""
    parts = template.strip("{} \n").split("|")
    return parts[1].strip() or None if len(parts) > 1 else None


def _epoch(text: str) -> int | None:
    found = _DATE.search(text)
    if found is None or found[3] not in _ZONES:
        return None
    form = "%Y-%m-%d" if found[1][0].isdigit() else "%B %d, %Y"
    local = datetime.strptime(f"{found[1]} {found[2]}", f"{form} %H:%M")
    return int(local.replace(tzinfo=_ZONES[found[3]]).timestamp())


def _veto(template: str) -> list[dict[str, Any]]:
    """`types=ban,pick,ban,decider` : chaque étape vaut pour les deux équipes à tour de rôle."""
    fields = parse_fields(template[2:-2])
    first = _int(fields.get("firstpick")) or 1
    steps: list[dict[str, Any]] = []

    def add(action: str, name: str | None, side: int | None) -> None:
        # Un « - » tient la place d'un choix que l'équipe n'a pas eu à faire.
        if name and name.strip("- "):
            steps.append(
                {"order": len(steps) + 1, "action": action, "map": name.title(), "side": side}
            )

    turns = [
        kind.strip().lower() for kind in fields.get("types", "").split(",") if kind.strip()
    ]
    for number, action in enumerate(turns, start=1):
        if action == "decider":
            add(action, fields.get("decider"), None)
            continue
        for side in (first, 3 - first):
            add(action, fields.get(f"t{side}map{number}"), side)
    return steps


def _map(template: str, number: int) -> dict[str, Any] | None:
    fields = parse_fields(template[2:-2])
    if fields.get("finished", "").lower() != "true":
        return None  # carte prévue, pas jouée
    halves = [_halves(fields, side) for side in (1, 2)]
    score = [
        _int(fields.get(f"score{side + 1}")) or sum(half["rounds"] for half in halves[side])
        for side in (0, 1)
    ]
    return {
        "number": number,
        "map": strip_markup(fields.get("map", "")).title() or None,
        "score": score,
        "halves": halves,
        "players": [
            player
            for side in (1, 2)
            for seat in range(1, 7)
            if (player := _player(fields.get(f"t{side}p{seat}", ""), side)) is not None
        ],
    }


def _halves(fields: dict[str, str], side: int) -> list[dict[str, Any]]:
    """Les manches par camp, celui de la première mi-temps d'abord, prolongation ensuite."""
    halves = []
    for extra in ("", "ot"):
        start = fields.get(f"t1firstside{extra}", "").lower()
        if start not in _OTHER:
            continue
        own = start if side == 1 else _OTHER[start]
        for camp in (own, _OTHER[own]):
            rounds = _int(fields.get(f"t{side}{extra}{camp}"))
            if rounds is not None:
                halves.append({"side": camp, "rounds": rounds})
    return halves


def _player(template: str, side: int) -> dict[str, Any] | None:
    fields = parse_fields(template[2:-2])
    name = fields.get("player", "").replace("_", " ").strip()
    if not name:
        return None
    agent = fields.get("agent", "").strip().lower()
    return {
        "side": side,
        # MediaWiki met la première lettre d'un titre en capitale, quoi qu'on saisisse.
        "page": name[0].upper() + name[1:],
        # « glacier (Taiwanese player) » : la parenthèse départage des homonymes.
        "name": re.sub(r"\s*\(.*\)$", "", name),
        "agent": _SPELLING.get(agent, agent.title()) or None,
        **{stat: _int(fields.get(stat)) for stat in ("acs", "kills", "deaths", "assists")},
    }


def _int(text: str | None) -> int | None:
    found = re.search(r"\d+", text or "")
    return int(found.group()) if found else None
