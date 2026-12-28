// L'état d'une page tient dans son adresse : filtres compris, donc partageable.

import { GAMES } from "./games.js";
import { quote } from "./parameters.js";

export const game = "valorant";
export let params = {};
export let season;
export let images = { agents: {}, maps: {}, weapons: {}, teams: {} };
export let teams = new Map();

export const REGIONS = { americas: "Americas", emea: "EMEA", pacific: "Pacific", china: "China" };

// Le site montre la dernière saison du circuit principal, et elle seule.
export function setContext(context) {
  season = context.season;
  images = context.images;
  teams = new Map((context.teams ?? []).map((team) => [team.team, team]));
}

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
// Un lien garde la région choisie ; le reste des filtres est à la page.
export const to = (page, id, values = {}) => address([game, page, id], { region: params.region, ...values });
export function keepUrl() {
  const { parts } = parse(location.hash);
  history.replaceState(null, "", address(parts, params));
}

export const region = () => Object.hasOwn(REGIONS, params.region ?? "") ? params.region : null;
export const isGameChangers = () => params.region === "gc";

const FIELDS = { equipe: "team", agent: "agent", carte: "map_name" };

// Le WHERE commun aux tables de faits.
//
// `sheet` : la table est une feuille de joueur, la région est celle de son équipe.
// Ailleurs, une rencontre appartient à la région de chacune de ses deux équipes.
// `fiche` : la page parle d'une équipe ou d'un joueur, sa région est déjà dite.
export function where({ use = [], sheet = false, fiche = false, competition = params.competition, circuit } = {}) {
  const found = [`season = ${Number(season)}`];
  if (competition) found.push(`tournament_name = ${quote(competition)}`);
  else if (circuit) found.push(`circuit = ${quote(circuit)}`);
  else if (!fiche) found.push(`circuit = '${isGameChangers() ? "game_changers" : "open"}'`);
  if (region() && !fiche) {
    const local = `SELECT team FROM dim_team WHERE region = ${quote(region())}`;
    found.push(sheet ? `team IN (${local})` : `series_key IN (SELECT series_key FROM fct_series WHERE side_1_team IN (${local}) OR side_2_team IN (${local}))`);
  }
  for (const name of use) {
    if (!params[name]) continue;
    if (name === "role") {
      const agents = Object.entries(images.agents).filter(([, agent]) => agent.role === params.role).map(([agent]) => quote(agent));
      found.push(`agent IN (${agents.join(", ") || "''"})`);
    } else found.push(`${FIELDS[name]} = ${quote(params[name])}`);
  }
  return found.join(" AND ");
}

export const shortName = (name) => (name ?? "").replace(/^VCT \d+: /, "").replace(/^VALORANT /, "").replace("Esports World Cup", "EWC").replace("Game Changers Championship", "Game Changers");
export const gameOf = (id) => GAMES[id];
