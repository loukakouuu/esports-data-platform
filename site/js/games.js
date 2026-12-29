// Les jeux du site. En ajouter un : une entrée ici, ses tables, ses images.

import { t } from "./i18n.js";

export const GAMES = {
  valorant: { nom: "Valorant", accent: "#ff4655", ouvert: true, resume: t("VCT, Masters, Champions et Game Changers : chaque match, chaque joueur, chaque manche.") },
  counterstrike: { nom: "Counter-Strike 2", accent: "#f0a13a" },
  dota2: { nom: "Dota 2", accent: "#c8402f" },
};

export const PAGES = [
  ["", t("Accueil")], ["tournois", t("Tournois")], ["equipes", t("Équipes")], ["joueurs", t("Joueurs")], ["comparer", t("Comparer")], ["agents", t("Méta")], ["predictions", t("Prédictions")], ["labo", t("Labo")],
];
