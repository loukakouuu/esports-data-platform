// Explorer : les tables, leurs colonnes, leurs lignes.

import { manifest, query } from "./db.js";
import { format, h, resultTable } from "./dom.js";
import { identifier, quote } from "./parameters.js";

const SIZE = 100;

export async function explorer(page, name) {
  const table = manifest.tables.find((known) => known.name === name) ?? manifest.tables[0];
  const state = { view: "lignes", search: "", offset: 0, sorted: null };
  const body = h("div", {});
  const text = table.columns.filter((column) => column.type === "VARCHAR");

  const tabs = ["lignes", "colonnes"].map((view) => h("button", {
    type: "button", "aria-pressed": String(view === state.view),
    onclick: () => { state.view = view; tabs.forEach((tab, index) => tab.setAttribute("aria-pressed", String(["lignes", "colonnes"][index] === view))); paint(); },
  }, view === "lignes" ? "Lignes" : "Colonnes"));
  let timer;
  const search = h("input", { type: "search", placeholder: "Chercher dans le texte", "aria-label": "Chercher dans la table", oninput: (event) => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.search = event.target.value.trim(); state.offset = 0; paint(); }, 200);
  } });

  let turn = 0;
  async function paint() {
    const mine = ++turn;
    search.hidden = state.view !== "lignes";
    if (state.view === "colonnes") return columns(mine);
    const where = state.search ? `WHERE ${text.map((column) => `contains(lower(${identifier(column.name)}), lower(${quote(state.search)}))`).join(" OR ")}` : "";
    const order = state.sorted ? `ORDER BY ${identifier(state.sorted.name)} ${state.sorted.desc ? "DESC" : "ASC"} NULLS LAST` : "";
    const total = (await query(`SELECT count(*) FROM ${identifier(table.name)} ${where}`)).rows[0][0];
    const result = await query(`SELECT * FROM ${identifier(table.name)} ${where} ${order} LIMIT ${SIZE} OFFSET ${state.offset}`);
    if (mine !== turn) return;
    const move = (step) => { state.offset += step; paint(); };
    body.replaceChildren(
      resultTable(result, { sorted: state.sorted, onSort: (column) => {
        state.sorted = { name: column, desc: state.sorted?.name === column ? !state.sorted.desc : false };
        state.offset = 0;
        paint();
      } }),
      h("div", { class: "row between small", style: "margin-top:12px" },
        h("span", { class: "muted" }, total ? `Lignes ${format(state.offset + 1)} à ${format(Math.min(state.offset + SIZE, total))} sur ${format(total)}` : "Aucune ligne ne correspond."),
        h("div", { class: "row" },
          h("button", { type: "button", disabled: state.offset === 0, onclick: () => move(-SIZE) }, "Précédentes"),
          h("button", { type: "button", disabled: state.offset + SIZE >= total, onclick: () => move(SIZE) }, "Suivantes"))));
  }

  async function columns(mine) {
    const found = await query(`SELECT column_name, approx_unique, min, max, null_percentage FROM (SUMMARIZE ${identifier(table.name)})`);
    if (mine !== turn) return;
    const known = new Map(found.rows.map((row) => [row[0], row]));
    body.replaceChildren(h("div", { class: "tablewrap" }, h("table", {},
      h("thead", {}, h("tr", {}, ["Colonne", "Type", "Description", "Valeurs distinctes", "Minimum", "Maximum", "Vides"].map((title, index) => h("th", { scope: "col", class: index === 3 || index === 6 ? "num" : null }, title)))),
      h("tbody", {}, table.columns.map((column) => {
        const [, distinct, low, high, empty] = known.get(column.name) ?? [];
        return h("tr", {}, h("td", {}, h("code", {}, column.name)), h("td", { class: "muted" }, column.type), h("td", { class: "wrap" }, column.note ?? ""),
          h("td", { class: "num" }, `≈ ${format(distinct)}`), h("td", {}, format(low)), h("td", {}, format(high)), h("td", { class: "num" }, `${format(Number(empty))} %`));
      })))));
  }

  page.replaceChildren(h("div", { class: "split" },
    h("nav", { class: "side", "aria-label": "Tables" }, ["Liquipedia", "GRID"].flatMap((source) => [
      h("h2", {}, source),
      ...manifest.tables.filter((known) => known.source === source).map((known) => h("a", { href: `#/explorer/${known.name}`, "aria-current": known === table ? "page" : null }, known.name, h("small", {}, `${format(known.rows)} lignes`))),
    ])),
    h("section", { class: "stack" },
      h("div", { class: "row between" }, h("div", {}, h("h1", {}, table.name), h("p", { class: "muted" }, table.description)),
        h("a", { class: "button", href: `#/requete?sql=${encodeURIComponent(`SELECT *\nFROM ${table.name}\nLIMIT 100;`)}` }, "Interroger cette table")),
      h("div", { class: "row between" }, h("div", { class: "tabs" }, tabs), search),
      h("div", { class: "card" }, body))));
  await paint();
}
