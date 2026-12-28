"""Récupère les images du site : agents, cartes, armes et logos d'équipes.

    uv run python analysis/fetch_images.py

À lancer à la main, quand un agent, une carte ou une équipe apparaît. Le résultat
est versionné : le site ne dépend d'aucun hébergeur d'images.

Deux provenances, et deux régimes :

- les visuels du jeu appartiennent à Riot Games, qui les tolère dans un projet de
  fan non commercial portant sa mention, sans son logo ;
- les logos viennent de Wikimedia Commons, et seulement sous licence libre. Une
  équipe absente de Commons reçoit un blason à ses initiales, dessiné par le site.
"""

from __future__ import annotations

import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from typing import Any

import httpx
from PIL import Image, ImageStat

from ingestion.core.config import PROJECT_ROOT

IMAGES = PROJECT_ROOT / "site" / "img" / "valorant"
GAME = "https://valorant-api.com/v1"
COMMONS = "https://commons.wikimedia.org/w/api.php"
USER_AGENT = "esports-data-platform/0.1 (https://github.com/loukakouuu/esports-data-platform)"

ROLES = {
    "Duelist": "Duelliste",
    "Initiator": "Initiateur",
    "Controller": "Contrôleur",
    "Sentinel": "Sentinelle",
}
CATEGORIES = {
    "Heavy": "Mitrailleuse",
    "Rifle": "Fusil",
    "Shotgun": "Fusil à pompe",
    "Sidearm": "Arme de poing",
    "Sniper": "Précision",
    "SMG": "Mitraillette",
    "Melee": "Corps à corps",
}
MAPS = [
    "Abyss",
    "Ascent",
    "Bind",
    "Breeze",
    "Corrode",
    "Fracture",
    "Haven",
    "Icebox",
    "Lotus",
    "Pearl",
    "Split",
    "Summit",
    "Sunset",
]

LOGOS = {
    "100 Thieves logo.svg": ["100 Thieves"],
    "Cloud9 logo c. 2023.svg": ["Cloud9"],
    "DRX logo 2023.png": ["DRX"],
    "Edward Gaming logo.png": ["EDward Gaming"],
    "Escudofluxow7m.png": ["Fluxo W7M"],
    "Evil Geniuses Logo.svg": ["Evil Geniuses"],
    "Gen.G Logo.svg": ["Gen.G Esports", "Gen.G GC"],
    "Gentle Mates.jpg": ["Gentle Mates", "Gentle Mates GC"],
    "Global Esports.png": ["Global Esports"],
    "Joblifelogo profile (1).png": ["Joblife"],
    "Karmine Corp logo.svg": ["Karmine Corp"],
    "LOUD logo.svg": ["LOUD"],
    "Logo JD Gaming.png": ["JD Gaming"],
    "Made In Brazil logo.png": ["MIBR", "MIBR GC"],
    "NAVI-Logo.svg": ["Natus Vincere"],
    "NRG 2024 logo.png": ["NRG"],
    "Paper Rex logo.svg": ["Paper Rex"],
    "RRQ (Rex Regum Qeon) Logo (SVG) - Vector69Com.svg": ["Rex Regum Qeon"],
    "Sentinels logo.svg": ["Sentinels"],
    "Shopify Rebellion logo.png": ["Shopify Rebellion Gold"],
    "T1 esports logo.svg": ["T1"],
    "Team Envy logo.svg": ["ENVY"],
    "ZETADIVISION black type logo.png": ["ZETA DIVISION"],
}
"""Fichier Commons vers équipes : relu à la main, un nom d'équipe étant ambigu."""


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


class Fetcher:
    """Un client poli : une requête à la fois, et l'attente demandée est respectée."""

    def __init__(self) -> None:
        self._client = httpx.Client(
            headers={"User-Agent": USER_AGENT}, timeout=60, follow_redirects=True
        )

    def get(self, url: str, **params: str | int) -> httpx.Response:
        for _ in range(5):
            response = self._client.get(url, params=params or None)
            if response.status_code != 429:
                response.raise_for_status()
                return response
            time.sleep(min(int(response.headers.get("Retry-After", "20")), 60))
        response.raise_for_status()
        return response

    def image(self, url: str) -> Image.Image:
        return Image.open(BytesIO(self.get(url).content)).convert("RGBA")


def _save(image: Image.Image, folder: str, name: str, size: tuple[int, int]) -> str:
    path = IMAGES / folder / f"{slug(name)}.webp"
    path.parent.mkdir(parents=True, exist_ok=True)
    image.thumbnail(size, Image.Resampling.LANCZOS)
    image.save(path, "WEBP", quality=82, method=6)
    return f"{folder}/{path.name}"


def _trim(image: Image.Image) -> Image.Image:
    return image.crop(image.getchannel("A").getbbox())


def _is_dark(image: Image.Image) -> bool:
    """Un logo sombre disparaît sur fond sombre : le site lui donne une pastille claire."""
    gray = image.convert("L")
    return ImageStat.Stat(gray, mask=image.getchannel("A")).mean[0] < 90


def _plain(html: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", html)).strip()[:80]


def game_images(fetcher: Fetcher) -> dict[str, Any]:
    def load_agent(agent: dict[str, Any]) -> tuple[str, dict[str, Any]]:
        name = agent["displayName"]
        return name, {
            "icon": _save(fetcher.image(agent["displayIcon"]), "agents", name, (128, 128)),
            "portrait": _save(
                _trim(fetcher.image(agent["fullPortrait"])), "portraits", name, (520, 520)
            ),
            "role": ROLES[agent["role"]["displayName"]],
            "color": f"#{agent['backgroundGradientColors'][0][:6]}",
        }

    def load_map(found: dict[str, Any]) -> tuple[str, dict[str, Any]]:
        name = found["displayName"]
        return name, {"splash": _save(fetcher.image(found["splash"]), "maps", name, (960, 540))}

    def load_weapon(weapon: dict[str, Any]) -> tuple[str, dict[str, Any]]:
        name = weapon["displayName"]
        return name.lower(), {
            "name": name,
            "icon": _save(
                _trim(fetcher.image(weapon["displayIcon"])), "weapons", name, (320, 120)
            ),
            "category": CATEGORIES[weapon["category"].split("::")[1]],
            "cost": (weapon["shopData"] or {}).get("cost"),
        }

    agents = fetcher.get(f"{GAME}/agents", isPlayableCharacter="true").json()["data"]
    maps = [m for m in fetcher.get(f"{GAME}/maps").json()["data"] if m["displayName"] in MAPS]
    weapons = fetcher.get(f"{GAME}/weapons").json()["data"]
    with ThreadPoolExecutor(max_workers=6) as pool:
        return {
            "agents": dict(pool.map(load_agent, agents)),
            "maps": dict(pool.map(load_map, maps)),
            "weapons": dict(pool.map(load_weapon, weapons)),
        }


def team_logos(fetcher: Fetcher) -> dict[str, Any]:
    pages = fetcher.get(
        COMMONS,
        action="query",
        format="json",
        prop="imageinfo",
        iiprop="url|extmetadata",
        iiurlwidth=250,
        titles="|".join(f"File:{name}" for name in LOGOS),
    ).json()["query"]["pages"]
    teams = {}
    for page in pages.values():
        name = page["title"].removeprefix("File:")
        if "imageinfo" not in page:
            print(f"absent de Commons : {name}")
            continue
        info = page["imageinfo"][0]
        meta = {key: field["value"] for key, field in info["extmetadata"].items()}
        licence = meta.get("LicenseShortName", "")
        if not re.match(r"(Public domain|CC0|CC BY)", licence):
            print(f"licence non libre, écarté : {name} ({licence})")
            continue
        image = _trim(fetcher.image(info["thumburl"]))
        time.sleep(1)
        entry = {
            "dark": _is_dark(image),
            "logo": _save(image, "teams", LOGOS[name][0], (160, 160)),
            "licence": licence,
            "author": _plain(meta.get("Artist", "")),
            "source": info["descriptionurl"],
        }
        teams.update(dict.fromkeys(LOGOS[name], entry))
    return teams


def main() -> None:
    fetcher = Fetcher()
    with ThreadPoolExecutor(max_workers=2) as pool:
        game = pool.submit(game_images, fetcher)
        teams = pool.submit(team_logos, fetcher)
        index = {**game.result(), "teams": teams.result()}
    (IMAGES / "index.json").write_text(
        json.dumps(index, ensure_ascii=False, indent=1, sort_keys=True) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    print({kind: len(entries) for kind, entries in index.items()})


if __name__ == "__main__":
    main()
