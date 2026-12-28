// La méta : agents, cartes, armes.

import { format, h } from "../dom.js";
import { quote } from "../parameters.js";
import { images, params, to, where, year } from "../state.js";
import { agentColor, agentIcon, empty, fact, listPage, matches, meter, picture, records, splash } from "../ui.js";

export async function agentList(page) {
  await listPage(page, {
    title: "Agents", intro: "Présence : part des compositions d'équipe où l'agent figure.", filters: ["recherche", "annee", "circuit", "competition", "role", "carte", "equipe"], placeholder: "Nom d'agent",
    render: async () => {
      const scope = where({ use: ["carte", "equipe"] });
      const rows = await records(`SELECT agent, count(*) AS fois, round(100 * count(*) / (SELECT count(DISTINCT (map_key, team)) FROM fct_player_map WHERE ${scope}), 1) AS presence,
        round(100 * avg(won_map::INT), 1) AS victoires, round(sum(acs * rounds_played) / sum(rounds_played), 1) AS acs, round(100 * sum(first_deaths) / sum(rounds_played), 1) AS fd
        FROM fct_player_map WHERE ${where({ use: ["carte", "equipe", "role"] })} AND agent IS NOT NULL AND ${matches("agent")} GROUP BY 1 ORDER BY fois DESC`);
      if (!rows.length) return empty();
      return h("div", { class: "tiles", style: "--min:310px" }, rows.map((row) => h("a", { class: "tile agentcard", href: to("joueurs", null, { agent: row.agent, carte: params.carte, competition: params.competition }), style: `--c:${agentColor(row.agent)}` },
        images.agents[row.agent] ? picture(images.agents[row.agent].portrait, { class: "p" }) : null, h("div", {}, h("h3", {}, row.agent), h("span", { class: "small" }, images.agents[row.agent]?.role ?? "")),
        h("div", { class: "facts" }, fact(`${format(row.presence)} %`, "présence"), fact(`${format(row.victoires)} %`, "victoires"), fact(format(row.acs), "ACS")), meter(row.presence, "#fff"))));
    },
  });
}

export async function mapList(page) {
  await listPage(page, {
    title: "Cartes", filters: ["recherche", "annee", "circuit", "competition"], placeholder: "Nom de carte",
    render: async () => {
      const [rows, veto, agents] = await Promise.all([
        records(`SELECT map_name, count(*) AS cartes, round(100 * sum(side_1_atk_rounds + side_2_atk_rounds) / sum(rounds_played), 1) AS attaque, round(100 * avg(went_to_overtime::INT), 1) AS prolongation
          FROM fct_map WHERE ${where()} AND map_name IS NOT NULL AND ${matches("map_name")} GROUP BY 1 ORDER BY 2 DESC`),
        records(`SELECT map_name, count(*) FILTER (WHERE action = 'pick') AS choisie, count(*) FILTER (WHERE action = 'ban') AS interdite FROM fct_veto WHERE ${where()} GROUP BY 1`),
        records(`SELECT map_name, agent FROM fct_player_map WHERE ${where()} AND agent IS NOT NULL GROUP BY 1, 2 QUALIFY row_number() OVER (PARTITION BY map_name ORDER BY count(*) DESC, agent) <= 5 ORDER BY map_name, count(*) DESC`),
      ]);
      if (!rows.length) return empty();
      const vetoOf = new Map(veto.map((row) => [row.map_name, row]));
      return h("div", { class: "tiles", style: "--min:380px" }, rows.map((row) => h("a", { class: "tile map", style: "min-height:300px", href: to("matchs", null, { carte: row.map_name, competition: params.competition }) }, splash(row.map_name), h("h3", { style: "font-size:2.2rem" }, row.map_name),
        h("div", { class: "row", style: "gap:4px" }, agents.filter((found) => found.map_name === row.map_name).map((found) => agentIcon(found.agent, 32))),
        h("div", { class: "facts" }, fact(format(row.cartes), "jouée"), fact(`${format(row.attaque)} %`, "attaque"), fact(`${vetoOf.get(row.map_name)?.choisie ?? 0} / ${vetoOf.get(row.map_name)?.interdite ?? 0}`, "choisie / interdite"), fact(`${format(row.prolongation)} %`, "prolongations")),
        meter(row.attaque, "var(--accent)"))));
    },
  });
}

export async function weaponList(page) {
  await listPage(page, {
    title: "Armes", intro: "Kills du circuit d'élite, d'après GRID. Les tirs manqués ne sont pas publiés : aucune précision ne peut en être tirée.", filters: ["recherche", "annee", "categorie"], placeholder: "Arme ou joueur",
    render: async () => {
      const season = year() ? `season = ${year()}` : "TRUE";
      const guns = Object.keys(images.weapons).map(quote).join(", ");
      const [rows, best] = await Promise.all([
        records(`SELECT weapon, sum(kills) AS kills, round(100 * sum(kills) / sum(sum(kills)) OVER (), 1) AS part FROM agg_player_weapon WHERE ${season} AND weapon IN (${guns}) GROUP BY 1 HAVING sum(kills) > 0 ORDER BY 2 DESC`),
        records(`SELECT weapon, player_name, last_team, sum(kills) AS kills FROM agg_player_weapon WHERE ${season} AND kills > 0 GROUP BY weapon, player_key, player_name, last_team QUALIFY row_number() OVER (PARTITION BY weapon ORDER BY sum(kills) DESC, player_name) <= 5 ORDER BY weapon, kills DESC`),
      ]);
      const wanted = (params.recherche ?? "").toLowerCase();
      const shown = rows.filter((row) => {
        const gun = images.weapons[row.weapon];
        return (!params.categorie || gun.category === params.categorie) && (!wanted || gun.name.toLowerCase().includes(wanted) || best.some((entry) => entry.weapon === row.weapon && entry.player_name.toLowerCase().includes(wanted)));
      });
      if (!shown.length) return empty(rows.length ? undefined : `GRID ne couvre pas ${year()}.`);
      return h("div", { class: "tiles", style: "--min:300px" }, shown.map((row) => {
        const gun = images.weapons[row.weapon];
        const leaders = best.filter((entry) => entry.weapon === row.weapon);
        return h("article", { class: "tile weapon", style: "align-content:start" }, picture(gun.icon, { class: "w" }), h("div", { class: "row between" }, h("h3", {}, gun.name), h("span", { class: "small muted" }, gun.cost ? `${format(gun.cost)} crédits` : gun.category)),
          h("div", { class: "facts" }, fact(`${format(row.part)} %`, "des kills"), fact(format(row.kills), "kills")), meter(row.part),
          h("ol", { class: "small", style: "display:grid;gap:4px" }, leaders.map((entry) => h("li", { class: "row between", style: "flex-wrap:nowrap" }, h("span", {}, entry.player_name, " ", h("span", { class: "muted" }, entry.last_team)), h("b", {}, format(entry.kills))))));
      }));
    },
  });
}
