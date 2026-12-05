# punpun

App perso de méta TFT : tier list des compos, objets, augments et champions, plus un board builder.
Elle se met à jour **toute seule toutes les 2 h** en relisant :

| Priorité | Source | Ce qu'on y prend |
|---|---|---|
| 1 | **TFT Academy** | tier list des compos, positionnement, early board, objets, augments, conseils, tier lists objets & augments, données du set |
| 2 | **MetaTFT** | stats des compos (placement moyen, nb de parties, tendance), meilleurs builds, compos en plus |
| 3 | **tactics.tools** | stats des champions et des objets (placement, top 4, victoires) |
| – | Mobalytics | bloque les robots (erreur 403) : ignoré tant que c'est le cas |

Si une source tombe en panne, punpun garde ses dernières données et l'affiche dans l'écran **Data & updates** (bouton vert en haut).

---

## Mise en ligne (une seule fois, ~10 min, gratuit)

1. **Créer un compte GitHub** sur https://github.com/signup.
2. **Créer un dépôt** : bouton **+** → *New repository* → nom `punpun` → **Public** → *Create repository*.
3. **Envoyer les fichiers** : sur la page du dépôt, *uploading an existing file* → glisser **tout le contenu** du dossier `punpun` (y compris le dossier `.github`) → *Commit changes*.
   - Sur Mac, le dossier `.github` est caché : dans le Finder, `Cmd + Maj + .` pour l'afficher.
4. **Activer le site** : *Settings* → *Pages* → *Source* : **GitHub Actions**.
5. **Lancer la 1re mise à jour** : onglet *Actions* → *Update meta & deploy* → **Run workflow**.
   Au bout d'environ 1 minute, l'adresse du site apparaît : `https://<ton-pseudo>.github.io/punpun/`.

Ensuite tout est automatique : toutes les 2 h, GitHub relit les sites, met les données à jour et republie l'app.

## Installer sur l'iPhone

Ouvrir `https://<ton-pseudo>.github.io/punpun/` dans **Safari** → bouton **Partager** → **Sur l'écran d'accueil**.
punpun s'ouvre alors en plein écran avec son icône, comme une vraie app. Quand tu reviens dessus, elle recharge les dernières données.

## Ce qu'il y a dans l'app

- **Comps** : tier list fusionnée (TFT Academy en priorité), recherche par compo, champion ou trait, filtres par tier et par source, badges ▲ ▼ NEW quand une compo change de tier.
- **Fiche compo** : plateau final avec positionnement, traits actifs, objets des carries, meilleurs builds MetaTFT, early board, upgrades niveau 9/10, priorité d'objets, augments conseillés, plan de jeu par stage, courbe de tendance, bouton « Open in builder ».
- **Items** : tier list des objets craftables, artefacts, radiants, emblèmes et objets de soutien, avec recettes et stats.
- **Augments** : tier list silver, gold, prismatic, par stage (2-1, 3-2, 4-2), avec recherche.
- **Champions** : tier list par coût, avec sort, traits, meilleurs objets et compos qui les jouent.
- **Builder** : plateau hexagonal, ajout de champions et d'objets, étoiles, traits calculés en direct, sauvegarde sur le téléphone.

## Détails techniques

- `scraper/update.mjs` : le récupérateur (Node 18+, aucune dépendance). `node scraper/update.mjs` génère `site/data/*.json`.
- `site/` : l'app (HTML, CSS, JS avec Preact, sans étape de build). Test en local : `npm run serve` puis http://localhost:8080.
- `.github/workflows/update.yml` : la tâche automatique toutes les 2 h + la publication sur GitHub Pages.
- GitHub lance les tâches planifiées avec parfois quelques minutes de retard : c'est normal.
- Le numéro de set est détecté tout seul à partir du patch de TFT Academy (ex. 20.1 → Set 20).

punpun est un outil personnel et non commercial. punpun isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties.
