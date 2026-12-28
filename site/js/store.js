// Les dashboards du visiteur : dans son navigateur, ou dans un lien.

import { TYPES } from "./charts.js";
import { t } from "./i18n.js";

const KEY = "esports-data.dashboards";

export function load() {
  try { return clean(JSON.parse(localStorage.getItem(KEY) ?? "[]")); } catch { return []; }
}
export function save(boards) {
  try { localStorage.setItem(KEY, JSON.stringify(boards)); return true; } catch { return false; }
}
export const get = (id) => load().find((board) => board.id === id);
export function put(board) {
  const boards = load();
  const index = boards.findIndex((known) => known.id === board.id);
  if (index < 0) boards.push(board); else boards[index] = board;
  if (!save(boards)) throw new Error(t("Le navigateur refuse d'enregistrer : stockage plein ou désactivé."));
  return board;
}
export const remove = (id) => save(load().filter((board) => board.id !== id));
export const create = (titre, widgets = [], valeurs = {}) => put({ id: `m-${crypto.randomUUID().slice(0, 8)}`, titre, widgets, valeurs });

// Un lien est écrit par quelqu'un d'autre : on n'en garde que ce qu'on connaît.
function clean(boards) {
  const text = (value, size) => typeof value === "string" ? value.slice(0, size) : undefined;
  return (Array.isArray(boards) ? boards : []).filter((board) => board && typeof board === "object").map((board) => ({
    id: text(board.id, 40), titre: text(board.titre, 120) || t("Sans titre"),
    valeurs: Object.fromEntries(Object.entries(board.valeurs ?? {}).filter(([, value]) => ["string", "number"].includes(typeof value))),
    widgets: (Array.isArray(board.widgets) ? board.widgets : []).slice(0, 40).filter((widget) => typeof widget?.sql === "string").map((widget) => ({
      titre: text(widget.titre, 120) || t("Sans titre"), sql: widget.sql.slice(0, 20000),
      type: Object.hasOwn(TYPES, widget.type) ? widget.type : "table", note: text(widget.note, 300),
      x: text(widget.x, 120), y: text(widget.y, 120), serie: text(widget.serie, 120), unite: text(widget.unite, 12),
      largeur: [3, 4, 6, 12].includes(widget.largeur) ? widget.largeur : 6,
    })),
  }));
}

async function through(bytes, transform) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(transform)).arrayBuffer());
}
export async function encode(board) {
  const bytes = await through(new TextEncoder().encode(JSON.stringify({ ...board, id: undefined })), new CompressionStream("deflate-raw"));
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join("")).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
export async function decode(text) {
  const bytes = Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (letter) => letter.charCodeAt(0));
  return clean([JSON.parse(new TextDecoder().decode(await through(bytes, new DecompressionStream("deflate-raw"))))])[0];
}
