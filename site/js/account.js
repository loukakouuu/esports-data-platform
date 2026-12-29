// Les parties classées d'un compte, lues par l'API non officielle de HenrikDev.
//
// Le navigateur appelle l'API lui-même, avec la clé de celui qui s'en sert : ce site n'a
// ni serveur ni clé à lui. L'API n'est ni faite ni approuvée par Riot Games.

const ROOT = "https://api.henrikdev.xyz/valorant";
const PAGE = 10;
// Un kill rend la pareille s'il tombe dans les trois secondes.
const TRADE = 3000;

// « pseudo#tag », le pseudo pouvant contenir des espaces.
export function riotId(text) {
  const found = /^\s*([^#]{1,32}?)\s*#\s*([^#\s]{1,8})\s*$/.exec(text ?? "");
  return found && { name: found[1], tag: found[2] };
}

// L'API ne reçoit que des demandes de parties classées ; chaque réponse est revérifiée, pour
// qu'une partie rapide ou un deathmatch ne fausse jamais les chiffres.
const RANKED = "competitive";
export const isRanked = (match) => [match.metadata.queue?.id, match.metadata.queue?.name].some((name) => name?.toLowerCase() === RANKED);

// Une partie, réduite à ce que la comparaison demande. null : partie non classée, inachevée ou sans ce joueur.
export function summarize(match, puuid) {
  const me = match.players.find((player) => player.puuid === puuid);
  const rounds = match.rounds.filter((round) => round.result !== "Surrendered");
  if (!isRanked(match) || !me || !rounds.length || match.metadata.is_completed === false) return null;
  const line = { agent: me.agent.name, map: match.metadata.map.name, rounds: rounds.length, kast: 0, first: 0, fallen: 0,
    score: me.stats.score, damage: me.stats.damage.dealt, kills: me.stats.kills, deaths: me.stats.deaths,
    at: Date.parse(match.metadata.started_at) || null, act: match.metadata.season?.short ?? null,
    head: me.stats.headshots, shots: me.stats.headshots + me.stats.bodyshots + me.stats.legshots };
  for (const { id } of rounds) {
    const kills = match.kills.filter((kill) => kill.round === id).sort((a, b) => a.time_in_round_in_ms - b.time_in_round_in_ms);
    // Un tir ami ou une mort par le Spike n'est pas un duel.
    const duels = kills.filter((kill) => kill.killer.team !== kill.victim.team);
    const death = kills.find((kill) => kill.victim.puuid === puuid);
    if (duels[0]?.killer.puuid === puuid) line.first += 1;
    if (duels[0]?.victim.puuid === puuid) line.fallen += 1;
    const useful = duels.some((kill) => kill.killer.puuid === puuid || kill.assistants.some((helper) => helper.puuid === puuid));
    const traded = death && duels.some((kill) => kill.victim.puuid === death.killer.puuid && kill.killer.team === me.team_id
      && kill.time_in_round_in_ms >= death.time_in_round_in_ms && kill.time_in_round_in_ms - death.time_in_round_in_ms <= TRADE);
    if (useful || !death || traded) line.kast += 1;
  }
  return line;
}

const yearOf = (line) => new Date(line.at).getFullYear();
// `period` : l'identifiant rendu par periods(), ou rien pour tout garder.
const within = (line, period) => !period || (line.at !== null && (period === `annee-${yearOf(line)}` || period === `acte-${line.act}`));

// Les champs du formulaire, sur les parties de cet agent, de cette carte et de cette période.
export function gather(lines, { agent, map, period } = {}) {
  const kept = lines.filter((line) => (!agent || line.agent === agent) && (!map || line.map === map) && within(line, period));
  if (!kept.length) return null;
  const sum = (name) => kept.reduce((total, line) => total + line[name], 0);
  const rounds = sum("rounds");
  return { matches: kept.length, values: {
    acs: (sum("score") / rounds).toFixed(1), kd: (sum("kills") / Math.max(1, sum("deaths"))).toFixed(2), adr: (sum("damage") / rounds).toFixed(1),
    kast: ((100 * sum("kast")) / rounds).toFixed(1), hs: sum("shots") ? ((100 * sum("head")) / sum("shots")).toFixed(1) : "",
    premiers: String(sum("first")), morts: String(sum("fallen")), manches: String(rounds),
  } };
}

// Attendre, sauf si le lecteur arrête.
const pause = (seconds, signal) => new Promise((resolve, reject) => {
  const stop = () => { clearTimeout(timer); reject(signal.reason); };
  const timer = setTimeout(() => { signal?.removeEventListener("abort", stop); resolve(); }, 1000 * seconds);
  signal?.addEventListener("abort", stop, { once: true });
});

// L'erreur porte le code de la réponse : à la page de le dire en clair.
async function get(path, { key, fetcher, signal, wait, waiting }) {
  for (let tries = 0; ; tries += 1) {
    signal?.throwIfAborted();
    // La clé passe par l'en-tête, jamais par l'adresse, que les journaux gardent.
    const response = await fetcher(ROOT + path, { headers: { Authorization: key }, referrerPolicy: "no-referrer", credentials: "omit", signal });
    if (response.ok) return (await response.json()).data;
    if (response.status !== 429 || tries === 2) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
    // Quota de la minute épuisé : l'API dit quand il revient, sinon on attend la minute entière.
    const seconds = Math.min(65, Math.max(1, Number(response.headers?.get("RateLimit-Reset")) || 60));
    waiting?.(seconds);
    await wait(seconds, signal);
  }
}

// Les parties classées, de la plus récente à la plus ancienne, jusqu'à `limit` ou jusqu'au
// bout de l'historique de l'API. `ended` dit pourquoi la lecture s'arrête : "limit", "end",
// "stopped" (le lecteur l'a voulu) ou "failed" ; dans tous les cas, ce qui est lu reste bon.
export async function readMatches({ name, tag, key, limit = Infinity }, { fetcher = fetch, signal, wait = pause, progress, waiting } = {}) {
  const tools = { key, fetcher, signal, wait, waiting };
  const account = await get(`/v2/account/${encodeURIComponent(name)}/${encodeURIComponent(tag)}`, tools);
  const lines = [];
  const seen = new Set();
  let ended = "limit";
  for (let start = 0; lines.length < limit; start += PAGE) {
    let found;
    try {
      found = await get(`/v4/by-puuid/matches/${encodeURIComponent(account.region)}/pc/${encodeURIComponent(account.puuid)}?mode=${RANKED}&size=${PAGE}&start=${start}`, tools);
    } catch (error) {
      if (!start) throw error;
      ended = signal?.aborted ? "stopped" : "failed";
      break;
    }
    // Une partie finie pendant la lecture décale les pages : la même peut revenir. Une page
    // sans rien de neuf est la fin, une page incomplète ne l'est pas forcément.
    const fresh = found.filter((match) => !seen.has(match.metadata.match_id));
    if (!fresh.length) { ended = "end"; break; }
    for (const match of fresh) seen.add(match.metadata.match_id);
    lines.push(...fresh.map((match) => summarize(match, account.puuid)).filter(Boolean));
    progress?.(Math.min(lines.length, limit));
  }
  return { lines: lines.slice(0, limit), ended };
}

// « e11a6 » compte les saisons depuis 2020 ; le jeu, lui, dit V26 depuis la dixième. null : code inconnu.
export function actName(short) {
  const found = /^e(\d+)a([1-6])$/i.exec(short ?? "");
  if (!found) return null;
  const season = Number(found[1]);
  return { version: season >= 10 ? `V${season + 15}` : null, season, act: ["I", "II", "III", "IV", "V", "VI"][found[2] - 1] };
}

// Les années et les actes joués, du plus récent au plus ancien, avec leurs dates extrêmes.
export function periods(lines) {
  const found = new Map();
  for (const line of lines) {
    if (line.at === null) continue;
    for (const [id, kind, name] of [[`annee-${yearOf(line)}`, "year", String(yearOf(line))], [`acte-${line.act}`, "act", line.act]]) {
      if (!name) continue;
      const period = found.get(id) ?? { id, kind, name, matches: 0, from: line.at, to: line.at };
      period.matches += 1;
      period.from = Math.min(period.from, line.at);
      period.to = Math.max(period.to, line.at);
      found.set(id, period);
    }
  }
  return [...found.values()].sort((a, b) => b.to - a.to);
}
