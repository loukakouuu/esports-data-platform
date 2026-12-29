// Les parties classées d'un compte, lues par l'API non officielle de HenrikDev.
//
// Le navigateur appelle l'API lui-même, avec la clé de celui qui s'en sert : ce site n'a
// ni serveur ni clé à lui. L'API n'est ni faite ni approuvée par Riot Games.

const ROOT = "https://api.henrikdev.xyz/valorant";
const PAGE = 10;
const PAGES = 3;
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

// Les champs du formulaire, sur les parties de cet agent et de cette carte.
export function gather(lines, { agent, map } = {}) {
  const kept = lines.filter((line) => (!agent || line.agent === agent) && (!map || line.map === map));
  if (!kept.length) return null;
  const sum = (name) => kept.reduce((total, line) => total + line[name], 0);
  const rounds = sum("rounds");
  return { matches: kept.length, values: {
    acs: (sum("score") / rounds).toFixed(1), kd: (sum("kills") / Math.max(1, sum("deaths"))).toFixed(2), adr: (sum("damage") / rounds).toFixed(1),
    kast: ((100 * sum("kast")) / rounds).toFixed(1), hs: sum("shots") ? ((100 * sum("head")) / sum("shots")).toFixed(1) : "",
    premiers: String(sum("first")), morts: String(sum("fallen")), manches: String(rounds),
  } };
}

// L'erreur porte le code de la réponse : à la page de le dire en clair.
async function get(path, key, fetcher) {
  // La clé passe par l'en-tête, jamais par l'adresse, que les journaux gardent.
  const response = await fetcher(ROOT + path, { headers: { Authorization: key }, referrerPolicy: "no-referrer", credentials: "omit" });
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
  return (await response.json()).data;
}

// Les trente dernières parties classées au plus, en quatre requêtes ; la clé gratuite en
// permet trente par minute. `partial` : une page a manqué, les précédentes restent bonnes.
export async function lastMatches({ name, tag, key }, fetcher = fetch) {
  const account = await get(`/v2/account/${encodeURIComponent(name)}/${encodeURIComponent(tag)}`, key, fetcher);
  const lines = [];
  let partial = false;
  for (let page = 0; page < PAGES; page += 1) {
    let found;
    try {
      found = await get(`/v4/by-puuid/matches/${encodeURIComponent(account.region)}/pc/${encodeURIComponent(account.puuid)}?mode=${RANKED}&size=${PAGE}&start=${page * PAGE}`, key, fetcher);
    } catch (error) {
      if (!page) throw error;
      partial = true;
      break;
    }
    lines.push(...found.map((match) => summarize(match, account.puuid)).filter(Boolean));
    if (found.length < PAGE) break;
  }
  return { lines, partial };
}
