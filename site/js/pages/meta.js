// La méta : agents, cartes, armes.

import { format, h } from "../dom.js";
import { ordinal, t } from "../i18n.js";
import { quote } from "../parameters.js";
import { asked, SHEETS, WEAPONS } from "../lexicon.js";
import { images, params, region, season, to, where } from "../state.js";
import { agentColor, agentIcon, chinaNote, empty, fact, listPage, meter, metricText, nothing, picture, records, splash } from "../ui.js";

// Agents, cartes et armes partagent un onglet du menu.
const metaTabs = (current) => h("nav", { class: "tabs", "aria-label": t("Méta") }, [["agents", "Agents"], ["cartes", t("Cartes")], ["armes", t("Armes")]].map(([name, label]) => h("a", { href: to(name), "aria-current": name === current ? "page" : null }, label)));

export async function agentList(page) {
  await listPage(page, {
    tabs: metaTabs("agents"),
    title: "Agents", intro: t("Présence : part des compositions d'équipe où l'agent figure."), filters: { search: t("Agent, rôle, joueur, équipe, carte"), main: ["competition", "carte", "role"] },
    render: async () => {
      const { sql } = await asked(SHEETS);
      if (!sql) return nothing();
      const scope = where({ use: ["carte"], sheet: true });
      const rows = await records(`SELECT agent, count(*) AS fois, round(100 * count(*) / (SELECT count(DISTINCT (map_key, team)) FROM fct_player_map WHERE ${scope}), 1) AS presence,
        round(100 * avg(won_map::INT), 1) AS victoires, round(sum(acs * rounds_played) / sum(rounds_played) FILTER (WHERE acs IS NOT NULL), 1) AS acs, round(sum(rating * rounds_played) / sum(rounds_played) FILTER (WHERE rating IS NOT NULL), 2) AS rating
        FROM fct_player_map WHERE ${where({ use: ["carte", "role"], sheet: true })} AND agent IS NOT NULL AND ${sql} GROUP BY 1 ORDER BY fois DESC`);
      if (!rows.length) return [chinaNote(), await nothing()];
      return [chinaNote(), h("div", { class: "tiles", style: "--min:310px" }, rows.map((row) => h("a", { class: "tile agentcard", href: to("joueurs", null, { agent: row.agent, carte: params.carte, competition: params.competition }), style: `--c:${agentColor(row.agent)}` },
        images.agents[row.agent] ? picture(images.agents[row.agent].portrait, { class: "p" }) : null, h("div", {}, h("h3", {}, row.agent), h("span", { class: "small" }, t(images.agents[row.agent]?.role ?? ""))),
        h("div", { class: "facts" }, fact(t`${format(row.presence)} %`, t("présence")), fact(t`${format(row.victoires)} %`, "victoires"), fact(metricText("rating", row.rating), "Rating")), meter(row.presence, "#fff"))))];
    },
  });
}

export async function mapList(page) {
  await listPage(page, {
    tabs: metaTabs("cartes"), title: t("Cartes"), intro: t("Ouvre une carte pour ses agents, ses compositions et ses meilleurs joueurs."), filters: { main: ["competition"] },
    render: async () => {
      const [rows, veto, agents] = await Promise.all([
        records(`SELECT map_name, count(*) AS cartes, round(100 * sum(side_1_atk_rounds + side_2_atk_rounds) / sum(rounds_played) FILTER (WHERE side_1_atk_rounds IS NOT NULL), 1) AS attaque, round(100 * avg(went_to_overtime::INT), 1) AS prolongation
          FROM fct_map WHERE ${where()} AND map_name IS NOT NULL GROUP BY 1 ORDER BY 2 DESC`),
        records(`SELECT map_name, count(*) FILTER (WHERE action = 'pick') AS choisie, count(*) FILTER (WHERE action = 'ban') AS interdite FROM fct_veto WHERE ${where()} GROUP BY 1`),
        records(`SELECT map_name, agent FROM fct_player_map WHERE ${where({ sheet: true })} AND agent IS NOT NULL GROUP BY 1, 2 QUALIFY row_number() OVER (PARTITION BY map_name ORDER BY count(*) DESC, agent) <= 5 ORDER BY map_name, count(*) DESC`),
      ]);
      if (!rows.length) return [chinaNote(), empty()];
      const vetoOf = new Map(veto.map((row) => [row.map_name, row]));
      return [chinaNote(), h("div", { class: "tiles", style: "--min:380px" }, rows.map((row) => h("a", { class: "tile map", style: "min-height:300px", href: to("carte", row.map_name, { competition: params.competition }) }, splash(row.map_name), h("h3", { style: "font-size:2.2rem" }, row.map_name),
        h("div", { class: "row", style: "gap:4px" }, agents.filter((found) => found.map_name === row.map_name).map((found) => agentIcon(found.agent, 32))),
        h("div", { class: "facts" }, fact(format(row.cartes), t("jouée")), fact(t`${format(row.attaque)} %`, "attaque"), vetoOf.has(row.map_name) ? fact(`${vetoOf.get(row.map_name).choisie} / ${vetoOf.get(row.map_name).interdite}`, t("choisie / interdite")) : null, fact(t`${format(row.prolongation)} %`, t("prolongations"))),
        meter(row.attaque, "var(--accent)"))))];
    },
  });
}

// Une arme seule se classe ; un joueur ou une équipe cherchés montrent leurs armes.
export async function weaponList(page) {
  await listPage(page, {
    tabs: metaTabs("armes"), title: t("Armes"), intro: t("Kills du circuit d'élite, ligue chinoise comprise, d'après GRID. Les tirs manqués ne sont pas publiés : aucune précision ne peut en être tirée."), filters: { search: t("Joueur, équipe ou arme"), main: ["categorie"] },
    render: async () => {
      if (params.region === "gc") return empty(t("GRID ne couvre pas les armes du Game Changers Championship."));
      const { sql, kinds, parts } = await asked(WEAPONS);
      if (!sql) return nothing();
      const focus = kinds.some((kind) => ["grid", "equipe"].includes(kind));
      const guns = Object.entries(images.weapons).filter(([, weapon]) => !params.categorie || weapon.category === params.categorie).map(([name]) => quote(name)).join(", ");
      // Les parts se rapportent à toutes les armes des joueurs montrés, pas au seul résultat.
      const people = [region() ? WEAPONS.region([region()]) : "TRUE", ...parts.filter((part) => !part.kinds.some((kind) => ["arme", "categorie"].includes(kind))).map((part) => part.sql)].join(" AND ");
      // Le rang se calcule avant de chercher : il reste celui du circuit entier.
      const rows = await records(`WITH tous AS (SELECT weapon, player_key, player_name, last_team, kills, rank() OVER (PARTITION BY weapon ORDER BY kills DESC) AS rang FROM agg_player_weapon WHERE season = ${season} AND kills > 0),
        vus AS (SELECT * FROM tous WHERE ${sql} AND ${people} AND weapon IN (${guns}))
        SELECT *, sum(kills) OVER (PARTITION BY weapon) AS total, (SELECT sum(kills) FROM tous WHERE ${people}) AS tout, row_number() OVER (PARTITION BY weapon ORDER BY kills DESC, player_name) AS place FROM vus QUALIFY place <= 5 ORDER BY total DESC, weapon, place`);
      if (!rows.length) return nothing();
      const alone = new Set(rows.map((row) => row.player_key)).size === 1;
      const [first] = rows;
      const names = [...new Set(rows.map((row) => row.weapon))];
      return [
        focus ? h("p", { class: "banner", style: "margin-bottom:16px" }, alone ? t`Les armes de ${first.player_name}, ${first.last_team} : ${format(first.tout)} kills sur la saison.` : t`${format(first.tout)} kills en tout sur la saison, arme par arme.`) : null,
        h("div", { class: "tiles", style: "--min:300px" }, names.map((name) => {
          const gun = images.weapons[name];
          const leaders = rows.filter((row) => row.weapon === name);
          const [{ total, tout }] = leaders;
          const share = Math.round((1000 * total) / tout) / 10;
          return h("article", { class: "tile weapon", style: "align-content:start" }, picture(gun.icon, { class: "w" }), h("div", { class: "row between" }, h("h3", {}, gun.name), h("span", { class: "small muted" }, gun.cost ? t`${format(gun.cost)} crédits` : t(gun.category))),
            h("div", { class: "facts" }, fact(format(total), "kills"), fact(t`${format(share)} %`, alone ? t("de ses kills") : t("des kills")), alone ? fact(ordinal(leaders[0].rang), t("du circuit")) : null), meter(share),
            alone ? null : h("ol", { class: "lines small" }, leaders.map((entry) => h("li", {}, h("a", { class: "who", href: to("armes", null, { recherche: entry.player_name }) }, h("span", {}, entry.player_name, " ", h("span", { class: "muted" }, entry.last_team))), h("b", {}, format(entry.kills))))));
        })),
      ];
    },
  });
}
