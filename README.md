# Esports Data Platform

> Chaîne de données complète sur l'esport professionnel — de l'ingestion
> multi-sources jusqu'à la modélisation prédictive.

**🚧 Projet en construction.** Ce README décrit la cible ; l'état réel est suivi
dans [Avancement](#avancement).

---

## L'idée

L'esport publie beaucoup de données, mais éclatées : chaque discipline a ses
sources, ses formats, ses conventions, et aucune ne parle à l'autre. Ce projet
les réconcilie dans un modèle commun, puis s'en sert pour analyser et prédire.

Trois couches, une seule chaîne :

| Couche | Contenu |
|---|---|
| **Ingestion** | Collecte incrémentale multi-sources, sous contrainte de quota |
| **Transformation** | Normalisation vers un modèle commun inter-disciplines |
| **Analyse & modélisation** | Exploration du circuit, puis prédiction de résultats |

## Les sources

Trois sources de natures volontairement différentes — schémas, authentification,
quotas et fraîcheurs distincts. Les réconcilier est le cœur du travail.

| Source | Couverture | Contraintes |
|---|---|---|
| [Liquipedia (API MediaWiki)](https://liquipedia.net/api-terms-of-use) | Tous titres | usage hors édition du wiki non pris en charge (voir plus bas) · CC-BY-SA 3.0 · 1 req/2 s (30 s pour `action=parse`) · `User-Agent` identifiant avec contact · gzip requis |
| [OpenDota](https://www.opendota.com/api-keys) | Dota 2 | 50 000 appels/mois · 60 req/min |
| [BALLDONTLIE](https://cs.balldontlie.io/) | Counter-Strike 2 | Clé requise · **matchs réservés au palier payant** · [spécification OpenAPI](https://www.balldontlie.io/openapi/cs.yml) |

**[GRID](https://grid.gg/riot-open-access/) s'y est ajoutée** pour Valorant, par
l'offre gratuite Riot Games Open Access : GraphQL, clé sur inscription, vingt
listes et six états de rencontre par minute. Elle seule donne l'arme de chaque
kill et les survivants de chaque manche. Aucune réponse de GRID n'est versée au
dépôt : ses conditions de redistribution ne sont pas publiées. Le bilan et le
site n'en donnent que des totaux par joueur.

Les trois se ressemblent si peu que le noyau ne peut pas les supposer
semblables : JSON contre wikitexte, identifiant décroissant contre jeton de
continuation, sans clé contre clé obligatoire. C'est voulu.

Sur BALLDONTLIE, la [spécification](https://www.balldontlie.io/openapi/cs.yml)
réserve `/cs/v1/matches` au palier GOAT. Une clé gratuite ne donne que du
référentiel — équipes, joueurs, tournois — et aucun match. Une dépendance
payante se défendrait mal dans un projet qu'on doit pouvoir cloner et lancer :
l'effort est donc allé à Liquipedia, qui couvre les deux disciplines sans clé.

### Valorant, la discipline prioritaire

Le projet vise désormais d'abord Valorant, avec une ambition : des analyses du
niveau de [vlr.gg](https://www.vlr.gg), et au-delà.

vlr.gg lui-même n'est pas une source. Son `robots.txt` est permissif, mais ses
conditions d'utilisation interdisent en toutes lettres « spider, robot,
scraper » et « data mining » : on ne le collecte pas.

La matière vient de Liquipedia, et il a fallu la chercher. Le wikitexte d'un
match Valorant ne contient pas ses scores — seulement un identifiant de partie,
que le wiki résout auprès de l'API de Riot au moment d'afficher. Mesuré sur 250
pages : une seule carte portait son score en clair. Tout l'intérêt d'un match
n'existe que dans la page **rendue**, et là il est entier : score par carte et
par mi-temps, veto, statistiques par joueur (ACS, K/D/A, KAST, ADR, tirs à la
tête, premiers kills, agent), et le déroulé manche par manche.

Le rendu passe par `action=parse`, limité à **une requête toutes les trente
secondes**. Les tournois désignent 95 765 matchs : tout lire prendrait
trente-trois jours. La collecte suit donc un ordre — tournois majeurs d'abord,
récents en tête — et s'arrête par défaut au niveau A : 6 861 matchs,
cinquante-huit heures, reprise gratuite à chaque interruption.

Chaque page rendue est conservée, réduite de 370 ko à une dizaine une fois
compressée, à côté du document qu'on en tire. Si le parseur doit un jour lire
autre chose, il relira l'entrepôt, pas le wiki.

### Ce que ce projet ne fait pas

**Aucune récolte sur des sources qui l'interdisent.** HLTV répond 403 à tout
client automatisé : il n'y a donc pas de collecte automatisable, et la
contourner reviendrait à mentir sur ce que fait le code. Les instantanés HLTV
éventuellement versés au dépôt sont collectés manuellement, datés et
explicitement signalés comme tels.

L'accès à Liquipedia respecte ses limites techniques : requêtes cadencées,
`User-Agent` identifiant, attribution CC-BY-SA. Mais ses conditions, relues le
28 décembre 2026, ne prennent pas en charge l'usage de l'API MediaWiki hors édition du
wiki, sans l'interdire ; l'API structurée, LiquipediaDB, n'est ouverte qu'aux
entreprises. La collecte reste donc réduite au nécessaire et s'arrêterait au premier
refus. L'accès automatisé aux pages HTML, lui, est interdit : il n'y en a pas.

## Le site

**En ligne : <https://loukakouuu.github.io/esports-data-platform/>**

[`site/`](site/) ouvre les tables Valorant dans le navigateur, sans serveur :
DuckDB y tourne en WebAssembly, sur un peu plus de 1 Mo de fichiers Parquet.

On choisit un jeu, puis on arrive sur son accueil : derniers matchs, vainqueurs,
meilleurs joueurs, équipes, agents et cartes. Seul Valorant est ouvert ;
Counter-Strike et Dota 2 sont annoncés, sans page derrière.

- **Joueurs, équipes, agents, cartes, armes, matchs** : des listes à filtrer
  par région (Americas, EMEA, Pacific, China, Game Changers) et par tournoi, et
  une fiche par match, joueur, équipe et carte : compositions, agents, meilleurs
  joueurs et équipes. Les filtres vivent dans l'adresse : un lien copié rouvre la
  même vue.
- **Tournois** : l'affiche de chaque compétition, poules et tableaux compris,
  reconstruite à partir des seuls matchs. La saison se lit dans l'ordre, les
  rendez-vous internationaux en grand.
- **Classement final** de chaque tournoi : la place, les gains, les points VCT et le
  total de la saison, les qualifications. Les places se calculent sur les matchs ; ce
  qu'elles rapportent vient d'un relevé manuel sourcé et daté,
  [`valorant_award.csv`](transform/seeds/valorant_award.csv). Deux tests le tiennent :
  les gains font la dotation annoncée, et le total de points redonne exactement les
  équipes présentes à Santiago, Londres et Shanghai. Aucune dotation n'a été trouvée
  pour les Kickoff, les Stage 1 et les qualifications de l'Esports World Cup.
- **Phase suisse** des Masters : chaque tour, les affrontements par bilan, puis les
  équipes qualifiées et éliminées. Chaque poule déplie ses matchs, cartes comprises.
- **MVP** d'une carte, d'un match et d'un tournoi : le meilleur Rating du projet,
  parmi ceux qui ont joué au moins la moitié des manches. Pas un trophée officiel.
- **Multi-kills et survie** : 3K, 4K, aces et manches finies « dernier en vie », en
  totaux de saison d'après GRID. Aucune source ne donne l'ordre des morts : qui
  meurt le dernier de son équipe ne se mesure donc pas.
- **Deux langues**, français et anglais. Les noms de colonnes et les descriptions
  de tables du Labo restent en français.
- **Rôle des joueurs** : celui des agents qu'ils jouent sur plus de la moitié de
  leurs cartes, sinon « Polyvalent ». Pas de photo : aucune source ouverte au
  projet n'en donne pour les joueurs en activité.
- **Recherche** (`Ctrl+K`, et dans chaque liste) : fautes de frappe et
  abréviations admises, plusieurs noms à la fois. « marteen vandal » donne les
  kills de marteen au Vandal.
- **Prédictions** : la probabilité pour deux équipes choisies, le classement de
  force avec le dernier cinq aligné, et la qualité mesurée du modèle à côté. Aucun
  usage pour des paris.
- **Me comparer** : tes statistiques Valorant face à celles d'un pro, sur l'agent et la
  carte voulus, avec la médiane des pros et ceux dont le profil est le plus proche.
  Elles se recopient à la main ou s'importent des parties classées du
  compte, 30, 100 ou tout l'historique disponible, à filtrer par année ou par acte. L'import
  passe par l'[API non officielle de HenrikDev](https://github.com/Henrik-3/unofficial-valorant-api),
  que Riot n'approuve pas : chacun y met sa propre clé, gardée le temps de l'onglet, pour
  son compte ou avec l'accord de son propriétaire. La connexion officielle par Riot n'est
  pas faite : elle demande une clé de production, accordée sur dossier, et un serveur.
- **Labo** : six dashboards à copier ou à recomposer, partageables par un lien qui
  les contient en entier ; les tables, avec tri et recherche ; du SQL, son
  graphique et son export CSV. `$annee`, `$competition`, `$equipe`, `$carte`,
  `$agent`, `$joueur` ou `$manches_min` dans une requête devient un filtre.

Le site ne montre que la saison 2026. Les matchs S-Tier de 2024 et 2025 sont collectés
aussi, et ne servent qu'à la prédiction.

**Le Rating est celui de ce projet**, pas celui de vlr.gg, dont la formule n'est
pas publiée. 1,00 est le joueur moyen du circuit sur la saison. Il pondère, chacun
rapporté à la moyenne, les kills par manche (0,35), les manches sans mourir (0,15),
l'ADR (0,20) et le KAST (0,30), puis ajoute la moitié du solde des duels
d'ouverture par manche. Il se calcule par carte, dans
[`fct_player_map`](transform/models/marts/fct_player_map.sql).

**Dans la ligue chinoise, le Rating est estimé**, et marqué « ≈ ». Liquipedia n'y
relève ni dégâts, ni KAST, ni duels d'ouverture. Une régression linéaire sur les
kills, les morts, les assistances et l'ACS en tient lieu : apprise sur les 60 % les
plus anciennes des feuilles complètes de 2026, elle s'écarte sur les suivantes de 0,05
par carte et de 0,01 sur une saison (R² de 0,95 et 0,96). Un test dbt échoue si
l'erreur grandit. Les autres taux ne s'affichent que s'ils couvrent au moins la moitié
des manches du joueur.

### Ce que vaut la prédiction

Le modèle publié est un Elo dont l'unité est le joueur. Chacun porte son niveau et
l'emporte quand il change d'équipe ; une équipe vaut la moyenne des joueurs qu'elle
aligne. [`valorant_prediction.py`](analysis/valorant_prediction.py) parcourt dans l'ordre
les 1 728 matchs du circuit principal depuis 2024 et prédit chacun avant d'en apprendre
le résultat. Les réglages se choisissent sur les 575 matchs de 2025 ; la qualité se
mesure sur les 719 de 2026.

| Modèle | Vainqueurs trouvés | Perte logarithmique | Brier | Gain en 2025 | Gain en 2026 |
|---|---|---|---|---|---|
| Pile ou face | 50,0 % | 0,693 | 0,250 | | |
| Elo par équipe, saison seule : l'ancien modèle | 57,0 % | 0,680 | 0,244 | | |
| Elo par équipe, avec l'historique | 59,5 % | 0,677 | 0,242 | +0,0206 ± 0,0074 | +0,0030 ± 0,0075 |
| **Elo par joueur, avec l'historique, publié** | **59,4 %** | **0,669** | **0,238** | +0,0198 ± 0,0078 | +0,0116 ± 0,0073 |

Le gain est la perte logarithmique gagnée sur l'ancien modèle, ± une erreur type.

- **L'historique est ce qui compte le plus.** Il aide surtout en début de saison : tant
  qu'une équipe a joué moins de cinq matchs, le modèle passe de 55,4 à 59,4 % de
  vainqueurs trouvés (187 matchs). Ensuite, son avance ne se distingue plus du hasard.
- **Suivre les joueurs plutôt que les équipes** ne change rien en 2025
  (−0,0007 ± 0,0037) et aide en 2026 (+0,0086 ± 0,0044) : c'est probable, pas prouvé. Le
  choix tient aussi au fond, une équipe pouvant changer de cinq d'une saison à l'autre.
- **La règle a changé avec le modèle.** L'ancienne demandait un gain avant puis après le
  1er juillet 2026 ; le modèle par joueur n'aurait pas passé la seconde moitié. Régler sur
  2025 et mesurer sur 2026 entier est un protocole plus propre, mais il a été adopté en
  connaissant ce résultat, et les matchs de 2026 avaient déjà jugé l'ancien modèle. La
  vraie confirmation viendra de la saison 2027.
- **Il est trop sûr de lui** avec les grands favoris : au-delà de 70 %, il annonce 76 % et
  observe 68 %. Entre 50 et 55 %, autant tirer à pile ou face.

Le modèle ignore le format du match, les cartes choisies et les statistiques
individuelles : tous les joueurs d'une équipe gagnent les mêmes points. Force par carte,
forme récente, Rating et région avaient été essayés sur 2026 seul, sans gain confirmé.
**Aucun usage pour des paris** : les conditions de Riot Games et de GRID l'interdisent.

```bash
uv run python analysis/fetch_images.py           # site/img : agents, cartes, armes, logos
uv run python analysis/export_site.py            # site/data : la version publiable
uv run python analysis/export_site.py --complet  # site/data-local : tout, hors dépôt
uv run python analysis/valorant_prediction.py    # site/data/prediction.json, après l'export
python -m http.server 8137 --bind 127.0.0.1 --directory site
```

Puis ouvrir <http://localhost:8137>. En local, l'export complet passe devant
s'il existe. Une fois les tables lues, le moteur ferme tout accès aux fichiers et
au réseau : la requête d'un lien reçu ne peut rien aller chercher. Revers de la
médaille, les fonctions JSON et de fuseau horaire, qui se chargent à la demande,
n'y sont pas disponibles.

Les données sont un instantané : elles changent quand on relance l'export. Les
matchs de la ligue chinoise n'ont pas de page à eux chez Liquipedia ; leurs 163 feuilles,
saisies dans les pages de tournoi, donnent agents, kills, morts, assistances, ACS, veto
et camps, mais ni manche par manche ni clutchs. Comparées à GRID sur 3 679 feuilles,
elles concordent à 98 % sur les kills et les morts, et les 143 scores sont identiques.
Le moteur vient de jsDelivr au premier chargement.

**Images.** Agents, cartes et armes appartiennent à Riot Games et sont employés
selon sa politique « Legal Jibber Jabber », sans but commercial. Les logos
viennent de GRID et, pour une équipe qui y manque, de Wikimedia Commons. Ils
restent les marques de leurs équipes et ne servent qu'à les désigner ; la page des
crédits dit d'où vient chacun. Une équipe sans logo porte un blason à ses
initiales. Les polices Barlow sont sous licence OFL.

> Esports Data was created under Riot Games' "Legal Jibber Jabber" policy using
> assets owned by Riot Games. Riot Games does not endorse or sponsor this project.

## Architecture

```
ingestion/
  core/             Noyau : contrat de source, HTTP cadencé, entrepôt, boucle
  sources/          Une implémentation par source, derrière ce contrat
    wikitext.py     Découpage des modèles MediaWiki, testable à part
  cli.py            Ligne de commande esports-ingest
transform/          Modèles dbt : brut → normalisé → tables d'analyse
  models/staging/   Renommage et typage, sans interprétation
  models/marts/     Dimensions et faits, communs aux disciplines
  seeds/            Correspondances assumées, versionnées et discutables
analysis/           Bilans, prédiction et son backtest, export et images du site
site/               Le site : pages par jeu, recherche, dashboards et SQL dans le navigateur
warehouse/          Entrepôt DuckDB (hors dépôt)
tests/              Tests de code et tests de données
```

Le noyau ne connaît qu'une interface de source. Ajouter une discipline ou un
fournisseur ne doit rien changer au reste — même principe que l'abstraction par
discipline d'[esport-manager](https://github.com/loukakouuu/esport-manager).

### Comment la collecte reprend son travail

Deux façons de parcourir une source, selon ce qu'elle offre.

**Quand les identifiants sont ordonnés** — OpenDota rend ses matchs du plus
récent au plus ancien — le flux garde deux bornes : le **sommet** de ce qui est
connu, et la **frontière** sous laquelle il reste à creuser. Entre les deux,
l'intervalle a été parcouru de façon contiguë. `catchup` repart du sommet et
s'arrête dès qu'il retrouve du connu : le quota ne sert qu'à collecter ce qui
manque. `backfill` reprend sous la frontière pour descendre dans l'historique.

**Quand il n'y a pas d'ordre exploitable** — Liquipedia liste ses tournois par
ordre alphabétique, une nouveauté peut apparaître n'importe où — il n'y a pas
de « au-dessus du connu » à retrouver. Le flux balaie tout, et ne retient que
le jeton de continuation. `catchup` recommence le balayage, seul moyen de voir
ce qui a changé ; `backfill` poursuit celui en cours.

Dans les deux cas, chaque page est écrite avec l'état correspondant dans une
seule transaction : une coupure — quota, réseau, Ctrl-C — ne coûte au plus
qu'une page. Et comme l'écriture se fait par clé primaire, relancer une
ingestion ne duplique rien.

### Ce que la transformation réconcilie

Counter-Strike classe ses tournois en `S-Tier`, Dota 2 en `1`. Les deux échelles
disent la même chose et ne se rencontrent jamais. Une graine versionnée —
[`tournament_tier.csv`](transform/seeds/tournament_tier.csv) — les ramène à un
rang commun, et rend possible une question qui ne l'était pas sur le brut :

```sql
select tier_rank, count(*), median(prize_pool_usd)
from marts.dim_tournament
group by tier_rank;   -- les deux disciplines dans la même colonne
```

Sur les 25 222 tournois collectés :

| Rang | Tournois | Dotation médiane |
|---|---|---|
| 1 — Premier | 2 176 | 250 000 $ |
| 2 — Majeur | 1 777 | 50 000 $ |
| 3 — Intermédiaire | 4 684 | 15 000 $ |
| 4 — Mineur | 16 535 | 2 000 $ |

Cette correspondance est **une décision, pas une donnée**. Elle vit donc dans un
fichier qu'on peut discuter ligne à ligne, plutôt que dans du SQL enfoui au
milieu d'un modèle. Et un test refuse le silence : si Liquipedia ajoute demain
un tier que la graine ignore, le build échoue, au lieu de laisser les tournois
concernés glisser hors des analyses avec un rang nul.

Ce test a déjà servi. La première hypothèse — lettres chez Counter-Strike,
chiffres chez Dota 2 — tenait sur un échantillon de 250 pages ; la collecte
complète l'a défaite, en révélant 858 pages Counter-Strike classées en chiffres,
héritées d'une convention antérieure. Le build est devenu rouge, ce qui était
exactement son travail.

## Mise en route

Prérequis : Python 3.12 et [uv](https://docs.astral.sh/uv/).

```bash
uv sync
cp .env.example .env     # aucune clé n'est nécessaire pour OpenDota
```

```bash
uv run esports-ingest sources                                    # flux disponibles
uv run esports-ingest run opendota.dota2.pro_matches --pages 5   # collecter
uv run esports-ingest run liquipedia.counterstrike.tournaments --pages 5
uv run esports-ingest run liquipedia.valorant.tournaments --pages 200
uv run esports-ingest run liquipedia.valorant.tournament_matches --pages 200
uv run esports-ingest run liquipedia.valorant.match_pages --pages 30   # 4 matchs par page, 2 min
uv run esports-ingest run liquipedia.valorant.embedded_matches   # ensuite : ceux qui n'ont pas de page
uv run esports-ingest run opendota.dota2.pro_matches --mode backfill --pages 20
uv run esports-ingest run grid.valorant.series --pages 60           # clé GRID requise
uv run esports-ingest run grid.valorant.series_states --pages 220   # 3 matchs par page, 30 s
uv run esports-ingest state                                      # où en est la collecte
uv run esports-ingest check                                      # vérifier les données
```

Puis la transformation, depuis `transform/` :

```bash
uv run dbt build      # graine, modèles et tests de données d'un seul coup
uv run dbt docs serve # le graphe de dépendances, si le cœur vous en dit
```

Et le bilan d'une saison Valorant, depuis la racine :

```bash
uv run python analysis/valorant_season.py --season 2026   # écrit analysis/valorant_2026.md
```

L'entrepôt atterrit dans `warehouse/esports.duckdb` :

| Table | Contenu |
|---|---|
| `raw.opendota_pro_matches` | Matchs professionnels Dota 2 |
| `raw.liquipedia_tournaments` | Tournois Counter-Strike, Dota 2 et Valorant, une ligne par page de wiki |
| `staging.stg_*` | Brut renommé et typé, sans interprétation |
| `marts.dim_tournament` | Un tournoi par ligne, toutes disciplines, tier ramené à un rang commun |
| `raw.liquipedia_tournament_matches` | Pour chaque tournoi Valorant, les pages de match qu'il désigne |
| `raw.liquipedia_match_pages` | Pages de match rendues : document extrait et page compressée |
| `raw.liquipedia_embedded_matches` | Matchs sans page, lus dans celle de leur tournoi : la ligue chinoise |
| `marts.fct_match` | Une partie par ligne, toutes disciplines : match Dota 2, carte Valorant |
| `marts.fct_series` | Une rencontre Valorant (Bo1, Bo3, Bo5), reliée à son tournoi |
| `marts.fct_lineup` | Les joueurs alignés par chaque camp d'une rencontre, et s'il a gagné |
| `marts.fct_map` | Une carte jouée, avec son veto et ses statistiques d'équipe |
| `marts.fct_player_map` | La feuille d'un joueur sur une carte |
| `marts.fct_round` | Une manche : score avant, issue, premier kill et sa conversion |
| `marts.fct_veto` | Le veto, une étape par ligne |
| `raw.grid_series`, `raw.grid_series_states` | Rencontres Valorant chez GRID, et leur état final |
| `marts.fct_player_round` | Un joueur sur une manche : survie, dernier debout |
| `marts.fct_player_weapon` | Kills, dégâts et coups au but par joueur, carte et arme |
| `marts.agg_player_season` | La saison d'un joueur Valorant : totaux et taux, par circuit et par niveau |
| `meta.ingestion_state` | Où en est chaque flux |
| `meta.ingestion_runs` | Historique des exécutions, échecs compris |

Chaque table brute conserve la charge utile d'origine — JSON d'OpenDota,
infobox de Liquipedia — à côté des colonnes normalisées : le jour où un champ
devient intéressant, l'historique n'est pas à recollecter.

## Avancement

- [x] Cadrage, choix des sources, structure
- [x] Socle Python et intégration continue
- [x] Ingestion OpenDota — matchs professionnels Dota 2
- [x] Tests de données sur la couche brute
- [x] Ingestion Liquipedia — tournois Counter-Strike, Dota 2 et Valorant
- [x] Modèle commun inter-disciplines (dbt)
- [x] Valorant — lecture des pages de match, liens tournoi → match, file priorisée
- [x] Valorant — tables d'analyse : rencontre, carte, joueur, manche, veto
- [x] Valorant — S-Tier 2024 et 2025, avec les compositions
- [ ] Valorant — niveau A et années d'avant 2024
- [x] Valorant — [bilan du S-Tier 2026](analysis/valorant_2026.md) : premières morts, survie, duels d'ouverture
- [x] Valorant — ligue chinoise, lue dans les pages de tournoi : S-Tier 2026 complet
- [ ] Valorant — analyses : cartes, veto, manches
- [x] Valorant — [classement des équipes et prédiction](#ce-que-vaut-la-prédiction), avec backtest
- [x] Ingestion GRID — Valorant, par Riot Games Open Access : armes et survie
- [ ] Demande GRID Open Access (CS2 et Dota 2, données officielles)
- [ ] Rapprochement des tournois OpenDota et Liquipedia

Ce qui n'est pas encore fait : l'essentiel des analyses. Un premier bilan de
saison et un modèle de prédiction existent ; 2024 et 2025 ne servent encore qu'à ce modèle. Liquipedia ne publie ni les armes
ni les survivants ; GRID les donne depuis novembre 2026, ligue chinoise comprise.
L'ordre des morts après la première et les tirs manqués restent hors de portée :
l'offre gratuite refuse le téléchargement des événements. Les niveaux B et en
dessous ne sont pas collectés — 88 000 matchs, un mois de requêtes. Côté
Counter-Strike, seuls les tournois sont couverts ; côté Dota 2, les matchs ne
sont pas reliés à leurs tournois, faute d'identifiant commun.

## Licence

[MIT](LICENSE). Les données restent soumises aux licences de leurs sources —
notamment CC-BY-SA 3.0 pour Liquipedia, qui impose l'attribution — et
les images de `site/img` à celles de leurs auteurs, listées dans
`site/img/valorant/index.json`.
