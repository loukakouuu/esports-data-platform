// Le code du site qui ne dépend pas d'un navigateur. Lancer : node --test tests/site/site.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import { toCsv } from "../../site/js/dom.js";
import { bind, parametersIn } from "../../site/js/parameters.js";
import { setContext, setParams, to, where } from "../../site/js/state.js";
import { decode, encode } from "../../site/js/store.js";
import { combine } from "../../site/js/words.js";

test("une valeur de filtre reste une chaîne SQL", () => {
  assert.equal(bind("x = $joueur", { joueur: "a' OR '1'='1" }), "x = 'a'' OR ''1''=''1'");
});

test("un nombre n'accepte qu'un nombre, un filtre vide devient NULL", () => {
  assert.equal(bind("$manches_min", { manches_min: "1; DROP" }), "0");
  assert.equal(bind("$manches_min", {}), "500");
  assert.equal(bind("$equipe", {}), "NULL");
});

test("un nom inconnu n'est pas remplacé", () => {
  assert.equal(bind("$constructor $autre", {}), "$constructor $autre");
  assert.deepEqual(parametersIn("SELECT $equipe, $equipes"), ["equipe"]);
});

test("un dashboard survit à l'aller-retour par un lien", async () => {
  const widget = { titre: "Éà", sql: "SELECT 'é'", type: "bar", x: "a", y: "b", largeur: 12 };
  const back = await decode(await encode({ titre: "Été", widgets: [widget], valeurs: { equipe: "NRG" } }));
  assert.equal(back.titre, "Été");
  assert.equal(back.widgets[0].sql, widget.sql);
  assert.equal(back.widgets[0].largeur, 12);
  assert.deepEqual(back.valeurs, { equipe: "NRG" });
});

test("un lien trafiqué est ramené à ce que le site connaît", async () => {
  const back = await decode(await encode({ titre: 3, valeurs: { a: {} }, widgets: [{ sql: "SELECT 1", type: "constructor", largeur: 99 }, { sql: 3 }, null] }));
  assert.equal(back.titre, "Sans titre");
  assert.deepEqual(back.valeurs, {});
  assert.equal(back.widgets.length, 1);
  assert.equal(back.widgets[0].type, "table");
  assert.equal(back.widgets[0].largeur, 6);
});

test("le CSV échappe les séparateurs et désamorce les formules", () => {
  const columns = [{ name: "nom", kind: "text" }, { name: "n", kind: "number" }];
  assert.equal(toCsv({ columns, rows: [['a,"b"', -1], ["=1+1", null]] }), 'nom,n\r\n"a,""b""",-1\r\n\'=1+1,');
});

const seasons = [{ season: 2026, open: 556 }, { season: 2025, open: 0 }];

test("deux noms reconnus dans la recherche font une combinaison, un seul non", () => {
  const entries = [{ key: "neon", filter: ["agent", "Neon"] }, { key: "haven", filter: ["carte", "Haven"] }, { key: "t1", filter: ["equipe", "T1"] }];
  assert.deepEqual(combine("Neon Haven 2026", entries, seasons), { agent: "Neon", carte: "Haven", annee: "2026" });
  assert.equal(combine("neon", entries, seasons), null);
  assert.equal(combine("t10 havens", entries, seasons), null);
});

test("une année sans circuit principal montre ce qu'elle a", () => {
  setContext({ seasons, images: { agents: {} } });
  setParams({});
  assert.equal(where(), "TRUE AND season = 2026 AND circuit = 'open'");
  setParams({ annee: "2025" });
  assert.equal(where(), "TRUE AND season = 2025");
  setParams({ annee: "toutes", circuit: "tous" });
  assert.equal(where(), "TRUE");
});

test("une valeur venue de l'adresse ne sort pas de sa chaîne SQL", () => {
  setParams({ annee: "2026; DROP", competition: "x' OR 1=1 --", equipe: "o'n" });
  assert.equal(where({ use: ["equipe"] }), "TRUE AND tournament_name = 'x'' OR 1=1 --' AND team = 'o''n'");
  assert.equal(to("joueur", "a/b", {}), "#/valorant/joueur/a%2Fb?annee=2026%3B+DROP");
});
