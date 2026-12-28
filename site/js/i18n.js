// Deux langues. Le français s'écrit dans le code ; l'anglais vient de en.js.
//
// t("Joueurs") et t`${n} manches` cherchent leur traduction : la clé est la phrase
// française, chaque valeur y devenant {0}, {1}… La langue se choisit une fois, au
// chargement : en changer recharge la page, et l'adresse garde les filtres.

import { ENGLISH } from "./en.js";

const KEY = "esports-data.langue";

function choose() {
  // Hors navigateur, les tests lisent le français.
  if (typeof document === "undefined") return "fr";
  let kept = null;
  try { kept = localStorage.getItem(KEY); } catch { /* stockage refusé : la langue du navigateur suffit */ }
  return kept ?? (navigator.language?.startsWith("fr") ? "fr" : "en");
}

export const lang = choose();
export const locale = lang === "en" ? "en-GB" : "fr-FR";

export function speak(next) {
  try { localStorage.setItem(KEY, next); } catch { return; }
  location.reload();
}

const fill = (text, values) => text.replace(/\{(\d+)\}/g, (_, index) => values[index]);
export function t(text, ...values) {
  const key = typeof text === "string" ? text : text.reduce((left, right, index) => `${left}{${index - 1}}${right}`);
  return fill(lang === "en" && Object.hasOwn(ENGLISH, key) ? ENGLISH[key] : key, values);
}

const RANKS = new Intl.PluralRules("en", { type: "ordinal" });
export const ordinal = (n) => lang === "en" ? `${n}${{ one: "st", two: "nd", few: "rd" }[RANKS.select(n)] ?? "th"}` : `${n}${n === 1 ? "ᵉʳ" : "ᵉ"}`;
