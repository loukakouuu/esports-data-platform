# Contexte du projet

Ce fichier porte le contexte d'une session à l'autre. À lire avant d'intervenir.

## Ce qu'est ce projet

Une chaîne de données sur l'esport professionnel, couvrant les trois métiers :
ingénierie (pipeline), analyse (modèles et exploration), science (prédiction).

**C'est un projet de portfolio, et l'objectif de carrière en découle.** Son
auteur est alternant data analyst en master EISI dev, et vise data scientist ou
data engineer. Chaque décision technique doit servir ce signal : la couche
engineering est celle qui manque le plus à son profil, c'est donc celle qui doit
être la plus soignée.

Il est également l'auteur d'[esport-manager](https://github.com/loukakouuu/esport-manager),
un jeu de gestion esport en Godot. **Les deux projets sont indépendants** — pas
de dépendance, pas de code partagé. Le rapprochement est narratif uniquement.

## Décisions déjà prises

Ne pas les rouvrir sans raison ; elles ont été arbitrées.

- **Un seul dépôt**, pas un par couche. Une chaîne complète raconte mieux qu'un
  empilement de notebooks.
- **Multi-jeux**, pas mono-discipline. Le noyau ne connaît qu'une interface de
  source ; ajouter un fournisseur ou une discipline ne change rien au reste.
- **Trois sources hétérogènes** (Liquipedia MediaWiki, OpenDota, BALLDONTLIE) choisies
  pour leurs différences — schémas, auth, quotas, fraîcheurs. Les réconcilier
  est l'intérêt technique du projet, pas un obstacle à contourner.
- **Valorant d'abord** (arbitré le 2026-11-11). Le multi-jeux reste l'architecture,
  mais l'effort va à Valorant, avec pour cible des analyses du niveau de vlr.gg
  et au-delà. Counter-Strike et Dota 2 restent en l'état.
- **Public depuis le premier commit.** L'historique fait partie de la
  démonstration : il doit rester propre et lisible.
- **Licence MIT.**

## Règles non négociables

- **Aucune récolte sur une source qui l'interdit.** HLTV répond 403 aux clients
  automatisés : pas de contournement, pas de faux user-agent, pas de scraping
  déguisé. Les instantanés manuels sont datés et signalés comme tels.
- **vlr.gg ne se collecte pas.** Son `robots.txt` n'interdit presque rien, mais
  ses conditions d'utilisation proscrivent « spider, robot, scraper » et « data
  mining » (vérifié le 2026-11-11). C'est une référence d'analyse, pas une source.
- **Liquipedia — collecte par l'API MediaWiki, à leur cadence** (décision de l'auteur,
  2026-12-28). Leurs conditions disent l'usage hors édition « not supported », sans
  l'interdire ; LiquipediaDB n'est ouverte qu'aux entreprises, l'auteur ne la demandera
  pas. S'arrêter s'ils bloquent. L'accès automatisé aux pages HTML hors API reste
  interdit. Ni images ni logos à y prendre.
  Respecter 1 req/2 s, et 1 req/30 s pour `action=parse`. Supporter gzip.
  Envoyer un `User-Agent` descriptif incluant un contact — un agent générique
  comme `python-requests` se fait bloquer. **Ce contact ne doit pas être en dur
  dans le dépôt** : il vit dans `.env` (`LIQUIPEDIA_USER_AGENT`). Attribuer en
  CC-BY-SA 3.0.
- **Aucune donnée personnelle** dans le dépôt, les README ou les commits.
  L'adresse de commit est `221532583+loukakouuu@users.noreply.github.com` —
  vérifier `git config user.email` avant de committer.
- **Aucune clé d'API committée.** Variables d'environnement, `.env` ignoré,
  `.env.example` documenté.
- **Pas de mention d'assistance IA** dans les messages de commit.

## Attentes de qualité

Le dépôt est une vitrine : du code jamais exécuté n'y a pas sa place.

- Toute ingestion est **incrémentale et idempotente** — la relancer ne duplique
  rien et reprend où elle s'est arrêtée.
- Les quotas se respectent par construction : backoff, cache, suivi d'état.
- Les tests de données comptent autant que les tests de code.
- La CI doit être verte.
- Le README reflète l'état réel, y compris ce qui n'est pas fait.

## Sources vérifiées le 2026-09-17

Testées en direct, inutile de refaire ces vérifications :

- **OpenDota** — `GET https://api.opendota.com/api/proMatches` répond 200 **sans
  aucune clé**, 100 matchs par page : `match_id`, `start_time`, ids et noms
  d'équipes, `leagueid`/`league_name`, `series_id`, scores, `radiant_win`.
  Pagination par curseur descendant (`less_than_match_id`) — idéale pour une
  ingestion incrémentale : on garde le plus petit `match_id` vu.
- **Liquipedia MediaWiki** — `GET https://liquipedia.net/counterstrike/api.php`
  répond 200 avec le `User-Agent`
  `esports-data-platform/0.1 (https://github.com/loukakouuu/esports-data-platform)`
  et `--compressed`. Renvoie un jeton `continue.cmcontinue` pour la pagination.
  Le contenu des pages est du **wikitexte à parser** — prévoir cet effort.
- **BALLDONTLIE** — **les matchs sont derrière le palier payant GOAT.** Vérifié
  dans la spécification OpenAPI le 2026-09-17 : `/cs/v1/matches`,
  `/cs/v1/match_maps` et toutes les statistiques l'exigent ; `rankings` et
  `team_map_pool` demandent le palier ALL-STAR. Une clé gratuite ne donne que
  `teams`, `players`, `tournaments` et `tournament_teams`. Sans clé, tout
  répond `401 Unauthorized` en texte brut, y compris les points d'accès
  gratuits. Pagination par jeton `cursor` entier rendu dans `meta.next_cursor`,
  `per_page` plafonné à 100, clé dans l'en-tête `Authorization`.
  **Ne pas replanifier cette source pour les matchs sans décider d'abord de payer.**
- **GRID Open Access** — demande déposée le 2026-09-17, réponse en attente.
  **Purement additif** : l'interface de source doit permettre de le brancher
  plus tard sans rien retoucher. Ne pas attendre cette réponse pour avancer.

## État actuel

Deux sources, trois flux, et une couche de transformation : la chaîne va du
réseau aux tables d'analyse.

- **Socle** : `uv`, ruff, mypy strict, pytest, CI GitHub Actions. Tout est vert.
- **Noyau** (`ingestion/core/`) : contrat de source, client HTTP cadencé et
  réessayant, entrepôt DuckDB, boucle incrémentale, tests de données.
- **Sources** : `opendota.py` (matchs Dota 2) et `liquipedia.py` (tournois
  Counter-Strike et Dota 2), plus `wikitext.py` pour le découpage MediaWiki.
- **Ligne de commande** : `esports-ingest run|state|check|sources`.

Un flux se nomme `fournisseur.discipline.ressource` — les trois comptent, sans
quoi les deux wikis Liquipedia se confondraient.

Le contrat de source a tenu l'épreuve d'une source qui ne lui ressemble pas.
Trois ajustements, aucun démenti :

- clés composites, un identifiant de page n'étant unique qu'au sein d'un wiki ;
- la discipline entre dans l'identité d'un flux ;
- l'agrégation d'un parcours reçoit la page, le jeton de continuation ne vivant
  pas dans les lignes.

Deux parcours coexistent désormais : `DescendingIdSource` (identifiant
décroissant, OpenDota) et `TokenScanSource` (balayage par jeton, Liquipedia).
Le lanceur, l'entrepôt et la ligne de commande ignorent la différence.

Vérifié en conditions réelles : 400 matchs et 250 tournois collectés, aucun
doublon, un rattrapage qui s'arrête après une page, un backfill qui reprend
sous la frontière, un balayage repris au jeton.

**Transformation** (`transform/`, dbt-duckdb) : staging qui renomme sans
interpréter, puis `marts.dim_tournament` et `marts.fct_match`. Les échelles de
tiers se rejoignent via la graine `tournament_tier`, et le test
`assert_tiers_tous_traduits` fait échouer le build si un tier apparaît sans
traduction. Deux tests génériques maison (`unique_combination`,
`accepted_range`) évitent la dépendance `dbt_utils`. `dbt build` rend 41 nœuds
au vert, et la suite pytest le rejoue sur un entrepôt bâti depuis les
instantanés — donc en CI, sans réseau.

Pistes suivantes, par intérêt décroissant :

1. **Rapprocher les tournois entre sources.** OpenDota et Liquipedia n'ont
   aucun identifiant commun ; seul le nom permettrait de les relier
   (`league_name` contre `tournament_name`). C'est le vrai chaînon manquant
   entre `fct_match` et `dim_tournament`, et un exercice de rapprochement
   approximatif honnête — avec un taux de correspondance mesuré, pas promis.
2. **Matchs Counter-Strike.** Ni BALLDONTLIE gratuit ni HLTV ne les donnent ;
   seule Liquipedia les porte, dans des pages de match à parser.
3. **Analyses puis prédiction**, une fois la matière assemblée.

## Ce que la collecte complète a appris (2026-09-19)

L'entrepôt local contient désormais **25 222 tournois** (19 525 Counter-Strike,
5 697 Dota 2 — les deux catégories épuisées) et **63 700 matchs** OpenDota,
remontant à mai 2024. Deux passes d'environ 45 minutes chacune.

Le passage à l'échelle a démenti trois choses qu'un échantillon de 250 lignes
laissait croire. Elles sont corrigées, mais le raisonnement vaut d'être gardé :

- **Un commentaire HTML pouvait casser le découpage des champs.** Une barre
  verticale commentée était prise pour un séparateur. 340 pages sur 25 000 en
  portaient la trace, jusque dans les dates. Les commentaires sont maintenant
  retirés avant tout découpage, celui qu'on a oublié de fermer compris.
- **Counter-Strike emploie aussi l'échelle numérique** : 858 pages classées en
  chiffres, héritage de la convention d'avant les lettres. La casse varie en
  prime (`C-Tier`, `C-tier`, `c-Tier`), d'où un rapprochement sur clé en
  minuscules. C'est le test `assert_tiers_tous_traduits` qui l'a signalé.
- **OpenDota refuse à ~47 requêtes/minute**, sous sa limite annoncée de 60. Le
  repli exponentiel repartait d'une seconde et abandonnait après seize ; un 429
  sans `Retry-After` part désormais de trente secondes. Vérifié en vrai : la
  reprise a attendu 31 s puis 62 s, et les 400 pages suivantes sont passées.

Trois tournois Liquipedia se terminent avant d'avoir commencé. C'est la source
qui se trompe : le brut le restitue, l'attente correspondante n'est qu'un
avertissement, et la dimension laisse la fin inconnue plutôt que d'en tirer une
durée négative.

Pour aller plus loin côté matchs, relancer un backfill OpenDota : chaque page
vaut 100 matchs et l'état reprend tout seul.

## Valorant (2026-11-11)

Trois flux, à lancer dans cet ordre : `liquipedia.valorant.tournaments`, puis
`.tournament_matches`, puis `.match_pages`.

- **Ligue chinoise : la feuille est dans la page du tournoi** (`{{Match}}`, `{{Map}}`,
  `{{PSI}}`), Riot ne servant pas ces matchs à Liquipedia. Flux
  `liquipedia.valorant.embedded_matches`, à lancer après `.match_pages` : deux requêtes
  pour 163 matchs. Titres reconstruits (`Match:ID <tableau> R01-M001`), équipes et
  joueurs traduits par la graine `liquipedia_alias`. Ni ADR, ni KAST, ni duels, ni
  manches, donc `rating_estimated`. Tout taux doit diviser par les seules manches où sa
  statistique est connue.
- **Ailleurs, le wikitexte d'un match ne contient pas ses scores.** Les pages de l'espace
  `Match:` (130) portent `{{ApiMap|matchid=…}}` : Liquipedia résout l'identifiant
  auprès de l'API de Riot au rendu. Sur 250 pages, 81 % passent par là et une
  seule carte avait son score en clair. Inutile de rechercher une voie wikitexte.
- **`action=parse` rend tout** : scores, mi-temps, veto, statistiques par joueur
  et par carte, manches une à une. Classes CSS `match-bm-*`, instant exact dans
  `data-timestamp`. Limite : **1 requête / 30 s**.
- **`prop=links&plnamespace=130`** sur une page de tournoi donne ses pages de
  match : lien tournoi ↔ match exact, par identifiant. Avec le générateur de
  catégorie, 50 tournois par appel ; épuiser `plcontinue` avant d'avancer.
- **Volumes** : 8 103 tournois, 95 765 matchs désignés (la catégorie `Matches`
  n'en annonce que 21 565 — ne pas s'y fier). S-Tier 2 263 matchs (19 h),
  A-Tier 4 598 (39 h), B-Tier 21 570 (183 h), C-Tier 64 332 (545 h).
- **Plafond par défaut : niveau A** (`MAX_RANK = 2` dans `liquipedia_matches.py`).
  Le relever est un choix de périmètre à discuter, pas un réglage.
- La page rendue est stockée compressée (`html_gz`, ~7 ko) : un changement de
  parseur se rejoue depuis l'entrepôt. **Aucune commande de relecture n'existe
  encore** — à écrire le jour où le parseur change.
- DuckDB n'admet qu'un processus écrivain : pendant une collecte de matchs, ni
  `dbt build` ni une autre collecte ne peuvent ouvrir l'entrepôt. La ligne de
  commande le dit. Interrompre la collecte ne perd au plus que quatre pages.
- La forme rendue des pages de match est propre à chaque wiki : seul Valorant
  est branché et éprouvé.

Suite prévue : les analyses (joueurs, agents, cartes, veto, manches, puis
classement des équipes et prédiction avec backtest, faits depuis). Les tables `marts.fct_*`
existent ; aucun notebook n'est écrit.

## GRID et le bilan 2026 (2026-12-28)

Riot Games Open Access, servi par GRID : clé gratuite dans `.env`
(`GRID_API_KEY`). Deux flux, `grid.valorant.series` puis `.series_states`.

- **Complément de Liquipedia, pas remplaçant.** GRID a les armes, les survivants
  et la ligue chinoise ; il n'a ni la première mort, ni ACS, ni KAST, ni VCT
  Pacific Stage 1, ni l'Esports World Cup 2026.
- **Quotas mesurés** : 20 requêtes/min pour la liste, 6/min pour les états. Le
  refus arrive en 200, erreur `ENHANCE_YOUR_CALM` dans le corps.
- **Le fil des événements est refusé (403)** : ni ordre des morts, ni tirs manqués.
- **L'identité d'un joueur n'est sûre par aucun champ.** Deux identifiants pour
  une personne, un identifiant pour deux (DeLb et f4ngeer, jowa et Deryeon). La
  graine `grid_player_identity` arbitre ; deux tests signalent tout cas nouveau.
- **Un sixième joueur fantôme** apparaît parfois, toujours vivant : écarté en staging.
- Recoupement : kills et morts identiques entre les deux sources pour les 59
  joueurs appariés à Santiago, comme à Londres.
- **Aucune réponse brute de GRID dans le dépôt**, tests compris : ses conditions
  de redistribution ne sont pas publiées.

Le bilan se régénère par `analysis/valorant_season.py --season 2026`.

## Le site (2026-12-28)

Refondu le même jour : choix du jeu, puis accueil, sans barre latérale. Adresses
`#/valorant/<page>/<fiche>?filtres`, une page par fichier dans `site/js/pages/`.
L'état (année, circuit, filtres) ne vit que dans l'adresse (`state.js`). Thème
sombre seulement. Ajouter un jeu : `games.js`.

- **Images** : `analysis/fetch_images.py` écrit `site/img/`. Assets Riot par
  valorant-api.com, avec la mention « Legal Jibber Jabber » au pied de page ;
  logos de GRID (`logoUrl`, demandé par l'auteur le 2026-12-28), Commons en
  secours. Ce sont des marques : provenance dans `#/credits`, blason dessiné sinon.
- **Seule 2026 est montrée** (décision de l'auteur) : aucun choix d'année, la
  saison est la plus récente du circuit principal.
- **Région** : celle de l'équipe, tous tournois confondus, par la graine
  `valorant_team` (région, abréviation, identifiant GRID). Une équipe absente fait
  échouer `assert_equipes_toutes_situees`. Depuis le 2026-12-28, tous
  les matchs publiés viennent de Liquipedia, ligue chinoise comprise : GRID ne sert plus
  qu'aux totaux d'armes et de multi-kills. Contrôle croisé : 143 scores sur 143.
- **« Plummet » est Summit** : le nom de code qu'emploie GRID jusqu'au 19 juillet
  2026, vérifié sur cinq cartes communes. Traduit en staging.
- **Rating** maison dans `fct_player_map`, formule au README. Ne jamais le
  présenter comme celui de vlr.gg.
- **Affiche d'un tournoi** : `tournament.js` déduit phases, côtés et podium du code
  des pages de match (`CHAMP26GrA 0003`, `… R02-M001`) et des défaites subies.
- **Deux langues** : le français dans le code, passé par `t(...)`, l'anglais dans
  `en.js`, la phrase française servant de clé. Un texte sans traduction ou une
  traduction orpheline fait échouer `site.test.mjs`. Restent en français : les
  descriptions de tables et les colonnes SQL du Labo.
- **Photos de joueurs : pas de source.** GRID refuse `imageUrl` à notre clé
  (« Requester forbidden ») et ses `roles` sont vides ; Commons n'a presque que
  d'anciens joueurs ; Liquipedia est exclue (vérifié le 2026-12-28). Le rôle
  affiché vient des agents joués (`roleSql`).
- **Mort en dernier : introuvable.** Ni les pages Liquipedia ni l'état GRID (schéma
  relu le 2026-12-28) ne datent les morts. L'indicateur proche est `last_standing`,
  affiché « Dernier en vie » : seul de son équipe encore debout en fin de manche.
- **Deux périmètres de joueurs** : GRID n'a ni l'EWC, ni ses qualifications, ni
  Pacific Stage 1. marteen : 1 581 manches chez Liquipedia, 1 269 chez GRID. La vue
  « Multi-kills et survie » affiche les deux ; son Rating est celui de la saison.
- **MVP** : meilleur Rating, avec au moins la moitié des manches du plus présent.
- **3K, 4K, aces** : comptés dans `agg_player_survival` à l'export, en totaux de
  saison seulement, comme tout le détail GRID.
- **Gains, points, qualifications** : aucune source collectée ne les donne. Graine
  manuelle `valorant_award` (adresse et date par ligne), exportée en `dim_award` ;
  places calculées par `standings` et `finalTable` (`tournament.js`). Une place à
  l'EWC partagée de 5e à 8e vaut 200 points de club. À chaque nouveau tournoi,
  compléter la graine, sinon `test_site.py` échoue.
- **GRID connaît l'EWC 2026 et Pacific Stage 1, mais n'en sert aucun match** à notre
  clé (revérifié le 2026-12-28 par identifiant de tournoi) : scores et feuilles de
  match viennent de Liquipedia, armes et multi-kills manquent.
- **Me comparer** (`compare.js`, `pages/compare.js`, 2026-12-29) : saisie manuelle, gardée
  dans localStorage, jamais dans l'adresse. Riot n'accorde pour Valorant que des clés de
  production, sur prototype ; montrer un compte exige la connexion Riot (RSO) et l'accord
  du joueur, donc un serveur. Tracker Network n'a pas d'API Valorant publique connue.
  Riot interdit de remplacer son classement : comparer statistique par statistique, ne
  jamais donner de niveau ni d'Elo au joueur.
- **Import d'un compte** (`account.js`, 2026-12-29) : API non officielle de HenrikDev, choix
  de l'auteur, sa demande à Riot étant restée sans réponse. Appel direct du navigateur
  (CORS ouvert), clé de chaque visiteur en `sessionStorage`, envoyée en en-tête. Aucune clé
  du projet dans le site. Leurs règles : accord du joueur, pas de gros projet d'analyse ;
  ne rien collecter dans l'entrepôt par cette voie. Classées seulement : demandées, puis
  revérifiées partie par partie (`isRanked`). La profondeur de l'historique n'est pas
  documentée (dix-sept mois sur un vrai compte, le 2026-12-29) : la lecture s'arrête à une
  page sans rien de neuf. Les actes arrivent en `e11a6`, que le jeu nomme V26, acte VI. KAST et premiers duels sont recalculés
  du fil des kills (échange : trois secondes).
- **Menu** : huit onglets. Agents, cartes et armes partagent « Méta » ; la liste des
  matchs existe toujours, sans onglet (demande de l'auteur).
- **Publication** : `.github/stamp_site.py` ajoute la version à chaque adresse de
  code. Sans lui, le cache de Pages (dix minutes) mêle ancien code et tables neuves.
- **Prédiction : permise, paris interdits** (FAQ de GRID, règles développeur de
  Riot, lues le 2026-12-28). La mention figure en tête de la page, à garder.
  `analysis/valorant_prediction.py` lit `site/data` et écrit
  `site/data/prediction.json`, hors du manifeste : **le relancer après chaque
  export public**, sinon `test_prediction.py` échoue.
- **Le modèle publié est un Elo par joueur** (décision de l'auteur, 2026-12-29), nourri du
  S-Tier 2024 et 2025 : 59,4 % des vainqueurs sur les 719 matchs de 2026, perte
  logarithmique 0,669 contre 0,680 pour l'ancien Elo d'équipe. Réglé sur 2025, mesuré sur
  2026. Le gain vient surtout de l'historique et du début de saison ; l'avantage des
  joueurs sur les équipes n'est pas prouvé. Les matchs de 2026 ont été vus : un nouvel
  essai se départage sur 2027. Carte, forme, Rating et région ont été écartés sur 2026
  seul ; la région est la première piste à reprendre.
- **Seule la dernière saison sort de l'export**, sauf `fct_lineup`, qui sert à la
  prédiction depuis 2024. Une équipe disparue n'a donc pas besoin d'être dans la graine
  `valorant_team`, mais une abréviation nouvelle doit entrer dans `liquipedia_alias`.
- **Matchs en une carte** (EWC 2025) : Liquipedia affiche les manches dans l'en-tête à la
  place des cartes. Traduit dans `stg_liquipedia__matches`.
- **Avant l'été 2024, aucune ligue n'a de page de match** : tout est dans la page du
  tournoi, comme en Chine. `embedded_matches` les lit, 451 matchs en quelques requêtes.
- **Recherche** : `words.js` (purs calculs), `lexicon.js` (les noms),
  `conditions.js` (nom vers SQL, rejoué en CI).

`site/`, sans bundler ni dépendance installée : DuckDB-WASM 1.32.0 depuis
jsDelivr, tout le reste en modules écrits à la main.

- **Deux exports.** `site/data` est versionné et publiable ; `site/data-local`
  est ignoré par git et contient le détail GRID. `tests/test_site.py` échoue si
  une colonne plus fine que joueur et saison entre dans la version publique.
- **Relancer `analysis/export_site.py` après chaque `dbt build`** : le site ne
  lit pas l'entrepôt.
- Toute requête de `site/js/presets.js` est rejouée en CI sur les tables publiées.
- L'accès externe est coupé après le chargement (`enable_external_access`,
  `lock_configuration`) : json et icu ne peuvent plus se charger.
- Rien ne passe par `innerHTML` : titres partagés et pseudos sont du texte.
- `site.yml` publie sur GitHub Pages à chaque poussée qui touche `site/` :
  <https://loukakouuu.github.io/esports-data-platform/>.

## Ce que l'environnement a appris

- **Windows, PowerShell.** Python 3.12.10 et uv 0.12.15 installés.
- **Encodage** : la sortie standard est en cp1252. Un script qui affiche `→` ou
  `✓` lève `UnicodeEncodeError` ; la ligne de commande s'en tient à l'ASCII pour
  ses marqueurs. Toujours passer `encoding="utf-8"` en lisant ou écrivant un
  fichier.
- **`pytz` est une dépendance réelle** : sans elle, DuckDB échoue à rendre un
  `TIMESTAMPTZ` en `datetime` Python.
- **Liquipedia : `rvsection=0` change tout.** `action=query&prop=revisions` avec
  `rvsection=0` ne rapporte que la section d'en-tête — celle qui porte
  l'infobox — et accepte 50 titres par requête : 1,5 ko au lieu de 123 ko,
  mesuré sur des pages réelles. `action=parse` donnerait un texte mieux découpé
  mais reste limité à une requête toutes les 30 s, inutilisable à cette échelle.
  Catégorie `Tournaments` : 19 561 pages côté counterstrike, 5 694 côté dota2,
  `cmlimit=500` accepté, des brouillons d'utilisateurs à écarter par
  `cmnamespace=0`. Les deux wikis partagent le même modèle `Infobox league`.
- **MediaWiki répond 200 même quand il refuse** : l'erreur est dans le corps,
  sous la clé `error`. Un code HTTP ne suffit pas à valider une réponse.
- **Lier un paramètre coûte environ 1 ms** sur cette machine (mesuré identique
  sur DuckDB 1.1, 1.3, 1.4 et 1.5 — ce n'est pas une régression). Une page de
  100 matchs met donc ~2 s à s'écrire, contre 7 ms en SQL littéral. Le code
  garde l'écriture paramétrée, qui est la bonne : ni injection, ni quoting à la
  main. Si le volume devient gênant, la sortie est le passage par Arrow, pas la
  construction de SQL à la ficelle.
