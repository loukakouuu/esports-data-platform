"""Récupère les images du site : agents, cartes, armes et logos d'équipes.

    uv run python analysis/fetch_images.py

À lancer à la main, quand un agent, une carte ou une équipe apparaît. Le résultat
est versionné : le site ne dépend d'aucun hébergeur d'images.

Deux provenances, et deux régimes :

- les visuels du jeu appartiennent à Riot Games, qui les tolère dans un projet de
  fan non commercial portant sa mention, sans son logo ;
- les logos viennent de GRID, où les équipes tiennent le leur à jour ; Wikimedia
  Commons, sous licence libre, comble un manque. Ils restent la marque de leur
  équipe et ne servent qu'à la désigner. Sans logo connu, le site dessine un
  blason à ses initiales.

Demande `GRID_API_KEY` dans `.env`.
"""

from __future__ import annotations

import colorsys
import csv
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from typing import Any

import httpx
from PIL import Image, ImageStat

from ingestion.core.config import PROJECT_ROOT, Settings
from ingestion.sources.grid import CENTRAL_DATA, SERIES_INTERVAL, GridClient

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

COMMONS_LOGOS = {"Joblifelogo profile (1).png": ["Joblife"]}
"""Fichier Commons vers équipes, pour celles dont GRID n'a pas le logo."""

NO_LOGO = {"Joblife", "ULF Esports"}
"""Équipes pour qui GRID rend une image générique."""

TEAMS = PROJECT_ROOT / "transform" / "seeds" / "valorant_team.csv"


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


def _color(image: Image.Image) -> str | None:
    """La teinte vive la plus présente du logo, ou rien s'il est noir et blanc."""
    small = image.copy()
    small.thumbnail((48, 48))
    weights: dict[int, list[tuple[float, float, float]]] = {}
    pixels = small.tobytes()
    for index in range(0, len(pixels), 4):
        red, green, blue, alpha = pixels[index : index + 4]
        hue, lightness, saturation = colorsys.rgb_to_hls(red / 255, green / 255, blue / 255)
        if alpha > 200 and saturation > 0.35 and 0.15 < lightness < 0.85:
            weights.setdefault(int(hue * 18), []).append((hue, lightness, saturation))
    total = len(pixels) // 4
    best = max(weights.values(), key=len, default=[])
    if len(best) < 0.04 * total:
        return None
    hue, lightness, saturation = (sum(part) / len(best) for part in zip(*best, strict=True))
    # Ni trop clair ni trop sombre : la couleur sert de fond à du texte blanc.
    rgb = colorsys.hls_to_rgb(hue, min(max(lightness, 0.35), 0.5), min(saturation, 0.8))
    return "#" + "".join(f"{round(255 * channel):02x}" for channel in rgb)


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


def commons_logos(fetcher: Fetcher) -> dict[str, Any]:
    pages = fetcher.get(
        COMMONS,
        action="query",
        format="json",
        prop="imageinfo",
        iiprop="url|extmetadata",
        iiurlwidth=250,
        titles="|".join(f"File:{name}" for name in COMMONS_LOGOS),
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
            "color": _color(image),
            "logo": _save(image, "teams", COMMONS_LOGOS[name][0], (160, 160)),
            "licence": licence,
            "author": _plain(meta.get("Artist", "")),
            "source": info["descriptionurl"],
        }
        teams.update(dict.fromkeys(COMMONS_LOGOS[name], entry))
    return teams


def grid_logos(fetcher: Fetcher) -> dict[str, Any]:
    with TEAMS.open(encoding="utf-8") as lines:
        wanted = {
            row["team"]: row["grid_id"]
            for row in csv.DictReader(lines)
            if row["grid_id"] and row["team"] not in NO_LOGO
        }
    client = GridClient(Settings.from_env(), min_interval=SERIES_INTERVAL)
    ids = sorted(set(wanted.values()))
    urls: dict[str, str] = {}
    # GraphQL laisse nommer plusieurs lectures dans une requête : trois suffisent.
    for start in range(0, len(ids), 25):
        batch = ids[start : start + 25]
        fields = " ".join(f'team{key}: team(id: "{key}") {{ logoUrl }}' for key in batch)
        found = client.query(CENTRAL_DATA, f"{{ {fields} }}", {})
        urls |= {key: found[f"team{key}"]["logoUrl"] for key in batch if found[f"team{key}"]}
    client.close()

    def load(item: tuple[str, str]) -> tuple[str, dict[str, Any]] | None:
        team, key = item
        if key not in urls or urls[key].endswith("/generic"):
            print(f"sans logo chez GRID : {team}")
            return None
        image = _trim(fetcher.image(urls[key]))
        return team, {
            "dark": _is_dark(image),
            "color": _color(image),
            "logo": _save(image, "teams", team, (160, 160)),
            "source": "GRID",
        }

    with ThreadPoolExecutor(max_workers=4) as pool:
        return dict(entry for entry in pool.map(load, wanted.items()) if entry)


def main() -> None:
    fetcher = Fetcher()
    # Les logos se renouvellent en entier : une équipe disparue n'en laisse pas.
    for old in (IMAGES / "teams").glob("*.webp"):
        old.unlink()
    with ThreadPoolExecutor(max_workers=2) as pool:
        game = pool.submit(game_images, fetcher)
        teams = pool.submit(grid_logos, fetcher)
        index = {**game.result(), "teams": {**teams.result(), **commons_logos(fetcher)}}
    (IMAGES / "index.json").write_text(
        json.dumps(index, ensure_ascii=False, indent=1, sort_keys=True) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    print({kind: len(entries) for kind, entries in index.items()})


if __name__ == "__main__":
    main()
