import { hideTip } from "./charts.js";
import { dashboards } from "./dashboards.js";
import { images, manifest, open, readManifest, season, teams } from "./db.js";
import { h } from "./dom.js";
import { editor } from "./editor.js";
import { explorer } from "./explorer.js";
import { GAMES, PAGES } from "./games.js";
import { lang, speak, t } from "./i18n.js";
import { home, picker } from "./pages/home.js";
import { compare } from "./pages/compare.js";
import { matchList, matchPage } from "./pages/matches.js";
import { mapPage } from "./pages/map.js";
import { agentList, mapList, weaponList } from "./pages/meta.js";
import { playerList, playerPage } from "./pages/players.js";
import { predictions } from "./pages/predictions.js";
import { teamList, teamPage } from "./pages/teams.js";
import { tournamentList, tournamentPage } from "./pages/tournaments.js";
import { openSearch } from "./search.js";
import { params, parse, setContext, setParams, to } from "./state.js";

const page = document.getElementById("page");
const top = document.getElementById("top");
const foot = document.getElementById("foot");
// L'onglet du menu à allumer pour une fiche.
const PARENTS = { match: "tournois", matchs: "tournois", joueur: "joueurs", equipe: "equipes", tournoi: "tournois", carte: "agents", cartes: "agents", armes: "agents", partage: "labo" };

const VIEWS = {
  "": () => home(page), matchs: () => matchList(page), match: (id) => matchPage(page, id),
  joueurs: () => playerList(page), joueur: (id) => playerPage(page, id), equipes: () => teamList(page), equipe: (id) => teamPage(page, id),
  tournois: () => tournamentList(page), tournoi: (id) => tournamentPage(page, id), carte: (id) => mapPage(page, id),
  agents: () => agentList(page), cartes: () => mapList(page), armes: () => weaponList(page), predictions: () => predictions(page), comparer: () => compare(page),
  labo: (id) => id === "tables" ? explorer(page, params.table) : id === "sql" ? editor(page, new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined))) : dashboards(page, id),
  partage: (id) => dashboards(page, null, id),
};

function header(current) {
  const game = GAMES.valorant;
  document.documentElement.style.setProperty("--accent", current === null ? "#ff4655" : game.accent);
  top.replaceChildren(h("a", { class: "brand", href: "#/" }, "Esports Data"),
    ...(current === null ? [] : [
      h("a", { class: "gamechip", href: "#/", title: t("Changer de jeu") }, h("i"), game.nom),
      h("nav", { "aria-label": "Pages" }, PAGES.map(([name, label]) => h("a", { href: to(name), "aria-current": name === current ? "page" : null }, label))),
      h("button", { type: "button", class: "finder", onclick: () => openSearch() }, t("Rechercher"), h("kbd", {}, "Ctrl K")),
    ]),
    h("div", { class: "lang", role: "group", "aria-label": t("Langue") }, ["fr", "en"].map((code) => h("button", { type: "button", lang: code, "aria-pressed": String(code === lang), onclick: () => speak(code) }, code.toUpperCase()))));
  top.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "center" });
}

function footer(found) {
  foot.replaceChildren(
    h("p", {}, t`Dernier match : ${found.last_match}. Tables exportées le ${found.exported_at}.${found.complete ? t(" Version locale complète, à ne pas publier.") : ""}`),
    h("p", {}, t("Données : "), h("a", { href: "https://liquipedia.net/valorant" }, "Liquipedia"), ", ", h("a", { href: "https://creativecommons.org/licenses/by-sa/3.0/" }, "CC-BY-SA 3.0"), t(", et Riot Games Open Access, servi par "), h("a", { href: "https://grid.gg/riot-open-access/" }, "GRID"), ". ", h("a", { href: "https://github.com/loukakouuu/esports-data-platform" }, t("Code source")), ". ", h("a", { href: "#/credits" }, t("Crédits des images")), "."),
    h("p", {}, "Esports Data was created under Riot Games' “Legal Jibber Jabber” policy using assets owned by Riot Games. Riot Games does not endorse or sponsor this project."));
}

function credits() {
  const files = new Map(Object.entries(images.teams).map(([team, logo]) => [logo.logo, { team, ...logo }]));
  page.replaceChildren(h("div", { class: "wrap" }, h("h1", {}, t("Crédits des images")),
    h("p", { class: "muted", style: "max-width:75ch" }, t("Agents, cartes et armes : Riot Games. Logos : GRID et, à défaut, Wikimedia Commons. Ils restent les marques de leurs équipes et ne servent qu'à les désigner. Ils sont recadrés et réduits. Une équipe sans logo connu porte un blason à ses initiales, dessiné par le site.")),
    h("div", { class: "tablewrap" }, h("table", {}, h("thead", {}, h("tr", {}, [t("Équipe"), t("Provenance"), t("Auteur et licence")].map((title) => h("th", { scope: "col" }, title)))),
      h("tbody", {}, [...files.values()].map((file) => h("tr", {}, h("td", {}, file.team), h("td", {}, file.licence ? h("a", { href: file.source }, "Wikimedia Commons") : file.source), h("td", {}, file.licence ? `${file.author}, ${file.licence}` : t("Marque de l'équipe")))))))));
}

// Les adresses de la première version du site mènent toujours quelque part.
const MOVED = { dashboards: "labo", explorer: "labo/tables", requete: "labo/sql", partage: "partage" };

document.documentElement.lang = lang;
document.querySelector(".skip").textContent = t("Aller au contenu");

const ready = open().then(() => setContext({ season, images, teams }));
ready.catch(() => {});
let turn = 0;

async function route() {
  hideTip();
  document.querySelector("dialog[open]")?.close();
  const { parts, query } = parse(location.hash);
  if (Object.hasOwn(MOVED, parts[0])) {
    const rest = parts[0] === "explorer" ? `?table=${encodeURIComponent(parts[1] ?? "")}` : `${parts[1] ? `/${parts[1]}` : ""}${location.hash.includes("?") ? `?${location.hash.split("?")[1]}` : ""}`;
    location.replace(`#/valorant/${MOVED[parts[0]]}${rest}`);
    return;
  }
  const mine = ++turn;
  setParams(query);
  if (!parts[0]) {
    header(null);
    document.title = t("Esports Data : choisis ton jeu");
    picker(page);
    const [, found] = await readManifest();
    if (mine !== turn) return;
    footer(found);
    picker(page, found.games);
    return;
  }
  const name = parts[1] ?? "";
  const current = PARENTS[name] ?? name;
  header(current);
  document.title = `${parts[2] && !name.startsWith("match") && !["labo", "partage"].includes(name) ? parts[2] : (PAGES.find(([id]) => id === current)?.[1] ?? "Valorant")} — Esports Data Valorant`;
  try {
    if (!manifest?.tables || !season) page.replaceChildren(h("div", { class: "wrap" }, h("p", { class: "state" }, t("Chargement de la base dans le navigateur…"))));
    await ready;
    if (mine !== turn) return;
    footer(manifest);
    if (parts[0] === "credits") return credits();
    if (parts[0] !== "valorant" || !Object.hasOwn(VIEWS, name)) { page.replaceChildren(h("div", { class: "wrap" }, h("h1", {}, t("Page introuvable")), h("a", { href: "#/valorant" }, t("Aller à l'accueil Valorant")))); return; }
    await VIEWS[name](parts[2]);
  } catch (error) {
    page.replaceChildren(h("div", { class: "wrap" }, h("h1", {}, t("La page n'a pas pu s'afficher")), h("p", { class: "error" }, error.message), h("p", { class: "muted" }, t("Vérifie la connexion, puis recharge la page. Le moteur se télécharge au premier passage, depuis jsDelivr."))));
  }
}

addEventListener("hashchange", () => { route().then(() => { scrollTo(0, 0); page.focus({ preventScroll: true }); }); });
// Un filtre changé suit le lecteur dans le menu.
addEventListener("filtres", () => { const { parts } = parse(location.hash); header(PARENTS[parts[1]] ?? parts[1] ?? ""); });
addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" && location.hash.length > 2) { event.preventDefault(); ready.then(() => openSearch()); }
});
await route();
