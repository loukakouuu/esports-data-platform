// Requêter : du SQL, un résultat, un graphique, et de quoi le garder.

import { draw, TYPES } from "./charts.js";
import { manifest, query } from "./db.js";
import { ask, download, format, h, toCsv } from "./dom.js";
import { t } from "./i18n.js";
import { laboTabs } from "./labo.js";
import { bind, PARAMETERS, parametersIn } from "./parameters.js";
import { EXAMPLES } from "./presets.js";
import { to } from "./state.js";
import * as store from "./store.js";

let draft = { ...EXAMPLES[0], unite: "" };

// `editing` désigne le graphique d'un dashboard qu'on est en train de modifier.
export async function editor(page, parameters) {
  const board = parameters.has("dashboard") ? store.get(parameters.get("dashboard")) : null;
  const position = Number(parameters.get("graphique"));
  const editing = board?.widgets[position] ? { board, position } : null;
  if (editing) draft = { ...board.widgets[position] };
  else if (parameters.has("sql")) draft = { sql: parameters.get("sql"), type: "table" };

  const values = { ...(board?.valeurs ?? {}) };
  let result = null;
  const area = h("textarea", { class: "sql", spellcheck: "false", autocapitalize: "off", "aria-label": t("Requête SQL"), value: draft.sql, oninput: () => { draft.sql = area.value; }, onkeydown: (event) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); run(); }
  } });
  const status = h("p", { class: "muted small", role: "status" }, t("Ctrl + Entrée pour exécuter."));
  const output = h("div", {});
  const controls = h("div", { class: "row" });
  const act = h("div", { class: "row" });

  function insert(text) {
    area.focus();
    area.setRangeText(text, area.selectionStart, area.selectionEnd, "end");
    draft.sql = area.value;
  }
  function show(example) {
    draft = { ...example };
    area.value = example.sql;
    run();
  }

  async function run() {
    draft.sql = area.value;
    status.textContent = t("Exécution…");
    try {
      const sql = bind(draft.sql, values);
      result = await query(sql);
      const named = parametersIn(draft.sql);
      status.textContent = t`${format(result.rows.length)} ligne(s), ${format(Math.round(result.elapsed))} ms.` + (result.rows.length > 500 ? t(" Les 500 premières sont affichées, le CSV les contient toutes.") : "")
        + (named.length ? t` Filtres du dashboard : ${named.map((name) => `$${name} = ${values[name] ?? PARAMETERS[name].value ?? t("tout")}`).join(", ")}.` : "");
      choices();
      paint();
    } catch (error) {
      result = null;
      status.textContent = t("La requête n'a pas abouti.");
      controls.replaceChildren();
      output.replaceChildren(h("p", { class: "error" }, error.message));
    }
    actions();
  }

  // Des colonnes sont proposées d'office : la première en X, le premier nombre en Y.
  function choices() {
    const names = result.columns.map((column) => column.name);
    const numbers = result.columns.filter((column) => column.kind === "number").map((column) => column.name);
    if (!names.includes(draft.x)) draft.x = names.find((name) => !numbers.includes(name)) ?? names[0];
    // Un chiffre seul peut montrer n'importe quelle colonne, un nom compris.
    if (draft.type === "stat") { if (!names.includes(draft.y)) draft.y = numbers[0] ?? names[0]; }
    else if (!numbers.includes(draft.y)) draft.y = numbers.find((name) => name !== draft.x) ?? numbers[0];
    if (!names.includes(draft.serie)) draft.serie = undefined;
    const select = (label, key, options) => h("label", { class: "field" }, label, h("select", { onchange: (event) => { draft[key] = event.target.value || undefined; choices(); paint(); } },
      options.map(([value, text]) => h("option", { value, selected: value === (draft[key] ?? "") }, text))));
    const all = names.map((name) => [name, name]);
    const measure = numbers.map((name) => [name, name]);
    const drawn = !["table", "stat"].includes(draft.type);
    const third = { line: t("Série"), column: t("Série"), scatter: t("Nom des points"), heatmap: t("Lignes") }[draft.type];
    controls.replaceChildren(...[select(t("Affichage"), "type", Object.entries(TYPES)),
      drawn ? select(draft.type === "bar" ? t("Libellé") : t("Axe X"), "x", draft.type === "scatter" ? measure : all) : null,
      draft.type !== "table" ? select(drawn ? t("Mesure") : t("Colonne"), "y", draft.type === "stat" ? all : measure) : null,
      third ? select(third, "serie", [["", t("aucune")], ...all]) : null,
      draft.type !== "table" ? h("label", { class: "field" }, t("Unité"), h("input", { type: "text", size: "4", maxlength: "12", value: draft.unite ?? "", onchange: (event) => { draft.unite = event.target.value; paint(); } })) : null].filter(Boolean));
  }
  function paint() { draw(output, result, draft); }

  function actions() {
    const keep = editing
      ? h("button", { type: "button", class: "primary", disabled: !result, onclick: () => {
        const current = store.get(editing.board.id);
        current.widgets[editing.position] = { ...current.widgets[editing.position], ...draft, serie: draft.serie };
        store.put(current);
        location.hash = to("labo", current.id);
      } }, t("Enregistrer le graphique"))
      : h("button", { type: "button", class: "primary", disabled: !result, onclick: add }, t("Ajouter à un dashboard"));
    act.replaceChildren(...[keep,
      h("button", { type: "button", disabled: !result, onclick: () => download("resultat.csv", toCsv(result), "text/csv") }, t("Télécharger en CSV")),
      editing ? h("a", { class: "button", href: to("labo", editing.board.id) }, t("Annuler")) : null].filter(Boolean));
  }

  async function add() {
    const boards = store.load();
    const answer = await ask(t("Ajouter à un dashboard"), [
      { name: "titre", label: t("Titre du graphique"), value: draft.titre ?? "" },
      { name: "cible", label: "Dashboard", options: [...boards.map((known) => [known.id, known.titre]), ["", t("Nouveau dashboard")]] },
    ], t("Ajouter"));
    if (!answer) return;
    const target = store.get(answer.cible) ?? store.create(t("Mon dashboard"));
    target.widgets.push({ ...draft, titre: answer.titre, largeur: draft.type === "stat" ? 3 : 6 });
    store.put(target);
    location.hash = to("labo", target.id);
  }

  page.replaceChildren(h("div", { class: "wrap" }, laboTabs("sql"),
    h("section", { class: "stack" }, h("h1", {}, editing ? t`Modifier « ${draft.titre} »` : t("Requêter en SQL")),
      h("div", { class: "chips" }, h("span", { class: "muted small", style: "align-self:center" }, t("Exemples")), EXAMPLES.map((example) => h("button", { type: "button", class: "chip", onclick: () => show(example) }, example.titre))),
      area,
      h("div", { class: "row between" }, h("div", { class: "row" }, h("button", { type: "button", class: "primary", onclick: run }, t("Exécuter")), status), act),
      h("details", { class: "card" }, h("summary", { style: "cursor:pointer;font-weight:500" }, t("Tables, colonnes et filtres : un clic les insère dans la requête")),
        h("div", { class: "schema", style: "margin-top:12px" }, h("details", { open: true }, h("summary", {}, t("Filtres de dashboard")), Object.entries(PARAMETERS).map(([name, parameter]) => h("button", { type: "button", title: parameter.label, onclick: () => insert(`$${name}`) }, `$${name}`))),
          manifest.tables.map((table) => h("details", {}, h("summary", { title: table.description }, table.name), table.columns.map((column) => h("button", { type: "button", title: column.note ?? column.type, onclick: () => insert(column.name) }, column.name)))))),
      h("div", { class: "card stack" }, controls, output))));
  actions();
  await run();
}
