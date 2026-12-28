"""Les tables du site, et les requêtes livrées avec lui.

Deux choses doivent rester vraies : la version publique ne contient de GRID que
des totaux par joueur et les scores de la ligue chinoise, et chaque requête
proposée au visiteur s'exécute sur les tables réellement publiées.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

import duckdb
import pytest

from analysis.export_site import EXPORTS, GRID, PUBLIC, export
from tests.test_transform import _dbt, entrepot_peuple

__all__ = ["entrepot_peuple"]

NODE = shutil.which("node")
PRESETS = Path(__file__).parent / "site" / "presets.mjs"
DETAIL = {"map_key", "round_key", "series_key", "round_number", "scheduled_at"}
"""Les colonnes qui trahiraient un grain plus fin que le joueur et la saison."""


def _manifeste(dossier: Path) -> dict[str, Any]:
    contenu: dict[str, Any] = json.loads(
        (dossier / "manifest.json").read_text(encoding="utf-8")
    )
    return contenu


def test_la_version_publiee_ne_donne_de_grid_que_des_totaux() -> None:
    manifeste = _manifeste(PUBLIC)

    assert manifeste["complete"] is False
    attendues = {item.name for item in EXPORTS if item.public}
    assert {table["name"] for table in manifeste["tables"]} == attendues
    assert {fichier.stem for fichier in PUBLIC.glob("*.parquet")} == attendues
    for table in manifeste["tables"]:
        if table["source"] == GRID:
            colonnes = {colonne["name"] for colonne in table["columns"]}
            assert not colonnes & DETAIL, table["name"]


def test_les_matchs_venus_de_grid_ne_sont_que_des_scores_chinois() -> None:
    lire = duckdb.connect()
    etrangers = lire.execute(
        f"SELECT DISTINCT tournament_name FROM '{(PUBLIC / 'fct_series.parquet').as_posix()}' "
        "WHERE source_name = 'grid' AND tournament_name NOT LIKE 'VCT 2026: China %'"
    ).fetchall()
    assert etrangers == []
    details = lire.execute(
        "SELECT count(*) FILTER (WHERE coalesce(duration_seconds, side_1_first_kills, "
        "side_1_clutches, side_1_post_plant_played) IS NOT NULL), count(*) > 0 "
        f"FROM '{(PUBLIC / 'fct_map.parquet').as_posix()}' WHERE source_name = 'grid'"
    ).fetchone()
    assert details == (0, True)
    # Aucune feuille de joueur ni manche ne suit ces matchs.
    for table in ("fct_player_map", "fct_round", "fct_veto"):
        chemin = (PUBLIC / f"{table}.parquet").as_posix()
        requete = f"SELECT count(*) FROM '{chemin}' WHERE series_key LIKE 'grid:%'"
        assert lire.execute(requete).fetchone() == (0,), table


def test_chaque_image_est_la_et_chaque_logo_dit_sa_provenance() -> None:
    dossier = PUBLIC.parent / "img" / "valorant"
    index = json.loads((dossier / "index.json").read_text(encoding="utf-8"))

    chemins = [
        fiche[cle]
        for famille in ("agents", "maps", "weapons", "teams")
        for fiche in index[famille].values()
        for cle in ("icon", "portrait", "splash", "logo")
        if fiche.get(cle)
    ]
    assert len(chemins) > 80
    assert not [chemin for chemin in chemins if not (dossier / chemin).is_file()]
    for equipe, logo in index["teams"].items():
        if logo["source"] == "GRID":
            continue
        assert logo["licence"].startswith(("Public domain", "CC BY", "CC0")), equipe
        assert "NC" not in logo["licence"] and "ND" not in logo["licence"], equipe
        assert logo["author"] and logo["source"].startswith("https://commons."), equipe


def test_la_publication_date_chaque_fichier_de_code(tmp_path: Path) -> None:
    """Un module oublié ferait cohabiter deux versions du site dans un navigateur."""
    copie = tmp_path / "site"
    source = PUBLIC.parent
    shutil.copytree(source / "js", copie / "js")
    shutil.copy(source / "index.html", copie)
    outil = PUBLIC.parents[1] / ".github" / "stamp_site.py"
    subprocess.run([sys.executable, str(outil), str(copie), "abc123"], check=True)

    accueil = (copie / "index.html").read_text(encoding="utf-8")
    assert 'src="js/app.js?v=abc123"' in accueil and 'href="style.css?v=abc123"' in accueil
    adresses = [
        adresse
        for module in (copie / "js").rglob("*.js")
        for adresse in re.findall(
            r'^(?:import|export)\b.*?"(\.[^"]+)"', module.read_text(encoding="utf-8"), re.M
        )
    ]
    assert len(adresses) > 80
    assert not [adresse for adresse in adresses if not adresse.endswith(".js?v=abc123")]


def test_les_multi_kills_tiennent_dans_les_kills() -> None:
    """Une manche ne se compte qu'une fois, et ses kills sont dans le total du joueur."""
    table = (PUBLIC / "agg_player_survival.parquet").as_posix()
    aces, faux = duckdb.sql(f"""
        SELECT sum(aces), count(*) FILTER (
            WHERE 3 * triple_kills + 4 * quadra_kills + 5 * aces > kills
                OR triple_kills + quadra_kills + aces > rounds_played
                OR last_standing_won > last_standing OR last_standing > rounds_survived)
        FROM '{table}'
    """).fetchall()[0]
    assert aces > 0
    assert faux == 0


def test_l_export_suit_l_entrepot(entrepot_peuple: Path, tmp_path: Path) -> None:
    assert _dbt("build", entrepot_peuple, tmp_path).returncode == 0

    with duckdb.connect(str(entrepot_peuple), read_only=True) as connexion:
        public = export(connexion, tmp_path / "public")
        complet = export(connexion, tmp_path / "complet", complete=True)

    assert len(complet["tables"]) == len(EXPORTS)
    assert not (tmp_path / "public" / "fct_player_round.parquet").exists()
    for table in public["tables"]:
        chemin = (tmp_path / "public" / table["file"]).as_posix()
        lues = duckdb.execute(f"SELECT count(*) FROM '{chemin}'").fetchone()
        assert lues == (table["rows"],)
        assert table["rows"] > 0, table["name"]
        # Ni entier sur 128 bits ni fuseau : le navigateur ne les lit pas tels quels.
        assert not {"HUGEINT", "TIMESTAMP WITH TIME ZONE"} & {
            colonne["type"] for colonne in table["columns"]
        }


@pytest.mark.skipif(NODE is None, reason="node absent")
def test_chaque_requete_livree_s_execute_sur_les_tables_publiees() -> None:
    assert NODE is not None
    sortie = subprocess.run(
        [NODE, str(PRESETS)], capture_output=True, encoding="utf-8", check=True
    ).stdout
    connexion = duckdb.connect()
    for table in _manifeste(PUBLIC)["tables"]:
        chemin = (PUBLIC / table["file"]).as_posix()
        connexion.execute(f"CREATE VIEW {table['name']} AS FROM '{chemin}'")

    requetes = json.loads(sortie)
    assert len(requetes) > 50
    for requete in requetes:
        resultat = connexion.execute(requete["sql"])
        colonnes = {colonne[0] for colonne in resultat.description or []}
        voulues = {requete[cle] for cle in ("x", "y", "serie") if requete.get(cle)}
        assert voulues <= colonnes, requete["nom"]
        if not requete.get("filtre"):
            assert resultat.fetchall(), requete["nom"]
