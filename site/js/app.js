import { hideTip } from "./charts.js";
import { manifest, open } from "./db.js";
import { dashboards } from "./dashboards.js";
import { h } from "./dom.js";
import { editor } from "./editor.js";
import { explorer } from "./explorer.js";

const page = document.getElementById("page");
const TITLES = { dashboards: "Dashboards", explorer: "Explorer", requete: "Requêter" };

const root = document.documentElement;
try { const kept = localStorage.getItem("theme"); if (kept) root.dataset.theme = kept; } catch { /* stockage refusé : le thème du système suffit */ }
document.getElementById("theme").addEventListener("click", () => {
  const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = dark ? "light" : "dark";
  try { localStorage.setItem("theme", root.dataset.theme); } catch { /* idem */ }
});

async function route() {
  hideTip();
  const [path, search] = location.hash.slice(2).split("?");
  const [name, detail] = path.split("/");
  const current = name === "partage" || !(name in TITLES) ? "dashboards" : name;
  document.title = `${TITLES[current]} — Esports Data Valorant`;
  for (const link of document.querySelectorAll("nav [data-page]")) {
    if (link.dataset.page === current) link.setAttribute("aria-current", "page"); else link.removeAttribute("aria-current");
  }
  try {
    if (current === "explorer") await explorer(page, detail);
    else if (current === "requete") await editor(page, new URLSearchParams(search));
    else await dashboards(page, name === "partage" ? null : detail, name === "partage" ? detail : null);
  } catch (error) {
    page.replaceChildren(h("p", { class: "error" }, error.message));
  }
}

try {
  await open();
  document.getElementById("freshness").textContent = `Dernier match : ${manifest.last_match}. Tables exportées le ${manifest.exported_at}.${manifest.complete ? " Version locale complète, à ne pas publier." : ""}`;
  addEventListener("hashchange", () => { route().then(() => { scrollTo(0, 0); page.focus({ preventScroll: true }); }); });
  await route();
} catch (error) {
  page.replaceChildren(h("h1", {}, "La base n'a pas pu s'ouvrir"), h("p", { class: "error" }, error.message),
    h("p", { class: "muted" }, "Vérifie la connexion, puis recharge la page. Le moteur se télécharge une fois, depuis jsDelivr."));
}
