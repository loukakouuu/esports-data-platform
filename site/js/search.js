// La recherche générale : tout ce que le site connaît, fautes de frappe comprises.
// « neon haven » ou « marteen vandal » mènent à une liste déjà filtrée.

import { h } from "./dom.js";
import { t } from "./i18n.js";
import { lexicon, SERIES, SHEETS, WEAPONS } from "./lexicon.js";
import { to } from "./state.js";
import { entryIcon } from "./ui.js";
import { find, understand } from "./words.js";

const TITLES = { joueur: t("Joueurs"), equipe: t("Équipes"), agent: "Agents", carte: t("Cartes"), arme: t("Armes"), tournoi: t("Tournois"), region: t("Régions"), role: t("Rôles"), categorie: t("Catégories d'armes"), grid: t("Joueurs vus chez GRID") };
const LISTS = [["joueurs", t("Joueurs"), SHEETS], ["matchs", t("Matchs"), SERIES], ["armes", t("Armes"), WEAPONS]];

function results(text, entries) {
  const groups = new Map();
  for (const { entry } of find(text, entries)) {
    if (entry.hidden) continue;
    if (!groups.has(entry.kind)) groups.set(entry.kind, []);
    if (groups.get(entry.kind).length < 5) groups.get(entry.kind).push(entry);
  }
  if (groups.size) return [...groups].map(([kind, found]) => [TITLES[kind], found]);
  // Plusieurs noms à la fois : proposer les listes qui les comprennent tous.
  const lists = LISTS.flatMap(([page, title, table]) => {
    const parts = understand(text, entries.filter((entry) => Object.hasOwn(table, entry.kind)));
    return parts ? [{ name: `${title} : ${parts.map(([first]) => first.name).join(" + ")}`, href: () => to(page, null, { recherche: text.trim(), region: undefined }) }] : [];
  });
  return lists.length ? [[t("Combinaison"), lists]] : [];
}

export async function openSearch(text = "") {
  if (document.querySelector("dialog.search")) return;
  let entries = null;
  let links = [];
  let at = 0;
  const hits = h("div", { class: "hits", role: "listbox", id: "hits", "aria-label": t("Résultats") });
  const mark = () => links.forEach((link, position) => {
    link.setAttribute("aria-selected", String(position === at));
    if (position === at) { link.scrollIntoView({ block: "nearest" }); input.setAttribute("aria-activedescendant", link.id); }
  });
  const show = () => {
    const groups = entries ? results(input.value, entries) : [];
    links = [];
    at = 0;
    hits.replaceChildren(...groups.flatMap(([kind, found]) => [h("h3", {}, kind), ...found.map((entry) => {
      const link = h("a", { href: entry.href(), role: "option", id: `hit-${links.length}`, tabindex: "-1", onclick: () => dialog.close() }, entryIcon(entry), h("span", {}, entry.name), entry.note ? h("small", {}, entry.note) : null);
      links.push(link);
      return link;
    })]));
    if (!links.length) hits.replaceChildren(h("p", { class: "state", style: "padding:20px 14px" }, input.value ? t("Aucun résultat.") : t("Un joueur, une équipe ou son abréviation, un agent, une carte, une arme, un tournoi. Ou plusieurs : « neon haven », « marteen vandal ».")));
    mark();
  };
  const input = h("input", { type: "search", placeholder: t("Rechercher"), value: text, "aria-label": t("Rechercher"), role: "combobox", "aria-expanded": "true", "aria-controls": "hits", autocomplete: "off", spellcheck: "false", oninput: show, onkeydown: (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); at = (at + (event.key === "ArrowDown" ? 1 : -1) + links.length) % (links.length || 1); mark(); }
    if (event.key === "Enter") { event.preventDefault(); links[at]?.click(); }
  } });
  const dialog = h("dialog", { class: "search", "aria-label": t("Recherche"), onclick: (event) => { if (event.target === dialog) dialog.close(); } }, input, hits);
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  input.focus();
  show();
  entries = await lexicon();
  show();
}
