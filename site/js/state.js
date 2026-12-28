// L'état d'une page tient dans son adresse : filtres compris, donc partageable.

import { GAMES } from "./games.js";
import { quote } from "./parameters.js";

export const game = "valorant";
export let params = {};
export let seasons = [];
export let images = { agents: {}, maps: {}, weapons: {}, teams: {} };

export function setContext(context) { seasons = context.seasons; images = context.images; }

export function parse(hash) {
  const [path, search] = hash.replace(/^#\/?/, "").split("?");
  const parts = path.split("/").map((part) => { try { return decodeURIComponent(part); } catch { return part; } });
  return { parts, query: Object.fromEntries(new URLSearchParams(search)) };
}
export function setParams(next) { params = next; }

const clean = (values) => Object.entries(values).filter(([, value]) => value !== undefined && value !== null && value !== "");
function address(parts, values) {
  const search = new URLSearchParams(clean(values)).toString();
  return `#/${parts.filter(Boolean).map(encodeURIComponent).join("/")}${search ? `?${search}` : ""}`;
}
// Un lien garde l'année et le circuit choisis ; le reste des filtres est à la page.
export const to = (page, id, values = {}) => address([game, page, id], { annee: params.annee, circuit: params.circuit, ...values });
export function keepUrl() {
  const { parts } = parse(location.hash);
  history.replaceState(null, "", address(parts, params));
}

export const latest = () => seasons[0]?.season;
export const year = () => params.annee === "toutes" ? null : Number(params.annee) || latest();
export function circuit() {
  if (params.circuit === "tous") return null;
  if (params.circuit) return params.circuit === "gc" ? "game_changers" : "open";
  // Une année sans match du circuit principal montre ce qu'elle a.
  const known = seasons.find((entry) => entry.season === year());
  return known && !known.open ? null : "open";
}
export const seasonName = () => year() ? `Saison ${year()}` : "Toutes les saisons";

const FIELDS = { equipe: "team", agent: "agent", carte: "map_name" };

// Le WHERE commun aux tables de faits. Une compétition choisie suffit à se situer.
export function where({ alias = "", use = [], ignore = [] } = {}) {
  const at = alias ? `${alias}.` : "";
  const found = ["TRUE"];
  if (params.competition && !ignore.includes("competition")) found.push(`${at}tournament_name = ${quote(params.competition)}`);
  else {
    if (year()) found.push(`${at}season = ${year()}`);
    if (circuit()) found.push(`${at}circuit = '${circuit()}'`);
  }
  for (const name of use) {
    if (!params[name]) continue;
    if (name === "role") {
      const agents = Object.entries(images.agents).filter(([, agent]) => agent.role === params.role).map(([agent]) => quote(agent));
      found.push(`${at}agent IN (${agents.join(", ") || "''"})`);
    } else found.push(`${at}${FIELDS[name]} = ${quote(params[name])}`);
  }
  return found.join(" AND ");
}

export const shortName = (name) => (name ?? "").replace(/^VCT \d+: /, "").replace(/^VALORANT /, "").replace("Esports World Cup", "EWC").replace("Game Changers Championship", "Game Changers");
export const gameOf = (id) => GAMES[id];
