// Les prédictions : deux équipes face à face, le classement, et ce que vaut le modèle.

import { h } from "../dom.js";
import { pair, winChance } from "../elo.js";
import { locale, t } from "../i18n.js";
import { isGameChangers, keepUrl, params, region, REGIONS, setParams } from "../state.js";
import { crest, dataTable, day, empty, listPage, section, teamColor, teamLink } from "../ui.js";

const fixed = (value, digits) => value.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const percent = (share, digits = 0) => t`${fixed(100 * share, digits)} %`;
const signed = (value) => `${value < 0 ? "−" : "+"}${fixed(Math.abs(value), 4)}`;
const gain = (value, error) => value === undefined ? "–" : `${signed(value)} ± ${fixed(error, 4)}`;

const MODELS = {
  chance: t("Pile ou face"), base: t("Elo simple, celui du site"), elo: t("Elo aux réglages optimisés"), map: t("Avec la force par carte, veto connu"),
  form: t("Avec la forme récente"), rating: t("Avec le Rating des joueurs"), region: t("Avec la force de la région"),
};

let found;
async function read() {
  if (found) return found;
  const response = await fetch("data/prediction.json", { cache: "no-cache" });
  if (!response.ok) throw new Error(t("Les prédictions sont introuvables. Lancer analysis/valorant_prediction.py."));
  found = await response.json();
  return found;
}

function duel(teams) {
  const box = h("div", { class: "duel" });
  const options = (current, other) => [...Object.entries(REGIONS), [null, t("Autres")]].map(([id, label]) => [label, teams.filter((entry) => (entry.region ?? null) === id).sort((a, b) => a.team.localeCompare(b.team))])
    .filter(([, group]) => group.length).map(([label, group]) => h("optgroup", { label }, group.map(({ team }) => h("option", { value: team, selected: team === current.team, disabled: team === other.team }, team))));
  const paint = (focus) => {
    const [first, second] = pair(teams, params.a, params.b);
    const chance = winChance(first.strength, second.strength);
    const side = (name, label, mine, other, share) => h("div", { class: "side" }, crest(mine.team, 72),
      h("select", { name, "aria-label": label, onchange: (event) => { setParams({ ...params, a: first.team, b: second.team, [name]: event.target.value }); keepUrl(); paint(name); } }, options(mine, other)),
      h("b", {}, percent(share)));
    box.replaceChildren(side("a", t("Première équipe"), first, second, chance), side("b", t("Seconde équipe"), second, first, 1 - chance),
      h("div", { class: "odds", role: "img", "aria-label": `${first.team} ${percent(chance)}, ${second.team} ${percent(1 - chance)}` }, h("i", { style: `width:${100 * chance}%;background:${teamColor(first.team)}` }), h("i", { style: `flex:1;background:${teamColor(second.team)}` })));
    if (focus) box.querySelector(`[name=${focus}]`).focus();
  };
  paint();
  return box;
}

const ranking = (teams) => dataTable(teams, [
  { label: "#", num: true, cell: (row) => String(row.rank) },
  { label: t("Équipe"), cell: (row) => teamLink(row.team) },
  { label: t("Région"), cell: (row) => REGIONS[row.region] ?? "–" },
  { label: t("Force"), title: t("Points Elo : toutes les équipes partent de 1 500"), num: true, cell: (row) => fixed(row.strength, 0) },
  { label: t("Face à une équipe à 1 500"), num: true, cell: (row) => percent(winChance(row.strength, 1500)) },
  { label: t("Matchs"), num: true, cell: (row) => String(row.matches) },
  { label: t("Dernier match"), cell: (row) => day(row.last_match) },
]);

const comparison = (models) => dataTable(models, [
  { label: t("Modèle"), cell: (row) => row.name === "base" ? h("b", {}, MODELS[row.name]) : MODELS[row.name] },
  { label: t("Vainqueurs trouvés"), num: true, cell: (row) => percent(row.accuracy, 1) },
  { label: t("Perte logarithmique"), title: t("Plus bas est meilleur ; punit une certitude démentie"), num: true, cell: (row) => fixed(row.log_loss, 3) },
  { label: t("Score de Brier"), title: t("Plus bas est meilleur ; écart au carré entre annonce et résultat"), num: true, cell: (row) => fixed(row.brier, 3) },
  { label: t("Gain au réglage"), title: t("Perte logarithmique gagnée sur l'Elo simple, ± une erreur type"), num: true, cell: (row) => gain(row.tuning_gain, row.tuning_error) },
  { label: t("Gain ensuite"), title: t("Le même gain, sur les matchs de mesure"), num: true, cell: (row) => gain(row.test_gain, row.test_error) },
]);

const calibration = (rows) => dataTable(rows, [
  { label: t("Chance donnée au favori"), cell: (row) => row.to === 1 ? t`${fixed(100 * row.from, 0)} % et plus` : t`${fixed(100 * row.from, 0)} à ${fixed(100 * row.to, 0)} %` },
  { label: t("Matchs"), num: true, cell: (row) => String(row.matches) },
  { label: t("Annoncé"), num: true, cell: (row) => percent(row.announced) },
  { label: t("Observé"), num: true, cell: (row) => percent(row.observed) },
  { label: t("Marge à 95 %"), num: true, cell: (row) => t`${fixed(100 * row.low, 0)} à ${fixed(100 * row.high, 0)} %` },
]);

export async function predictions(page) {
  const data = await read();
  const teams = data.teams.map((entry, index) => ({ ...entry, rank: index + 1 }));
  const base = data.models.find((model) => model.name === "base");
  await listPage(page, {
    title: t("Prédictions"), intro: t`Une probabilité tirée des seuls résultats passés, arrêtée au ${day(data.last_match)}.`,
    render: () => isGameChangers() ? empty(t("Le modèle ne couvre que le circuit principal : Game Changers a trop peu de matchs collectés.")) : h("div", { class: "stack", style: "--gap:32px" },
      h("p", { class: "note" }, h("b", {}, t("Aucun usage pour des paris.")), " ", t("Ce modèle est un exercice de statistique. Son avantage sur le hasard est mince, et les conditions de Riot Games et de GRID interdisent d'employer leurs données pour parier.")),
      section(t("Face à face"), null, duel(teams)),
      section(t("Classement de force"), h("span", { class: "muted small" }, t`Équipes d'au moins ${data.min_matches} matchs`), ranking(teams.filter((entry) => !region() || entry.region === region()))),
      section(t("Ce que vaut le modèle"), h("span", { class: "muted small" }, t`${data.test_matches} matchs de mesure, à partir du ${day(data.split)}`),
        h("p", { class: "prose" }, t`Le modèle trouve ${percent(base.accuracy, 1)} des vainqueurs, contre 50 % à pile ou face. Chaque match a été prédit avant que son résultat ne soit appris.`),
        comparison(data.models),
        h("p", { class: "prose" }, t`Aucun ajout n'est retenu : il devait gagner plus d'une erreur type sur ${data.tuning_matches} matchs de réglage, puis de nouveau sur les matchs de mesure. Le Rating des joueurs ne réussit que la première épreuve, la région que la seconde.`)),
      section(t("Calibration"), h("span", { class: "muted small" }, t("Un favori à 60 % gagne-t-il 60 fois sur cent ?")), calibration(data.calibration)),
      section(t("Limites"), null, h("ul", { class: "limits" }, [
        t("Une seule saison : les marges restent larges, et un écart de quelques points ne prouve rien."),
        t("Le modèle ignore les changements d'effectif, le format du match et les cartes choisies."),
        t("Les régions se rencontrent peu : comparer deux équipes de ligues différentes est plus fragile."),
        t("Les chances très serrées ne disent presque rien : entre 50 et 55 %, le favori annoncé a perdu plus souvent qu'il n'a gagné."),
      ].map((text) => h("li", {}, text)))),
    ),
  });
}
