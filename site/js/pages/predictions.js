// Les prédictions : deux équipes face à face, le classement, et ce que vaut le modèle.

import { h } from "../dom.js";
import { pair, winChance } from "../elo.js";
import { locale, t } from "../i18n.js";
import { isGameChangers, keepUrl, params, region, REGIONS, setParams } from "../state.js";
import { crest, dataTable, day, empty, listPage, section, teamColor, teamLink } from "../ui.js";

const fixed = (value, digits) => value.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const percent = (share, digits = 0) => t`${fixed(100 * share, digits)} %`;
const signed = (value) => `${value < 0 ? "−" : "+"}${fixed(Math.abs(value), 4)}`;
const gain = (found) => found ? `${signed(found.gain)} ± ${fixed(found.error, 4)}` : "–";
// Une page de Liquipedia départage les homonymes entre parenthèses : « Neon (Argentine player) ».
const five = (entry) => entry.players.map((name) => name.replace(/ \(.*\)$/, "")).join(", ");

const MODELS = {
  chance: t("Pile ou face"), previous: t("Elo par équipe, saison seule : l'ancien modèle"),
  team: t("Elo par équipe, avec l'historique"), player: t("Elo par joueur, avec l'historique : celui du site"),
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
      h("b", {}, percent(share)), h("span", { class: "muted small" }, five(mine)));
    box.replaceChildren(side("a", t("Première équipe"), first, second, chance), side("b", t("Seconde équipe"), second, first, 1 - chance),
      h("div", { class: "odds", role: "img", "aria-label": `${first.team} ${percent(chance)}, ${second.team} ${percent(1 - chance)}` }, h("i", { style: `width:${100 * chance}%;background:${teamColor(first.team)}` }), h("i", { style: `flex:1;background:${teamColor(second.team)}` })));
    if (focus) box.querySelector(`[name=${focus}]`).focus();
  };
  paint();
  return box;
}

const ranking = (teams, average) => dataTable(teams, [
  { label: "#", num: true, cell: (row) => String(row.rank) },
  { label: t("Équipe"), cell: (row) => teamLink(row.team) },
  { label: t("Région"), cell: (row) => REGIONS[row.region] ?? "–" },
  { label: t("Force"), title: t("Points Elo : la moyenne des joueurs du dernier cinq"), num: true, cell: (row) => fixed(row.strength, 0) },
  { label: t("Face à l'équipe moyenne"), title: t("Chance de battre une équipe de force moyenne dans ce classement"), num: true, cell: (row) => percent(winChance(row.strength, average)) },
  { label: t("Matchs"), num: true, cell: (row) => String(row.matches) },
  { label: t("Dernier match"), cell: (row) => day(row.last_match) },
  { label: t("Dernier cinq aligné"), cell: (row) => h("span", { class: "muted small" }, five(row)) },
]);

const comparison = (data) => dataTable(data.models, [
  { label: t("Modèle"), cell: (row) => row.name === "player" ? h("b", {}, MODELS[row.name]) : MODELS[row.name] },
  { label: t("Vainqueurs trouvés"), num: true, cell: (row) => percent(row.accuracy, 1) },
  { label: t("Perte logarithmique"), title: t("Plus bas est meilleur ; punit une certitude démentie"), num: true, cell: (row) => fixed(row.log_loss, 3) },
  { label: t("Score de Brier"), title: t("Plus bas est meilleur ; écart au carré entre annonce et résultat"), num: true, cell: (row) => fixed(row.brier, 3) },
  { label: t`Gain en ${data.tuning_season}`, title: t("Perte logarithmique gagnée sur l'ancien modèle, ± une erreur type, sur la saison de réglage"), num: true, cell: (row) => gain(row.tuning) },
  { label: t`Gain en ${data.season}`, title: t("Le même gain, sur les matchs de mesure"), num: true, cell: (row) => gain(row.test) },
]);

const STAGES = { early: t("Une équipe a joué moins de cinq matchs"), later: t("Les deux en ont joué au moins cinq") };
const stages = (rows) => dataTable(rows, [
  { label: t("Moment de la saison"), cell: (row) => STAGES[row.name] },
  { label: t("Matchs"), num: true, cell: (row) => String(row.matches) },
  { label: t("Ancien modèle"), title: t("Vainqueurs trouvés"), num: true, cell: (row) => percent(row.previous.accuracy, 1) },
  { label: t("Modèle par joueur"), title: t("Vainqueurs trouvés"), num: true, cell: (row) => percent(row.player.accuracy, 1) },
  { label: t("Gain"), title: t("Perte logarithmique gagnée sur l'ancien modèle, ± une erreur type"), num: true, cell: gain },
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
  const published = data.models.find((model) => model.name === "player");
  const sure = data.calibration.at(-1);
  await listPage(page, {
    title: t("Prédictions"), intro: t`Une probabilité tirée du parcours de chaque joueur depuis ${String(data.first_season)}, arrêtée au ${day(data.last_match)}.`,
    render: () => isGameChangers() ? empty(t("Le modèle ne couvre que le circuit principal : Game Changers a trop peu de matchs collectés.")) : h("div", { class: "stack", style: "--gap:32px" },
      h("p", { class: "note" }, h("b", {}, t("Aucun usage pour des paris.")), " ", t("Ce modèle est un exercice de statistique. Son avantage sur le hasard est mince, et les conditions de Riot Games et de GRID interdisent d'employer leurs données pour parier.")),
      section(t("Face à face"), null, duel(teams)),
      section(t("Classement de force"), h("span", { class: "muted small" }, t`Équipes d'au moins ${data.min_matches} matchs`), ranking(teams.filter((entry) => !region() || entry.region === region()), data.average)),
      section(t("Comment il marche"), null,
        h("p", { class: "prose" }, t`Chaque joueur a son propre niveau, qu'il emporte quand il change d'équipe. Une équipe vaut la moyenne des joueurs qu'elle aligne. Le modèle a appris de ${data.matches} matchs et ${data.players} joueurs ; ceux qui ont quitté la scène comptent encore pour ceux qu'ils ont affrontés, mais seules les équipes de ${String(data.season)} sont classées.`)),
      section(t("Ce que vaut le modèle"), h("span", { class: "muted small" }, t`Réglé sur ${data.tuning_matches} matchs de ${String(data.tuning_season)}, mesuré sur les ${data.test_matches} de ${String(data.season)}`),
        h("p", { class: "prose" }, t`Le modèle trouve ${percent(published.accuracy, 1)} des vainqueurs, contre 50 % à pile ou face. Chaque match a été prédit avant que son résultat ne soit appris.`),
        comparison(data),
        h("p", { class: "prose" }, t`Le gain vient surtout de l'historique. À historique égal, suivre les joueurs plutôt que les équipes ne change rien en ${String(data.tuning_season)} (${gain(data.over_team.tuning)}) et aide en ${String(data.season)} (${gain(data.over_team.test)}) : c'est probable, pas prouvé.`),
        stages(data.stages),
        h("p", { class: "prose" }, t("C'est au début de la saison que le modèle par joueur apporte le plus. Une fois cinq matchs joués, son avance sur l'ancien ne se distingue plus du hasard."))),
      section(t("Calibration"), h("span", { class: "muted small" }, t("Un favori à 60 % gagne-t-il 60 fois sur cent ?")), calibration(data.calibration)),
      section(t("Limites"), null, h("ul", { class: "limits" }, [
        t`Les matchs de ${String(data.season)} avaient déjà servi à juger l'ancien modèle : la vraie confirmation viendra de la saison suivante.`,
        t("Le modèle ignore le format du match, les cartes choisies et la forme du jour. La page retient le dernier cinq aligné : une recrue n'y figure qu'après son premier match."),
        t("Tous les joueurs d'une équipe gagnent les mêmes points : leurs statistiques individuelles ne comptent pas."),
        t("Les régions se rencontrent peu : comparer deux équipes de ligues différentes est plus fragile."),
        t`Il est trop sûr de lui avec les grands favoris : au-delà de 70 %, il annonce ${percent(sure.announced)} et observe ${percent(sure.observed)}. Entre 50 et 55 %, autant tirer à pile ou face.`,
      ].map((text) => h("li", {}, text)))),
    ),
  });
}
