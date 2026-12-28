// Les graphiques, en SVG et sans dépendance. Une seule échelle par graphique,
// couleurs attribuées dans un ordre fixe, et toujours un tableau équivalent.

import { format, h, resultTable, s } from "./dom.js";
import { t } from "./i18n.js";

export const TYPES = {
  table: t("Tableau"), stat: t("Chiffre"), bar: t("Barres classées"), column: t("Colonnes"),
  line: t("Courbe"), scatter: t("Nuage de points"), heatmap: t("Carte de chaleur"),
};
const MAX_SERIES = 8;
const words = (name) => t(name.replaceAll("_", " "));
const color = (index) => `var(--s${index + 1})`;

let tip;
function showTip(event, title, lines) {
  tip ??= document.body.appendChild(h("div", { id: "tip", role: "status" }));
  tip.replaceChildren(...lines.map(([value, label, ink]) => h("div", {},
    ink ? h("i", { style: `background:${ink}` }) : null, h("b", {}, value), h("span", { class: "muted" }, label))),
    h("div", { class: "muted" }, title));
  tip.hidden = false;
  const box = event.target.getBoundingClientRect();
  const x = event.clientX || box.left + box.width / 2;
  const y = event.clientY || box.top;
  tip.style.left = `${Math.max(8, Math.min(x + 14, innerWidth - tip.offsetWidth - 8))}px`;
  tip.style.top = `${Math.max(8, Math.min(y + 14, innerHeight - tip.offsetHeight - 8))}px`;
}
export function hideTip() { if (tip) tip.hidden = true; }

function interactive(node, title, lines) {
  const show = (event) => showTip(event, title, lines);
  node.setAttribute("tabindex", "0");
  node.setAttribute("role", "img");
  node.setAttribute("aria-label", `${title} : ${lines.map(([value, label]) => `${label} ${value}`).join(", ")}`);
  node.addEventListener("pointermove", show);
  node.addEventListener("focus", show);
  node.addEventListener("pointerleave", hideTip);
  node.addEventListener("blur", hideTip);
  return node;
}

function ticks(low, high, count = 5) {
  if (low === high) { high = low + 1; }
  const raw = (high - low) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= raw);
  const found = [];
  for (let value = Math.floor(low / step) * step; value < high + step * 0.999; value += step) found.push(Number(value.toPrecision(12)));
  return found;
}

let ruler;
function textWidth(text) {
  ruler ??= document.createElement("canvas").getContext("2d");
  ruler.font = '12px system-ui, "Segoe UI", sans-serif';
  return ruler.measureText(text).width;
}
function shorten(text, width) {
  if (textWidth(text) <= width) return text;
  let cut = text;
  while (cut.length > 1 && textWidth(`${cut}…`) > width) cut = cut.slice(0, -1);
  return `${cut}…`;
}

function pick(result, spec) {
  const find = (name) => result.columns.findIndex((column) => column.name === name);
  const x = find(spec.x);
  const y = find(spec.y);
  const group = spec.serie ? find(spec.serie) : -1;
  if (x < 0 || y < 0) throw new Error(t("Choisir les colonnes X et Y parmi celles du résultat."));
  if (result.columns[y].kind !== "number") throw new Error(t`La colonne « ${spec.y} » n'est pas un nombre.`);
  if (spec.serie && group < 0) throw new Error(t`La colonne « ${spec.serie} » n'existe pas dans le résultat.`);
  return { x, y, group, kindX: result.columns[x].kind };
}

function seriesOf(result, group, spec) {
  if (group < 0) return { names: [spec.y], of: () => 0, dropped: 0 };
  const all = [...new Set(result.rows.map((row) => format(row[group])))];
  const names = all.slice(0, MAX_SERIES);
  return { names, of: (row) => names.indexOf(format(row[group])), dropped: all.length - names.length };
}

function legend(series, line) {
  const items = series.names.length < 2 ? null : h("div", { class: "legend" }, series.names.map((name, index) =>
    h("span", {}, h("i", { class: line ? "line" : null, style: `background:${color(index)}` }), name)));
  const note = series.dropped ? h("p", { class: "small muted" }, t`${series.dropped} série(s) de plus dans le tableau.`) : null;
  return [items, note];
}

function yAxis(marks, scale, left, right, unit) {
  return marks.flatMap((value) => [
    s("line", { x1: left, x2: right, y1: scale(value), y2: scale(value), stroke: value === 0 ? "var(--axis)" : "var(--grid)" }),
    s("text", { x: left - 8, y: scale(value) + 4, "text-anchor": "end" }, format(value) + unit),
  ]);
}

function bar(result, spec, width, unit) {
  const { x, y, kindX } = pick(result, spec);
  const rows = result.rows.slice(0, 40).filter((row) => row[y] !== null);
  const label = (row) => format(row[x], kindX);
  const left = Math.min(width * 0.38, Math.max(0, ...rows.map((row) => textWidth(label(row)))) + 12);
  const right = Math.max(0, ...rows.map((row) => textWidth(format(row[y]) + unit))) + 12;
  const low = Math.min(0, ...rows.map((row) => row[y]));
  const high = Math.max(0, ...rows.map((row) => row[y])) || 1;
  const room = low < 0 ? right : 0;
  const scale = (value) => left + room + ((value - low) / (high - low)) * (width - left - right - room);
  const step = 28;
  const zero = scale(0);
  return s("svg", { class: "chart", viewBox: `0 0 ${width} ${rows.length * step}`, height: rows.length * step },
    rows.map((row, index) => {
      const end = scale(row[y]);
      const size = Math.max(Math.abs(end - zero), 1);
      const radius = Math.min(4, size);
      const direction = end >= zero ? 1 : -1;
      const top = index * step + 5;
      const path = `M${zero},${top}h${direction * (size - radius)}q${direction * radius},0 ${direction * radius},${radius}v${18 - 2 * radius}q0,${radius} ${-direction * radius},${radius}h${-direction * (size - radius)}z`;
      return interactive(s("g", { class: "mark" },
        s("rect", { x: 0, y: index * step, width, height: step, fill: "transparent" }),
        s("text", { x: left - 8, y: top + 13, "text-anchor": "end" }, shorten(label(row), left - 10)),
        s("path", { class: "ink", d: path, fill: color(0) }),
        s("text", { class: "value", x: end + direction * 6, y: top + 13, "text-anchor": direction > 0 ? "start" : "end" }, format(row[y]) + unit)),
      label(row), [[format(row[y]) + unit, words(spec.y)]]);
    }),
    s("line", { x1: zero, x2: zero, y1: 0, y2: rows.length * step, stroke: "var(--axis)" }));
}

function frame(width, values, unit, zero) {
  const low = zero ? Math.min(0, ...values) : Math.min(...values);
  const high = zero ? Math.max(0, ...values) : Math.max(...values);
  const marks = ticks(low, high);
  const box = { top: 12, bottom: 236, left: Math.max(...marks.map((mark) => textWidth(format(mark) + unit))) + 14, right: width - 16 };
  const scale = (value) => box.bottom - ((value - marks[0]) / (marks.at(-1) - marks[0])) * (box.bottom - box.top);
  return { box, marks, scale };
}

// Des noms qui ne tiennent pas côte à côte s'inclinent ; aucun ne disparaît.
function xLabels(names, place, bottom, slot) {
  const longest = Math.max(...names.map(textWidth));
  if (longest + 6 <= slot) {
    return { extra: 0, nodes: names.map((name, index) => s("text", { x: place(index), y: bottom + 20, "text-anchor": "middle" }, name)) };
  }
  const every = Math.max(1, Math.ceil(16 / slot));
  return {
    extra: Math.min(longest, 110) * 0.65,
    nodes: names.map((name, index) => index % every ? null
      : s("text", { transform: `translate(${place(index) + 4},${bottom + 16}) rotate(-40)`, "text-anchor": "end" }, shorten(name, 110))),
  };
}

function column(result, spec, width, unit) {
  const { x, y, group, kindX } = pick(result, spec);
  const series = seriesOf(result, group, spec);
  const rows = result.rows.filter((row) => row[y] !== null && series.of(row) >= 0);
  const names = [...new Set(rows.map((row) => format(row[x], kindX)))].slice(0, 60);
  const { box, marks, scale } = frame(width, rows.map((row) => row[y]), unit, true);
  const slot = (box.right - box.left) / names.length;
  const thick = Math.max(2, Math.min(24, (slot * 0.8) / series.names.length - 2));
  const total = series.names.length * (thick + 2) - 2;
  const place = (index) => box.left + slot * (index + 0.5);
  const labels = xLabels(names, place, box.bottom, slot);
  const tall = 264 + labels.extra;
  const svg = s("svg", { class: "chart", viewBox: `0 0 ${width} ${tall}`, height: tall }, yAxis(marks, scale, box.left, box.right, unit),
    rows.map((row) => {
      const index = names.indexOf(format(row[x], kindX));
      if (index < 0) return null;
      const rank = series.of(row);
      const start = place(index) - total / 2 + rank * (thick + 2);
      const end = scale(row[y]);
      const base = scale(0);
      const radius = Math.min(4, thick / 2, Math.abs(base - end));
      const up = end <= base ? 1 : -1;
      const path = `M${start},${base}V${end + up * radius}q0,${-up * radius} ${radius},${-up * radius}h${thick - 2 * radius}q${radius},0 ${radius},${up * radius}V${base}z`;
      return interactive(s("g", { class: "mark" },
        s("rect", { x: start - 1, y: box.top, width: thick + 2, height: box.bottom - box.top, fill: "transparent" }),
        s("path", { class: "ink", d: path, fill: color(rank) })), names[index], [[format(row[y]) + unit, series.names[rank], color(rank)]]);
    }), labels.nodes);
  return [...legend(series), svg];
}

function line(result, spec, width, unit) {
  const { x, y, group, kindX } = pick(result, spec);
  const series = seriesOf(result, group, spec);
  const rows = result.rows.filter((row) => row[y] !== null && row[x] !== null && series.of(row) >= 0);
  // Une date ou un nombre se place à sa vraie distance ; un nom, dans l'ordre reçu.
  const measured = kindX !== "text" && kindX !== "boolean";
  const key = (row) => measured ? Number(row[x]) : format(row[x]);
  const keys = [...new Set(rows.map(key))];
  if (measured) keys.sort((a, b) => a - b);
  const { box, marks, scale } = frame(width, rows.map((row) => row[y]), unit, false);
  const inner = [box.left + 8, box.right - 8];
  const share = (value, index) => keys.length < 2 ? 0.5 : measured ? (value - keys[0]) / (keys.at(-1) - keys[0]) : index / (keys.length - 1);
  const spots = keys.map((value, index) => inner[0] + share(value, index) * (inner[1] - inner[0]));
  const names = keys.map((value) => measured ? format(value, kindX) : value);
  const grid = series.names.map(() => new Map());
  rows.forEach((row) => grid[series.of(row)].set(key(row), row[y]));
  const cursor = s("line", { y1: box.top, y2: box.bottom, stroke: "var(--axis)", visibility: "hidden" });
  const lines = grid.map((points, rank) => {
    const known = keys.map((value, index) => [spots[index], points.get(value)]).filter(([, value]) => value !== undefined);
    return s("g", {},
      s("path", { d: known.map(([spot, value], index) => `${index ? "L" : "M"}${spot},${scale(value)}`).join(""), fill: "none", stroke: color(rank), "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }),
      known.length <= 24 ? known.map(([spot, value]) => s("circle", { cx: spot, cy: scale(value), r: 4, fill: color(rank), stroke: "var(--surface)", "stroke-width": 2 })) : null);
  });
  const zones = keys.map((value, index) => {
    const from = index ? (spots[index - 1] + spots[index]) / 2 : box.left;
    const to = index < keys.length - 1 ? (spots[index] + spots[index + 1]) / 2 : box.right;
    const found = grid.map((points, rank) => [points.get(value), series.names[rank], color(rank)]).filter(([number]) => number !== undefined);
    const zone = interactive(s("rect", { class: "mark", x: from, y: box.top, width: Math.max(to - from, 1), height: box.bottom - box.top, fill: "transparent" }),
      names[index], found.map(([number, name, ink]) => [format(number) + unit, name, ink]));
    const move = () => { cursor.setAttribute("x1", spots[index]); cursor.setAttribute("x2", spots[index]); cursor.setAttribute("visibility", "visible"); };
    zone.addEventListener("pointerenter", move);
    zone.addEventListener("focus", move);
    zone.addEventListener("pointerleave", () => cursor.setAttribute("visibility", "hidden"));
    return zone;
  });
  let last = -Infinity;
  const labels = names.map((name, index) => {
    const size = Math.min(textWidth(name), 110);
    const spot = Math.min(Math.max(spots[index], box.left + size / 2), width - size / 2);
    if (spot - size / 2 < last + 10) return null;
    last = spot + size / 2;
    return s("text", { x: spot, y: box.bottom + 20, "text-anchor": "middle" }, shorten(name, 110));
  });
  const svg = s("svg", { class: "chart", viewBox: `0 0 ${width} 264`, height: 264 },
    yAxis(marks, scale, box.left, box.right, unit), cursor, lines, zones, labels);
  return [...legend(series, true), svg];
}

function scatter(result, spec, width, unit) {
  const { x, y } = pick(result, spec);
  if (result.columns[x].kind !== "number") throw new Error(t`La colonne « ${spec.x} » n'est pas un nombre.`);
  const name = spec.serie ? result.columns.findIndex((column) => column.name === spec.serie) : -1;
  const rows = result.rows.filter((row) => row[x] !== null && row[y] !== null).slice(0, 1500);
  const { box, marks, scale } = frame(width, rows.map((row) => row[y]), unit, false);
  const across = ticks(Math.min(...rows.map((row) => row[x])), Math.max(...rows.map((row) => row[x])));
  const spot = (value) => box.left + ((value - across[0]) / (across.at(-1) - across[0])) * (box.right - box.left);
  const svg = s("svg", { class: "chart", viewBox: `0 0 ${width} 284`, height: 284 },
    yAxis(marks, scale, box.left, box.right, unit),
    across.map((value) => s("text", { x: spot(value), y: box.bottom + 20, "text-anchor": "middle" }, format(value))),
    s("text", { x: (box.left + box.right) / 2, y: box.bottom + 42, "text-anchor": "middle" }, words(spec.x)),
    rows.map((row) => interactive(s("g", { class: "mark" },
      s("circle", { cx: spot(row[x]), cy: scale(row[y]), r: 12, fill: "transparent" }),
      s("circle", { class: "ink", cx: spot(row[x]), cy: scale(row[y]), r: 4.5, fill: color(0), stroke: "var(--surface)", "stroke-width": 1.5 })),
    name >= 0 ? format(row[name]) : "Point", [[format(row[y]) + unit, words(spec.y)], [format(row[x]), words(spec.x)]])));
  return [h("p", { class: "small muted" }, words(spec.y)), svg];
}

function heatmap(result, spec, width, unit) {
  const { x, y, group } = pick(result, spec);
  if (group < 0) throw new Error(t("Une carte de chaleur a besoin d'une troisième colonne : la série, en lignes."));
  const across = [...new Set(result.rows.map((row) => format(row[x])))].slice(0, 20);
  const down = [...new Set(result.rows.map((row) => format(row[group])))].slice(0, 30);
  const values = result.rows.map((row) => row[y]).filter((value) => value !== null);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const level = (value) => Math.min(6, Math.floor(((value - low) / (high - low || 1)) * 7));
  const left = Math.min(width * 0.3, Math.max(...down.map(textWidth)) + 12);
  const cell = (width - left) / across.length;
  const tall = 28;
  const labels = xLabels(across, (index) => left + (index + 0.5) * cell, down.length * tall, cell);
  const height = down.length * tall + 26 + labels.extra;
  const svg = s("svg", { class: "chart", viewBox: `0 0 ${width} ${height}`, height },
    down.map((name, index) => s("text", { x: left - 8, y: index * tall + 18, "text-anchor": "end" }, shorten(name, left - 10))),
    result.rows.map((row) => {
      const at = across.indexOf(format(row[x]));
      const from = down.indexOf(format(row[group]));
      if (at < 0 || from < 0 || row[y] === null) return null;
      return interactive(s("g", { class: "mark" }, s("rect", { class: "ink", x: left + at * cell + 1, y: from * tall + 1, width: Math.max(cell - 2, 1), height: tall - 2, rx: 3, fill: `var(--q${level(row[y])})` })),
        `${down[from]}, ${across[at]}`, [[format(row[y]) + unit, words(spec.y)]]);
    }),
    labels.nodes);
  const key = h("div", { class: "legend" }, h("span", {}, format(low) + unit, " ",
    Array.from({ length: 7 }, (_, index) => h("i", { style: `background:var(--q${index});margin:0 1px` })), " ", format(high) + unit));
  return [key, svg];
}

const DRAW = { bar, column, line, scatter, heatmap };

// Dessine un résultat dans `target`, et le redessine quand sa largeur change.
export function draw(target, result, spec) {
  target.observer?.disconnect();
  const unit = spec.unite ?? "";
  if (!result.rows.length) return target.replaceChildren(h("p", { class: "muted" }, t("Aucune ligne pour ces filtres.")));
  if (spec.type === "stat") {
    const at = Math.max(0, result.columns.findIndex((column) => column.name === spec.y));
    return target.replaceChildren(h("p", { class: "figure" }, format(result.rows[0][at], result.columns[at].kind) + unit));
  }
  if (!Object.hasOwn(DRAW, spec.type)) return target.replaceChildren(resultTable(result));
  let drawn = 0;
  const paint = () => {
    const width = Math.floor(target.clientWidth);
    if (!width || width === drawn) return;
    drawn = width;
    hideTip();
    try {
      target.replaceChildren(...[DRAW[spec.type](result, spec, width, unit)].flat().filter(Boolean));
    } catch (error) {
      target.replaceChildren(h("p", { class: "error" }, error.message));
    }
  };
  paint();
  target.observer = new ResizeObserver(paint);
  target.observer.observe(target);
}
