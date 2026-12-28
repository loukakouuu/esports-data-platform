// La probabilité que lit la page. Même formule que analysis/valorant_prediction.py.
export const winChance = (ours, theirs) => 1 / (1 + 10 ** ((theirs - ours) / 400));

// Deux équipes différentes, prises dans l'adresse si elles y sont, sinon les deux premières.
export function pair(teams, a, b) {
  const find = (name) => teams.find((entry) => entry.team === name);
  const first = find(a) ?? teams.find((entry) => entry.team !== b);
  const second = b !== first.team && find(b) || teams.find((entry) => entry !== first);
  return [first, second];
}
