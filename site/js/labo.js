// Les trois outils du labo partagent une même barre.
import { h } from "./dom.js";
import { t } from "./i18n.js";
import { to } from "./state.js";

export const laboTabs = (current) => h("nav", { class: "chips", "aria-label": t("Labo") },
  [["dashboards", null, "Dashboards"], ["tables", "tables", "Tables"], ["sql", "sql", "SQL"]].map(([name, id, label]) =>
    h("a", { class: "chip", href: to("labo", id), "aria-current": name === current ? "page" : null }, label)));
