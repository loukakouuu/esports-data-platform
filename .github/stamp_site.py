"""Ajoute la version au nom de chaque fichier de code du site, avant publication.

    python .github/stamp_site.py <dossier du site> <version>

Un module importe les autres par leur adresse : toutes changent ensemble, et un
navigateur ne peut plus garder la moitié d'une ancienne version.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

IMPORT = re.compile(r'(from |import )"(\.{1,2}/[^"?]+\.js)"')
ENTRY = re.compile(r'(href="style\.css|src="js/app\.js)"')


def stamp(site: Path, version: str) -> int:
    count = 0
    for path in [site / "index.html", *sorted((site / "js").rglob("*.js"))]:
        text = path.read_text(encoding="utf-8")
        text, entries = ENTRY.subn(rf'\1?v={version}"', text)
        text, imports = IMPORT.subn(rf'\1"\2?v={version}"', text)
        path.write_text(text, encoding="utf-8", newline="\n")
        count += entries + imports
    return count


if __name__ == "__main__":
    print(f"{stamp(Path(sys.argv[1]), sys.argv[2][:12])} adresses datées")
