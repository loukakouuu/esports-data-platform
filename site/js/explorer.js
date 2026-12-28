// Explorer : les tables, leurs colonnes, leurs lignes.

import { manifest, query } from "./db.js";
import { format, h, resultTable } from "./dom.js";
import { t } from "./i18n.js";
import { laboTabs } from "./labo.js";
import { identifier, quote } from "./parameters.js";
import { to } from "./state.js";

const SIZE = 100;

export async function explorer(page, name) {
  const table = manifest.tables.find((known) => known.name === name) ?? manifest.tables[0];
  const state = { view: "lignes", search: "", offset: 0, sorted: null };
  const body = h("div", {});
  const text = table.columns.filter((column) => column.type === "VARCHAR");

  const tabs = ["lignes", "colonnes"].map((view) => h("button", {
    type: "button", class: "chip", "aria-pressed": String(view === state.view),
    onclick: () => { state.view = view; tabs.forEach((tab, index) => tab.setAttribute("aria-pressed", String(["lignes", "colonnes"][index] === view))); paint(); },
  }, view === "lignes" ? t("Lignes") : t("Colonnes")));
  let timer;
  const search = h("input", { type: "search", placeholder: t("Chercher dans le texte"), "aria-label": t("Chercher dans la table"), oninput: (event) => {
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
        h("span", { class: "muted" }, total ? t`Lignes ${format(state.offset + 1)} à ${format(Math.min(state.offset + SIZE, total))} sur ${format(total)}` : t("Aucune ligne ne correspond.")),
        h("div", { class: "row" },
          h("button", { type: "button", disabled: state.offset === 0, onclick: () => move(-SIZE) }, t("Précédentes")),
          h("button", { type: "button", disabled: state.offset + SIZE >= total, onclick: () => move(SIZE) }, t("Suivantes")))));
  }

  async function columns(mine) {
    const found = await query(`SELECT column_name, approx_unique, min, max, null_percentage FROM (SUMMARIZE ${identifier(table.name)})`);
    if (mine !== turn) return;
    const known = new Map(found.rows.map((row) => [row[0], row]));
    body.replaceChildren(h("div", { class: "tablewrap" }, h("table", {},
      h("thead", {}, h("tr", {}, [t("Colonne"), "Type", "Description", t("Valeurs distinctes"), "Minimum", "Maximum", t("Vides")].map((title, index) => h("th", { scope: "col", class: index === 3 || index === 6 ? "num" : null }, title)))),
      h("tbody", {}, table.columns.map((column) => {
        const [, distinct, low, high, empty] = known.get(column.name) ?? [];
        return h("tr", {}, h("td", {}, h("code", {}, column.name)), h("td", { class: "muted" }, column.type), h("td", { class: "wrap-text" }, column.note ?? ""),
          h("td", { class: "num" }, `≈ ${format(distinct)}`), h("td", {}, format(low)), h("td", {}, format(high)), h("td", { class: "num" }, t`${format(Number(empty))} %`));
      })))));
  }

  page.replaceChildren(h("div", { class: "wrap" }, laboTabs("tables"),
    h("nav", { class: "stack", "aria-label": "Tables", style: "gap:8px" }, [["Liquipedia", "Liquipedia"], ["GRID", "GRID"], ["Projet", t("Projet")]].map(([source, label]) => h("div", { class: "chips" }, h("span", { class: "muted small", style: "width:80px;align-self:center" }, label),
      manifest.tables.filter((known) => known.source === source).map((known) => h("a", { class: "chip", href: to("labo", "tables", { table: known.name }), "aria-current": known === table ? "page" : null }, known.name))))),
    h("section", { class: "stack" },
      h("div", { class: "row between" }, h("div", {}, h("h1", { style: "overflow-wrap:anywhere" }, table.name), h("p", { class: "muted" }, t`${table.description} ${format(table.rows)} lignes.`)),
        h("a", { class: "button", href: to("labo", "sql", { sql: `SELECT *\nFROM ${table.name}\nLIMIT 100;` }) }, t("Interroger cette table"))),
      h("div", { class: "row between" }, h("div", { class: "chips" }, tabs), search), body)));
  await paint();
}
