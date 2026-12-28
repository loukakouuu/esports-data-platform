// La base : DuckDB compilé pour le navigateur, et les tables chargées en mémoire.
//
// Rien ne part vers un serveur. Une fois les tables lues, l'accès extérieur est
// coupé : une requête reçue par un lien partagé ne peut ni lire ni envoyer quoi
// que ce soit sur le réseau.

import { t } from "./i18n.js";
import * as duckdb from "https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@1.32.0/+esm";

let connection;
export let manifest;
export let images;
export let season;
export let teams;

export async function readImages() {
  const response = await fetch("img/valorant/index.json", { cache: "no-cache" });
  if (!response.ok) throw new Error(t("Le catalogue d'images est introuvable."));
  return response.json();
}

export async function readManifest() {
  // En local, l'export complet passe devant s'il existe ; en ligne, il n'existe pas.
  const local = ["localhost", "127.0.0.1"].includes(location.hostname);
  for (const folder of local ? ["data-local", "data"] : ["data"]) {
    const response = await fetch(`${folder}/manifest.json`, { cache: "no-cache" });
    if (response.ok) return [folder, await response.json()];
  }
  throw new Error(t("Les tables sont introuvables. Lancer analysis/export_site.py."));
}

export async function open() {
  const bundle = await duckdb.selectBundle(duckdb.getJsDelivrBundles());
  const script = URL.createObjectURL(new Blob([`importScripts("${bundle.mainWorker}");`], { type: "text/javascript" }));
  const database = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), new Worker(script));
  await database.instantiate(bundle.mainModule, bundle.pthreadWorker);
  URL.revokeObjectURL(script);
  await database.open({ query: { castBigIntToDouble: true, castDecimalToDouble: true } });
  connection = await database.connect();

  const [[folder, found], catalogue] = await Promise.all([readManifest(), readImages()]);
  manifest = found;
  images = catalogue;
  const files = await Promise.all(manifest.tables.map(async (table) => {
    const response = await fetch(`${folder}/${table.file}?v=${manifest.exported_at}-${table.bytes}`);
    if (!response.ok) throw new Error(t`Table illisible : ${table.name}`);
    return new Uint8Array(await response.arrayBuffer());
  }));
  for (const [index, table] of manifest.tables.entries()) {
    await database.registerFileBuffer(table.file, files[index]);
    await connection.query(`CREATE TABLE "${table.name}" AS SELECT * FROM read_parquet('${table.file}')`);
    await database.dropFile(table.file);
  }
  [{ season }] = await records("SELECT max(season) AS season FROM fct_series WHERE circuit = 'open'");
  teams = await records("SELECT * FROM dim_team");
  await connection.query("SET enable_external_access = false");
  await connection.query("SET lock_configuration = true");
}

function kindOf(type) {
  const name = String(type);
  if (/^Date/.test(name)) return "date";
  if (/^Timestamp/.test(name)) return "datetime";
  if (/^(Int|Uint|Float|Decimal)/.test(name)) return "number";
  if (/^Bool/.test(name)) return "boolean";
  return "text";
}

function plain(value, kind) {
  if (value === null || value === undefined) return null;
  if (kind === "number") return Number(value);
  if (kind === "text" && typeof value === "object") return JSON.stringify(value, (_, inner) => typeof inner === "bigint" ? Number(inner) : inner);
  return value;
}

export async function records(sql) {
  const result = await query(sql);
  return result.rows.map((row) => Object.fromEntries(row.map((value, index) => [result.columns[index].name, value])));
}

export async function query(sql) {
  const started = performance.now();
  const arrow = await connection.query(sql);
  const columns = arrow.schema.fields.map((field) => ({ name: field.name, kind: kindOf(field.type) }));
  const vectors = columns.map((_, index) => arrow.getChildAt(index));
  const rows = Array.from({ length: arrow.numRows }, (_, row) =>
    vectors.map((vector, index) => plain(vector.get(row), columns[index].kind)));
  return { columns, rows, elapsed: performance.now() - started };
}
