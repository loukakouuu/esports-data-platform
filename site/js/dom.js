// Petites briques d'interface. Aucun texte ne passe par innerHTML : les noms de
// joueurs, les titres partagés et les erreurs SQL sont des données, pas du HTML.

import { locale, t } from "./i18n.js";

export function h(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith("on")) node.addEventListener(name.slice(2), value);
    else if (name === "value") node.value = value;
    else node.setAttribute(name, value === true ? "" : value);
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined));
  return node;
}

const SVG = "http://www.w3.org/2000/svg";
export function s(tag, attributes = {}, ...children) {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== undefined && value !== null) node.setAttribute(name, value);
  }
  node.append(...children.flat().filter(Boolean));
  return node;
}

const INTEGER = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
const DECIMAL = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });

export function format(value, kind = "text") {
  if (value === null || value === undefined) return t("vide");
  if (kind === "date") return new Date(value).toISOString().slice(0, 10);
  if (kind === "datetime") return new Date(value).toISOString().slice(0, 16).replace("T", " ");
  if (typeof value === "number") {
    return Number.isInteger(value) ? INTEGER.format(value) : DECIMAL.format(value);
  }
  if (typeof value === "boolean") return value ? t("oui") : t("non");
  return String(value);
}

// « 1 carte », « 12 cartes ».
export const count = (value, one, many) => `${format(value)} ${t(value > 1 ? many : one)}`;

export function resultTable(result, { limit = 500, onSort, sorted } = {}) {
  const numeric = result.columns.map((column) => column.kind === "number");
  const plain = (column) => /^(season|page_id)$/.test(column.name);
  const head = result.columns.map((column, index) =>
    h("th", {
      class: numeric[index] ? "num" : null,
      scope: "col",
      "aria-sort": sorted?.name === column.name ? (sorted.desc ? "descending" : "ascending") : null,
    }, onSort
      ? h("button", { type: "button", onclick: () => onSort(column.name) }, column.name, sorted?.name === column.name ? (sorted.desc ? " ↓" : " ↑") : "")
      : column.name));
  const body = result.rows.slice(0, limit).map((row) => h("tr", {}, row.map((value, index) => {
    const column = result.columns[index];
    const text = plain(column) && value !== null ? String(value) : format(value, column.kind);
    return h("td", { class: value === null ? "null" : numeric[index] ? "num" : null, title: text.length > 40 ? text : null }, text);
  })));
  return h("div", { class: "tablewrap", tabindex: "0", role: "region", "aria-label": t("Résultat") },
    h("table", {}, h("thead", {}, h("tr", {}, head)), h("tbody", {}, body)));
}

export function toCsv(result) {
  const cell = (value, kind) => {
    if (value === null || value === undefined) return "";
    let text = kind === "date" || kind === "datetime" ? format(value, kind) : String(value);
    // Un tableur exécute une cellule qui commence par l'un de ces signes.
    if (kind === "text" && /^[=+\-@]/.test(text)) text = `'${text}`;
    return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const lines = [result.columns.map((column) => cell(column.name, "name")).join(",")];
  for (const row of result.rows) lines.push(row.map((value, index) => cell(value, result.columns[index].kind)).join(","));
  return lines.join("\r\n");
}

export function download(name, text, type) {
  const url = URL.createObjectURL(new Blob(["\ufeff", text], { type }));
  h("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Une boîte de dialogue courte : des champs, et une réponse, ou null si l'on renonce.
export function ask(title, fields, action) {
  return new Promise((resolve) => {
    const inputs = fields.map((field) => field.options
      ? h("select", { name: field.name }, field.options.map(([value, label]) => h("option", { value }, label)))
      : field.text ? h("p", { class: "muted" }, field.text)
      : h("input", { type: "text", name: field.name, value: field.value ?? "", required: true, maxlength: "120" }));
    const dialog = h("dialog", { "aria-label": title }, h("form", { method: "dialog", onsubmit: (event) => {
      event.preventDefault();
      dialog.answer = Object.fromEntries(new FormData(event.target));
      dialog.close();
    } }, h("h2", {}, title),
      fields.map((field, index) => field.text ? inputs[index] : h("label", { class: "field" }, field.label, inputs[index])),
      h("div", { class: "row" }, h("button", { class: "primary", type: "submit" }, action),
        h("button", { type: "button", onclick: () => dialog.close() }, t("Annuler")))));
    dialog.addEventListener("close", () => { dialog.remove(); resolve(dialog.answer ?? null); });
    document.body.append(dialog);
    dialog.showModal();
  });
}
