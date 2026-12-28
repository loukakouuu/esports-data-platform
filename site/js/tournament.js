// Reconstruire l'affiche d'un tournoi à partir de ses seuls matchs.
//
// Liquipedia range chaque match sous un code : « CHAMP26GrA 0003 » pour une poule,
// « CHAMP26PLF R02-M001 » pour un tableau. Le code dit la phase et l'ordre, pas le
// côté du tableau : on le déduit des défaites déjà subies dans cette phase.

// GRID n'a pas de code : le projet lui en écrit un, « GRID Group Alpha #0003 ».
import { t } from "./i18n.js";

const GRID = /^GRID (.+) #(\d+)$/;
const CODE = /^Match:ID (\S+) (?:R(\d+)-M(\d+)|(\d+)|(RxMTP))$/;

export function decode(title) {
  const named = GRID.exec(title);
  if (named) return { phase: named[1], round: /^Group /.test(named[1]) ? null : 1, slot: Number(named[2]), named: true };
  const found = CODE.exec(title);
  if (!found) return { phase: "", round: null, slot: 0 };
  const [, phase, round, slot, order, third] = found;
  return { phase, round: third ? 99 : round ? Number(round) : null, slot: Number(slot ?? order ?? 1), third: Boolean(third) };
}

const loserOf = (match) => match.winning_side === 1 ? match.side_2_team : match.winning_side === 2 ? match.side_1_team : null;
const winnerOf = (match) => match.winning_side === 1 ? match.side_1_team : match.winning_side === 2 ? match.side_2_team : null;
const byTime = (a, b) => a.played_at - b.played_at || a.slot - b.slot;

// Un tableau : pour chaque côté, ses tours, puis la finale qui les réunit.
export function bracket(matches) {
  const losses = new Map();
  const depth = new Map();
  const sides = [];
  let final = null;
  let third = null;
  const ordered = [...matches].sort(byTime);
  const top = Math.max(...matches.filter((match) => !match.third).map((match) => match.round));
  // Sans numéro de tour, seul le dernier match joué peut être la finale.
  const closing = (match) => match.named ? match === ordered.at(-1) : match.round === top;
  for (const match of ordered) {
    const teams = [match.side_1_team, match.side_2_team];
    const [a, b] = teams.map((team) => losses.get(team) ?? 0);
    const loser = loserOf(match);
    if (loser) losses.set(loser, (losses.get(loser) ?? 0) + 1);
    if (match.third) { third = match; continue; }
    // Seule la grande finale oppose deux équipes au passé différent.
    const level = Math.max(a, b);
    if (a !== b && closing(match)) { final = match; continue; }
    const rounds = teams.map((team) => { const known = depth.get(team); return known && known.level === level ? known.round : 0; });
    const round = Math.max(...rounds) + 1;
    for (const team of teams) depth.set(team, { level, round });
    sides[level] ??= [];
    (sides[level][round - 1] ??= []).push(match);
  }
  // Chaque match se range en face de ceux d'où viennent ses équipes.
  for (const side of sides) (side ?? []).forEach((round, index) => {
    const before = side[index - 1];
    const place = (match) => {
      const from = (before ?? []).flatMap((other, position) => [other.side_1_team, other.side_2_team].some((team) => team === match.side_1_team || team === match.side_2_team) ? [position] : []);
      return from.length ? from.reduce((sum, position) => sum + position, 0) / from.length : match.slot;
    };
    const places = new Map(round.map((match) => [match, place(match)]));
    round.sort((a, b) => places.get(a) - places.get(b) || a.slot - b.slot);
  });
  return { sides: sides.map((side) => (side ?? []).filter(Boolean)).filter((side) => side.length), final, third };
}

// Les poules : les équipes reliées par au moins un match forment un groupe.
export function groups(matches) {
  const leader = new Map();
  const find = (team) => { let at = team; while (leader.get(at) !== at) at = leader.get(at); return at; };
  for (const match of matches) for (const team of [match.side_1_team, match.side_2_team]) if (!leader.has(team)) leader.set(team, team);
  for (const match of matches) leader.set(find(match.side_1_team), find(match.side_2_team));
  const tables = new Map();
  for (const team of leader.keys()) {
    const key = find(team);
    if (!tables.has(key)) tables.set(key, new Map());
    tables.get(key).set(team, { team, won: 0, lost: 0, mapsWon: 0, mapsLost: 0 });
  }
  for (const match of matches) {
    const table = tables.get(find(match.side_1_team));
    const [a, b] = [table.get(match.side_1_team), table.get(match.side_2_team)];
    a.mapsWon += match.side_1_maps; a.mapsLost += match.side_2_maps; b.mapsWon += match.side_2_maps; b.mapsLost += match.side_1_maps;
    if (winnerOf(match)) { const [up, down] = match.winning_side === 1 ? [a, b] : [b, a]; up.won += 1; down.lost += 1; }
  }
  return [...tables.values()].map((table) => [...table.values()].sort((a, b) => b.won - a.won || a.lost - b.lost || (b.mapsWon - b.mapsLost) - (a.mapsWon - a.mapsLost) || a.team.localeCompare(b.team)));
}

// La phase suisse : à chaque tour, on affronte une équipe au même bilan. Deux
// victoires qualifient, deux défaites éliminent.
export function swiss(matches) {
  const results = new Map();
  const rounds = [];
  for (const match of [...matches].sort(byTime)) {
    const teams = [match.side_1_team, match.side_2_team];
    const [won, lost] = results.get(teams[0]) ?? [0, 0];
    const pools = rounds[won + lost] ??= new Map();
    const key = `${won}-${lost}`;
    pools.set(key, [...(pools.get(key) ?? []), match]);
    for (const team of teams) {
      const [up, down] = results.get(team) ?? [0, 0];
      const side = winnerOf(match);
      results.set(team, [up + (side === team), down + (side !== null && side !== team)]);
    }
  }
  const best = (a, b) => b.won - a.won || a.lost - b.lost;
  const ranking = [...results].map(([team, [won, lost]]) => ({ team, won, lost })).sort(best);
  return {
    rounds: rounds.map((pools) => [...pools].sort(([a], [b]) => b.localeCompare(a)).map(([record, ties]) => ({ record, matches: ties }))),
    through: ranking.filter((line) => line.won >= 2),
    out: ranking.filter((line) => line.lost >= 2),
  };
}

// Les phases du tournoi dans l'ordre où elles se sont jouées.
export function phases(rows) {
  const codes = new Map();
  for (const row of rows) {
    const match = { ...row, ...decode(row.page_title) };
    if (!codes.has(match.phase)) codes.set(match.phase, []);
    codes.get(match.phase).push(match);
  }
  const found = [];
  let pool = null;
  for (const [code, matches] of [...codes].sort(([, a], [, b]) => Math.min(...a.map((match) => match.played_at)) - Math.min(...b.map((match) => match.played_at)))) {
    if (matches.some((match) => match.round !== null)) { found.push({ kind: "bracket", matches, ...bracket(matches) }); pool = null; continue; }
    if (!pool) { pool = { kind: "groups", matches: [], letters: new Map() }; found.push(pool); }
    pool.matches.push(...matches);
    const letter = /(?:Gr|Group )([A-H]|Alpha|Omega)$/.exec(code)?.[1];
    if (letter) for (const match of matches) pool.letters.set(match.side_1_team, letter);
  }
  const masters = /Masters/.test(rows[0]?.tournament_name ?? "");
  const brackets = found.filter((phase) => phase.kind === "bracket");
  const NAMES = { "Seeding Bracket": t("Placement"), "Play-Ins": t("Barrages") };
  for (const phase of found) {
    if (phase.kind === "bracket") { phase.title = NAMES[phase.matches[0].phase] ?? (phase === brackets.at(-1) ? t("Tableau final") : brackets.length > 1 && phase === brackets[0] ? t("Barrages") : t("Tableau principal")); continue; }
    if (masters) { Object.assign(phase, { kind: "swiss", title: t("Phase suisse"), ...swiss(phase.matches) }); continue; }
    phase.title = t("Poules");
    phase.tables = groups(phase.matches).map((table) => ({ name: table.map((row) => phase.letters.get(row.team)).find(Boolean), rows: table }))
      .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""))
      .map((table, index) => ({ name: t`Groupe ${table.name ?? index + 1}`, rows: table.rows, matches: phase.matches.filter((match) => table.rows.some((row) => row.team === match.side_1_team)).sort(byTime) }));
  }
  return found;
}

// Le podium se lit sur la dernière phase, si c'est un tableau.
export function podium(found) {
  const last = found.at(-1);
  if (last?.kind !== "bracket") return [];
  const ends = last.sides.map((side) => side.at(-1));
  if (last.final) return [winnerOf(last.final), loserOf(last.final), ends.at(-1)?.length === 1 ? loserOf(ends.at(-1)[0]) : null].filter(Boolean);
  // Triple élimination : chaque côté du tableau a son vainqueur, dans l'ordre.
  if (last.sides.length > 1) return ends.every((round) => round.length === 1) ? ends.map((round) => winnerOf(round[0])).filter(Boolean) : [];
  if (ends[0]?.length !== 1) return [];
  return [winnerOf(ends[0][0]), loserOf(ends[0][0]), last.third ? winnerOf(last.third) : null].filter(Boolean);
}

// Un tournoi sans finale unique qualifie les vainqueurs du dernier tour de chaque côté.
export function qualified(found) {
  const last = found.at(-1);
  if (last?.kind !== "bracket" || podium(found).length) return [];
  return last.sides.flatMap((side) => side.at(-1).map(winnerOf)).filter(Boolean);
}

// Le classement complet : une équipe se classe là où son tournoi s'est arrêté. Celles
// qui tombent au même tour partagent leur place, « 5–6 » par exemple.
export function standings(found) {
  const lines = [];
  const placed = new Set();
  const tier = (teams) => {
    const fresh = [...new Set(teams)].filter((team) => team && !placed.has(team));
    const [from, to] = [lines.length + 1, lines.length + fresh.length];
    for (const team of fresh) { placed.add(team); lines.push({ team, from, to }); }
  };
  for (const phase of [...found].reverse()) {
    if (phase.kind === "groups") {
      const tables = phase.tables.map((table) => table.rows.map((row) => row.team).filter((team) => !placed.has(team)));
      for (let index = 0; index < Math.max(...tables.map((table) => table.length)); index += 1) tier(tables.map((table) => table[index]));
      continue;
    }
    if (phase.kind === "swiss") {
      for (const won of [1, 0]) tier(phase.out.filter((line) => line.won === won).map((line) => line.team));
      continue;
    }
    if (phase === found.at(-1)) {
      for (const team of podium(found)) tier([team]);
      if (phase.third) tier([loserOf(phase.third)]);
      tier(qualified(found));
    }
    // Le dernier match des barrages passe pour une finale : son perdant sort le premier.
    if (phase.final) tier([loserOf(phase.final)]);
    // Seul le dernier match d'une équipe dit où elle est tombée.
    const last = new Map([...phase.matches].sort(byTime).flatMap((match) => [[match.side_1_team, match], [match.side_2_team, match]]));
    for (const side of phase.sides) for (const round of [...side].reverse()) tier(round.map(loserOf).filter((team) => round.includes(last.get(team))));
  }
  return lines;
}

// Ce que chaque place rapporte : `awards` est la table dim_award.
export function rewards(found, awards) {
  const perWin = awards.find((award) => award.basis === "victoire_poule")?.points ?? 0;
  const wins = new Map(found.filter((phase) => phase.kind === "groups").flatMap((phase) => phase.tables.flatMap((table) => table.rows.map((row) => [row.team, row.won]))));
  return standings(found).map((line) => {
    const award = awards.find((one) => one.basis === "place" && one.rank_from <= line.from && line.to <= one.rank_to);
    const fromWins = perWin * (wins.get(line.team) ?? 0);
    return { ...line, prize: award?.prize_usd ?? null, points: (award?.points ?? 0) + fromWins, fromWins, qualifies: award?.qualifies_for?.split(";") ?? [] };
  });
}

// Le classement d'un tournoi avec le total de points de la saison à sa clôture.
// `tournaments` donne les matchs de chaque tournoi par son nom. Les places aux
// points vont aux mieux dotés de ceux qui ne sont pas déjà qualifiés.
export function finalTable(name, tournaments, awards) {
  const of = (one) => awards.filter((award) => award.tournament_name === one);
  const ends = (one) => Math.max(...tournaments.get(one).map((match) => match.played_at));
  const lines = rewards(phases(tournaments.get(name)), of(name));
  const kind = of(name).find((award) => award.points_kind)?.points_kind ?? null;
  if (kind !== "vct") return { lines, kind };
  const totals = new Map();
  for (const one of tournaments.keys()) {
    if (ends(one) > ends(name) || !of(one).some((award) => award.points_kind === "vct")) continue;
    for (const line of rewards(phases(tournaments.get(one)), of(one))) totals.set(line.team, (totals.get(line.team) ?? 0) + line.points);
  }
  for (const line of lines) line.total = totals.get(line.team);
  const race = of(name).find((award) => award.basis === "points_saison");
  if (race) for (const line of lines.filter((one) => !one.qualifies.includes(race.qualifies_for)).sort((a, b) => b.total - a.total).slice(0, race.rank_to)) Object.assign(line, { qualifies: [...line.qualifies, race.qualifies_for], byPoints: true });
  return { lines, kind };
}

export function regionOf(name) {
  return /Game Changers/.test(name) ? "gc" : /Americas/.test(name) ? "americas" : /EMEA/.test(name) ? "emea" : /Pacific/.test(name) ? "pacific" : /China/.test(name) ? "china" : "international";
}
