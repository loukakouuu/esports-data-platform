// Me comparer : ses propres statistiques, recopiées à la main, face à celles d'un pro.
//
// Rien ne quitte le navigateur : ce qui est écrit reste dans localStorage, et n'entre pas
// dans l'adresse, qui se partage.

import { ASKED, closest, COMPARED, LOWER, median, profile, usable } from "../compare.js";
import { format, h } from "../dom.js";
import { locale, t } from "../i18n.js";
import { params, to } from "../state.js";
import { isPlayer, METRICS, playersSql } from "../stats.js";
import { crest, dataTable, empty, listPage, meter, playerLink, records, section } from "../ui.js";

const KEY = "esports-data.compte";
// Sous ce volume, les chiffres d'un pro tiennent à quelques cartes.
const FEW = 200;

const FIELDS = {
  acs: ["ACS", "210"], kd: ["K/D", (1.05).toLocaleString(locale)], adr: ["ADR", "140"], kast: [t("KAST, en %"), "72"], hs: [t("Tirs à la tête, en %"), "25"],
  premiers: [t("Premiers kills"), "60"], morts: [t("Premières morts"), "55"], manches: [t("Manches jouées"), "500"],
};

function kept() {
  try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; }
}
function keep(written) {
  try { localStorage.setItem(KEY, JSON.stringify(written)); } catch { /* stockage refusé : la saisie vaut pour cette visite */ }
}

const digits = (name) => METRICS[name].digits ?? 1;
const shown = (name, value, sign = "") => typeof value !== "number" ? "–" : `${sign}${Math.abs(value).toLocaleString(locale, { minimumFractionDigits: digits(name), maximumFractionDigits: digits(name) })}${METRICS[name].unit ?? ""}`;

function gap(name, mine, theirs) {
  if (typeof mine !== "number" || typeof theirs !== "number") return "–";
  const rounded = Number((mine - theirs).toFixed(digits(name)));
  if (!rounded) return shown(name, 0);
  const better = rounded > 0 !== LOWER.includes(name);
  // L'écart entre deux pourcentages se compte en points : pas de « % ».
  return h("span", { class: better ? "win" : "loss" }, shown(name, rounded, rounded > 0 ? "+" : "−").replace(METRICS[name].unit ?? "", ""));
}

function facing(mine, pro, pool) {
  const cell = (name, value, other, color) => h("div", { class: "against" }, h("span", {}, shown(name, value)), typeof value === "number" ? meter((100 * value) / Math.max(value, other ?? 0, 0.01), color) : null);
  return dataTable(COMPARED.map((name) => ({ name, mine: mine[name], pro: pro[name] })), [
    { label: t("Statistique"), cell: ({ name }) => h("span", { title: METRICS[name].title }, METRICS[name].long ? t`${METRICS[name].long}, pour 100 manches` : METRICS[name].label) },
    { label: t("Toi"), num: true, cell: (row) => cell(row.name, row.mine, row.pro, "var(--accent)") },
    { label: pro.nom, num: true, cell: (row) => cell(row.name, row.pro, row.mine) },
    { label: t("Écart"), num: true, cell: (row) => gap(row.name, row.mine, row.pro) },
    { label: t("Médiane des pros"), title: t("La moitié des pros fait plus, l'autre moins"), num: true, cell: (row) => shown(row.name, median(pool.map((player) => player[row.name]))) },
  ]);
}

function alike(mine, pool) {
  const names = usable(mine, pool);
  if (Object.keys(mine).length < 2) return empty(t("Écris au moins deux statistiques pour trouver le pro qui te ressemble le plus."));
  const found = closest(mine, pool);
  if (!found.length) return empty(t("Trop peu de pros ont toutes ces statistiques avec ces filtres."));
  return dataTable(found, [
    { label: t("Joueur"), cell: (row) => playerLink(row.player, row.nom, row.agent, 32, row.role) },
    { label: t("Équipe"), cell: (row) => h("span", { class: "who" }, crest(row.equipe, 28), h("span", {}, row.equipe)) },
    ...names.map((name) => ({ label: METRICS[name].label, title: METRICS[name].title, num: true, cell: (row) => shown(name, row[name]) })),
    { label: "", num: true, cell: (row) => h("a", { class: "more", href: to("comparer", null, { joueur: row.player, agent: params.agent, carte: params.carte }) }, t("Comparer")) },
  ]);
}

export async function compare(page) {
  const written = kept();
  const result = h("div", { class: "stack", style: "--gap:32px", "aria-live": "polite" });
  let pool = [];
  let pro;

  const paint = () => {
    const { mine, wrong } = profile(written);
    for (const input of form.querySelectorAll("input")) input.setAttribute("aria-invalid", String(wrong.includes(input.name)));
    fault.textContent = wrong.length ? t`À corriger : ${wrong.map((name) => FIELDS[name][0]).join(", ")}. Un nombre positif, 100 au plus pour un pourcentage.` : "";
    const used = usable(mine, pool).map((name) => METRICS[name].label);
    result.replaceChildren(
      !pro ? empty(params.joueur ? t("Ce pro n'a aucune manche avec ces filtres.") : t("Aucun pro n'a joué cet agent sur cette carte. Change de filtre.")) : section(t`Toi face à ${pro.nom}`, h("span", { class: "muted small" }, t`${pro.equipe}, ${format(pro.manches)} manches`),
        pro.manches < FEW ? h("p", { class: "note" }, t`Seulement ${format(pro.manches)} manches de ${pro.nom} avec ces filtres : ses chiffres peuvent tenir à quelques bonnes cartes.`) : null,
        pro.estime ? h("p", { class: "note" }, t("Ligue chinoise : Liquipedia n'y relève que l'ACS et le K/D parmi ces statistiques.")) : null,
        facing(mine, pro, pool)),
      section(t("Les pros qui te ressemblent le plus"), h("span", { class: "muted small" }, used.length > 1 ? t`D'après : ${used.join(", ")}` : ""), alike(mine, pool)));
  };

  const fields = Object.entries(FIELDS).map(([name, [label, example]]) => h("label", { class: "field" }, h("span", {}, label),
    h("input", { type: "text", inputmode: ASKED[name].whole ? "numeric" : "decimal", name, value: written[name] ?? "", placeholder: example, autocomplete: "off", maxlength: "9", "aria-describedby": "compte-faute", oninput: (event) => { written[name] = event.target.value; keep(written); paint(); } })));
  const fault = h("p", { class: "error", id: "compte-faute", role: "status" });
  const form = h("form", { class: "account", onsubmit: (event) => event.preventDefault() }, h("div", { class: "fields" }, fields), fault,
    h("div", { class: "row between" }, h("p", { class: "muted small" }, t("Recopie tes chiffres depuis le jeu ou un site de statistiques, sur le même agent et la même carte si tu en choisis. Ils restent dans ton navigateur. Les premiers kills et premières morts demandent aussi tes manches jouées.")),
      h("button", { type: "button", onclick: () => {
        for (const name of Object.keys(written)) delete written[name];
        for (const input of form.querySelectorAll("input")) input.value = "";
        try { localStorage.removeItem(KEY); } catch { /* rien n'était gardé */ }
        paint();
      } }, t("Effacer mes chiffres"))));

  await listPage(page, {
    title: t("Me comparer"), intro: t("Tes statistiques Valorant face à celles d'un pro."),
    filters: { main: ["joueur", "agent", "carte"] },
    render: async () => {
      const use = ["agent", "carte"];
      pool = await records(playersSql({ use, limit: 100000, least: undefined }));
      pro = params.joueur ? (await records(playersSql({ use, limit: 1, least: 0, asked: isPlayer(params.joueur), scope: { fiche: true } })))[0] : pool[0];
      paint();
      return h("div", { class: "stack", style: "--gap:24px" }, section(t("Tes chiffres"), null, form),
        h("p", { class: "note" }, t("Un repère, pas un niveau : tes adversaires et ceux d'un pro ne sont pas les mêmes. Un ACS de 220 en partie classée ne vaut pas 220 en VCT.")), result);
    },
  });
}
