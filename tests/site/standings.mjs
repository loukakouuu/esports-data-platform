// Le classement final de chaque tournoi, calculé par le code du site. Les matchs et
// le relevé des gains arrivent en JSON sur l'entrée standard : node ne lit pas Parquet.
import { readFileSync } from "node:fs";
import { finalTable } from "../../site/js/tournament.js";

const { matches, awards } = JSON.parse(readFileSync(0, "utf8"));
const tournaments = new Map();
for (const match of matches) tournaments.set(match.tournament_name, [...(tournaments.get(match.tournament_name) ?? []), match]);
console.log(JSON.stringify(Object.fromEntries([...tournaments.keys()].map((name) => [name, finalTable(name, tournaments, awards).lines]))));
