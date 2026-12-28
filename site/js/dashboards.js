// Dashboards : ceux du site, ceux du visiteur, et ceux reçus par un lien.

import { draw } from "./charts.js";
import { query } from "./db.js";
import { ask, h, resultTable } from "./dom.js";
import { t } from "./i18n.js";
import { bind, PARAMETERS, parametersIn } from "./parameters.js";
import { DASHBOARDS } from "./presets.js";
import { laboTabs } from "./labo.js";
import { to } from "./state.js";
import * as store from "./store.js";

const options = new Map();
async function choicesOf(name) {
  if (!options.has(name)) options.set(name, (await query(PARAMETERS[name].sql)).rows.map((row) => String(row[0])));
  return options.get(name);
}

async function filters(board, values, changed) {
  const used = [...new Set(board.widgets.flatMap((widget) => parametersIn(widget.sql)))];
  const order = Object.keys(PARAMETERS).filter((name) => used.includes(name));
  return Promise.all(order.map(async (name) => {
    const parameter = PARAMETERS[name];
    const set = (value) => { values[name] = value; changed(); };
    if (parameter.number && !parameter.sql) {
      return h("label", { class: "field" }, parameter.label, h("input", { type: "number", min: "0", step: "100", style: "width:120px", value: values[name] ?? parameter.value, onchange: (event) => set(event.target.valueAsNumber || 0) }));
    }
    const known = await choicesOf(name);
    if (parameter.search) {
      const list = h("datalist", { id: `list-${name}` }, known.map((value) => h("option", { value })));
      const input = h("input", { type: "text", list: list.id, value: values[name] ?? "", onchange: () => {
        const found = known.find((value) => value.toLowerCase() === input.value.trim().toLowerCase());
        input.setCustomValidity(found || !input.value ? "" : t("Aucun joueur de ce nom."));
        input.reportValidity();
        if (found) { input.value = found; set(found); }
      } });
      return h("label", { class: "field" }, parameter.label, input, list);
    }
    return h("label", { class: "field" }, parameter.label, h("select", { onchange: (event) => set(event.target.value || null) },
      h("option", { value: "" }, parameter.all), known.map((value) => h("option", { value, selected: value === values[name] }, value))));
  }));
}

function widgetCard(widget, tools) {
  const body = h("div", { class: "body" });
  let result = null;
  let raw = false;
  const toggle = widget.type === "table" || widget.type === "stat" ? null
    : h("button", { type: "button", class: "ghost", onclick: () => { raw = !raw; toggle.textContent = raw ? t("Graphique") : t("Tableau"); paint(); } }, t("Tableau"));
  function paint() {
    if (!result) return;
    if (raw) { body.observer?.disconnect(); body.replaceChildren(resultTable(result)); } else draw(body, result, widget);
  }
  const card = h("article", { class: "card widget", "data-w": widget.largeur ?? 6 }, h("header", {}, h("h2", {}, widget.titre), toggle), body,
    widget.note ? h("p", { class: "small muted" }, widget.note) : null, tools);
  let turn = 0;
  const refresh = async (values) => {
    const mine = ++turn;
    body.setAttribute("aria-busy", "true");
    try {
      const found = await query(bind(widget.sql, values));
      if (mine !== turn) return;
      result = found;
      paint();
    } catch (error) {
      if (mine !== turn) return;
      result = null;
      body.observer?.disconnect();
      body.replaceChildren(h("p", { class: "error" }, error.message));
    }
    body.removeAttribute("aria-busy");
  };
  return { card, refresh };
}

const open = (id) => { location.hash = to("labo", id); };

export async function dashboards(page, id, shared) {
  let origin = "site";
  let board = DASHBOARDS.find((known) => known.id === id);
  if (shared) {
    origin = "lien";
    try { board = await store.decode(shared); } catch { board = null; }
  } else if (!board && id) { board = store.get(id); origin = "visiteur"; }
  if (!id && !shared) return gallery(page);
  const missing = !board;
  if (!board) { board = DASHBOARDS[0]; origin = "site"; }

  const values = { ...(board.valeurs ?? {}) };
  const mine = store.load();
  const change = (edit) => { const current = store.get(board.id); edit(current); store.put(current); dashboards(page, board.id); };

  const cards = board.widgets.map((widget, index) => widgetCard(widget, origin === "visiteur" ? h("div", { class: "tools" },
    h("a", { class: "button small", href: to("labo", "sql", { dashboard: board.id, graphique: index }) }, t("Modifier")),
    h("button", { type: "button", disabled: index === 0, onclick: () => change((current) => current.widgets.splice(index - 1, 0, ...current.widgets.splice(index, 1))) }, t("Avancer")),
    h("button", { type: "button", disabled: index === board.widgets.length - 1, onclick: () => change((current) => current.widgets.splice(index + 1, 0, ...current.widgets.splice(index, 1))) }, t("Reculer")),
    h("button", { type: "button", onclick: () => change((current) => { const sizes = [3, 6, 12]; current.widgets[index].largeur = sizes[(sizes.indexOf(current.widgets[index].largeur) + 1) % 3]; }) }, t("Largeur")),
    h("button", { type: "button", onclick: async () => {
      if (await ask(t("Retirer ce graphique ?"), [{ text: t`« ${widget.titre} » sera retiré de ce dashboard.` }], t("Retirer"))) change((current) => current.widgets.splice(index, 1));
    } }, t("Retirer"))) : null));
  const refresh = () => Promise.all(cards.map((card) => card.refresh(values)));

  const copy = () => open(store.create(origin === "site" ? t`${board.titre} (copie)` : board.titre, structuredClone(board.widgets), { ...values }).id);
  const share = async (event) => {
    const button = event.currentTarget;
    const link = `${location.origin}${location.pathname}#/valorant/partage/${await store.encode({ titre: board.titre, widgets: board.widgets, valeurs: values })}`;
    try {
      await navigator.clipboard.writeText(link);
      button.textContent = t("Lien copié");
      setTimeout(() => { button.textContent = t("Partager"); }, 2000);
    } catch { await ask(t("Copier ce lien"), [{ name: "lien", label: t("Lien"), value: link }], t("Fermer")); }
  };
  const buttons = [
    h("button", { type: "button", onclick: share }, t("Partager")),
    origin === "visiteur" ? h("a", { class: "button", href: to("labo", "sql") }, t("Ajouter un graphique")) : h("button", { type: "button", class: "primary", onclick: copy }, origin === "lien" ? t("Enregistrer chez moi") : t("Copier et modifier")),
    origin === "visiteur" ? h("button", { type: "button", onclick: async () => {
      const answer = await ask(t("Renommer le dashboard"), [{ name: "titre", label: t("Titre"), value: board.titre }], t("Renommer"));
      if (answer) change((current) => { current.titre = answer.titre; });
    } }, t("Renommer")) : null,
    origin === "visiteur" ? h("button", { type: "button", onclick: async () => {
      if (await ask(t("Supprimer ce dashboard ?"), [{ text: t`« ${board.titre} » sera supprimé de ce navigateur, sans retour possible.` }], t("Supprimer"))) { store.remove(board.id); open(null); }
    } }, t("Supprimer")) : null,
  ].filter(Boolean);

  const link = (known) => h("a", { class: "chip", href: to("labo", known.id), "aria-current": known.id === board.id && !shared ? "page" : null }, known.titre);
  const bar = h("div", { class: "filters" }, await filters(board, values, refresh));
  page.replaceChildren(h("div", { class: "wrap", style: "gap:24px" }, laboTabs("dashboards"),
    h("nav", { class: "chips", "aria-label": "Dashboards" }, DASHBOARDS.map(link), mine.map(link)),
    missing ? h("p", { class: "banner" }, shared ? t("Ce lien de partage est illisible ou incomplet.") : t("Ce dashboard n'existe pas dans ce navigateur.")) : null,
    origin === "lien" ? h("p", { class: "banner" }, t("Dashboard reçu par un lien. Ses requêtes s'exécutent ici, sans accès au réseau.")) : null,
    h("div", { class: "row between" }, h("div", {}, h("h1", {}, board.titre), board.resume ? h("p", { class: "muted", style: "margin-top:8px" }, board.resume) : null), h("div", { class: "row" }, buttons)),
    bar.children.length ? bar : null,
    board.widgets.length ? h("div", { class: "board" }, cards.map((card) => card.card))
      : h("div", { class: "card" }, h("p", {}, t("Ce dashboard est vide. Écris une requête, puis choisis « Ajouter à un dashboard ».")))));
  await refresh();
}

function gallery(page) {
  const mine = store.load();
  const create = async () => {
    const answer = await ask(t("Nouveau dashboard"), [{ name: "titre", label: t("Titre") }], t("Créer"));
    if (answer) open(store.create(answer.titre).id);
  };
  const tile = (board, index) => h("a", { class: "tile", href: to("labo", board.id), style: `min-height:150px;background:linear-gradient(140deg, color-mix(in srgb, var(--s${(index % 8) + 1}) 45%, var(--surface)), var(--surface) 80%)` },
    h("h3", {}, board.titre), h("p", { class: "small" }, board.resume ?? t`${board.widgets.length} graphique(s)`));
  page.replaceChildren(h("div", { class: "wrap" }, laboTabs("dashboards"),
    h("div", { class: "row between" }, h("div", { class: "stack", style: "gap:8px" }, h("h1", {}, "Dashboards"), h("p", { class: "muted" }, t("Copie-en un, ou compose le tien à partir d'une requête."))), h("button", { type: "button", class: "primary", onclick: create }, t("Nouveau dashboard"))),
    h("section", { class: "stack" }, h("h2", {}, t("Prêts à lire")), h("div", { class: "tiles", style: "--min:300px" }, DASHBOARDS.map(tile))),
    h("section", { class: "stack" }, h("h2", {}, t("Les miens")), mine.length ? h("div", { class: "tiles", style: "--min:300px" }, mine.map(tile)) : h("p", { class: "muted" }, t("Aucun pour l'instant. Ils s'enregistrent dans ce navigateur.")))));
}
