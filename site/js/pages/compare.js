// Me comparer : ses propres statistiques, recopiées ou importées, face à celles d'un pro.
//
// Ce qui est écrit reste dans localStorage, et n'entre pas dans l'adresse, qui se partage.
// Seul l'import sort du navigateur : le Riot ID et la clé vont à HenrikDev, à la demande.

import { gather, lastMatches, riotId } from "../account.js";
import { ASKED, closest, COMPARED, LOWER, median, profile, usable } from "../compare.js";
import { count, format, h } from "../dom.js";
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

// La clé s'oublie à la fermeture de l'onglet : c'est un secret, pas un réglage.
const SECRET = "esports-data.cle";
const secret = (value) => { try { return value === undefined ? sessionStorage.getItem(SECRET) ?? "" : sessionStorage.setItem(SECRET, value); } catch { return ""; } };

const REFUSED = {
  401: t("Cette clé est refusée. Vérifie que tu l'as copiée en entier."), 403: t("Cette clé est refusée. Vérifie que tu l'as copiée en entier."),
  404: t("Ce Riot ID est introuvable. Il s'écrit pseudo#tag."), 429: t("Trop de demandes en une minute. Réessaie dans un instant."),
};

// Le formulaire d'import. `loaded` reçoit les parties lues.
function importer(loaded) {
  const said = h("p", { class: "muted small", role: "status" });
  const say = (text, wrong = false) => { said.className = wrong ? "error" : "muted small"; said.textContent = text; };
  const button = h("button", { type: "submit", class: "primary" }, t("Importer mes parties classées"));
  const form = h("form", { class: "import", onsubmit: async (event) => {
    event.preventDefault();
    const id = riotId(form.elements.riot.value);
    const key = form.elements.cle.value.trim();
    if (!id) return say(REFUSED[404], true);
    if (!/^[\x21-\x7e]+$/.test(key)) return say(REFUSED[401], true);
    secret(key);
    button.disabled = true;
    say(t("Lecture des dernières parties…"));
    try {
      const { lines, partial } = await lastMatches({ ...id, key });
      if (!lines.length) say(t("Aucune partie classée récente sur ce compte."), true);
      else { loaded(lines); say(t`${count(lines.length, "partie classée lue", "parties classées lues")}.${partial ? t(" La suite n'a pas répondu.") : ""}`); }
    } catch (error) {
      say(REFUSED[error.status] ?? t("L'API de HenrikDev n'a pas répondu. Tu peux toujours écrire tes chiffres à la main."), true);
    } finally { button.disabled = false; }
  } },
    h("div", { class: "fields" },
      h("label", { class: "field" }, h("span", {}, "Riot ID"), h("input", { type: "text", name: "riot", placeholder: t("pseudo#tag"), required: true, maxlength: "45", autocomplete: "off", spellcheck: "false" })),
      h("label", { class: "field" }, h("span", {}, t("Ta clé HenrikDev")), h("input", { type: "password", name: "cle", value: secret(), required: true, maxlength: "200", autocomplete: "off" }))),
    h("label", { class: "consent" }, h("input", { type: "checkbox", name: "accord", required: true }), h("span", {}, t("C'est mon compte, ou son propriétaire est d'accord."))),
    h("div", { class: "row" }, button, said),
    h("p", { class: "muted small" }, t("Ton Riot ID et ta clé partent de ton navigateur vers HenrikDev, et nulle part ailleurs. La clé s'oublie quand tu fermes l'onglet. C'est une API non officielle : Riot Games ne l'a ni faite ni approuvée. "),
      h("a", { href: "https://github.com/Henrik-3/unofficial-valorant-api#authentication-and-rate-limits", rel: "noreferrer" }, t("Obtenir une clé gratuite")), "."));
  return h("details", {}, h("summary", {}, t("Importer depuis mon compte Valorant")), form);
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
  // Les parties importées, tant que rien n'est retouché à la main : un filtre changé les recompte.
  let matches = null;
  const fill = () => {
    const found = matches && gather(matches, { agent: params.agent, map: params.carte });
    origin.textContent = !matches ? "" : found ? t`D'après ${count(found.matches, "partie classée", "parties classées")} de ton compte, avec ces filtres.` : t("Aucune de tes parties importées avec cet agent et cette carte.");
    if (!matches) return;
    for (const input of form.querySelectorAll("input")) {
      const value = found?.values[input.name] ?? "";
      written[input.name] = input.value = locale === "fr-FR" ? value.replace(".", ",") : value;
    }
    keep(written);
  };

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
    h("input", { type: "text", inputmode: ASKED[name].whole ? "numeric" : "decimal", name, value: written[name] ?? "", placeholder: example, autocomplete: "off", maxlength: "9", "aria-describedby": "compte-faute", oninput: (event) => { matches = null; fill(); written[name] = event.target.value; keep(written); paint(); } })));
  const fault = h("p", { class: "error", id: "compte-faute", role: "status" });
  const origin = h("p", { class: "small", role: "status" });
  const form = h("form", { class: "account", onsubmit: (event) => event.preventDefault() }, h("div", { class: "fields" }, fields), origin, fault,
    h("div", { class: "row between" }, h("p", { class: "muted small" }, t("Recopie tes chiffres depuis le jeu ou un site de statistiques, sur le même agent et la même carte si tu en choisis. Ils restent dans ton navigateur. Les premiers kills et premières morts demandent aussi tes manches jouées.")),
      h("button", { type: "button", onclick: () => {
        matches = null;
        fill();
        for (const name of Object.keys(written)) delete written[name];
        for (const input of form.querySelectorAll("input")) input.value = "";
        try { localStorage.removeItem(KEY); } catch { /* rien n'était gardé */ }
        paint();
      } }, t("Effacer mes chiffres"))));

  const account = h("div", { class: "account" }, importer((lines) => { matches = lines; fill(); paint(); }));

  await listPage(page, {
    title: t("Me comparer"), intro: t("Tes statistiques Valorant face à celles d'un pro."),
    filters: { main: ["joueur", "agent", "carte"] },
    render: async () => {
      const use = ["agent", "carte"];
      pool = await records(playersSql({ use, limit: 100000, least: undefined }));
      pro = params.joueur ? (await records(playersSql({ use, limit: 1, least: 0, asked: isPlayer(params.joueur), scope: { fiche: true } })))[0] : pool[0];
      fill();
      paint();
      return h("div", { class: "stack", style: "--gap:24px" }, section(t("Tes chiffres"), null, h("div", { class: "stack" }, account, form)),
        h("p", { class: "note" }, t("Un repère, pas un niveau : tes adversaires et ceux d'un pro ne sont pas les mêmes. Un ACS de 220 en partie classée ne vaut pas 220 en VCT.")), result);
    },
  });
}
