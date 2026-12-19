# 🎮 Flip 7

Une adaptation web responsive du jeu de cartes **Flip 7** (créé par Eric Olsen, The Op Games).

> **Sur un seul téléphone qu'on se passe, chacun sur le sien, ou en solo contre des robots.** Parfait pour les soirées jeux entre amis et en famille, de 2 à 18 joueurs !

## 📱 Accès en ligne

👉 **[Flip 7 - version complète](https://flip7.martinsimon-dev.fr/#/)** : sur un seul téléphone, contre des robots **et** « Jouer à plusieurs », où chaque joueur suit la partie sur son propre téléphone. Un serveur (Node.js + Socket.IO, en WebSocket) fait autorité : il mélange, pioche et applique les règles, les téléphones n'envoient que leurs choix. On rejoint une partie avec son code, son lien ou son QR code.

👉 **[Flip 7 - GitHub Pages](https://mart1n-s.github.io/FliipSeven/#/)** : sur un seul téléphone ou contre des robots, sans serveur (les robots jouent dans le navigateur).

> Compatible PWA : installable sur l'écran d'accueil de votre téléphone. Le jeu sur un seul téléphone et contre des robots fonctionne hors-ligne après une première ouverture en ligne ; « Jouer à plusieurs » demande une connexion.

## 📸 Aperçu

<table>
  <tr>
    <td align="center" width="25%"><img src="docs/apercu/01-accueil.png" alt="Écran d'accueil : sur un seul téléphone, contre des robots ou à plusieurs, chaque mode avec son icône et une phrase d'explication" width="200"><br><sub>Trois façons de jouer</sub></td>
    <td align="center" width="25%"><img src="docs/apercu/02-robots.png" alt="Réglage d'une partie contre des robots : son pseudo et le nombre de robots, de 1 à 17" width="200"><br><sub>Contre des robots</sub></td>
    <td align="center" width="25%"><img src="docs/apercu/03-partie.png" alt="La table en cours de manche : les cartes de chacun, les points de la manche et le total provisoire, les robots marqués d'une icône" width="200"><br><sub>La table pendant la manche</sub></td>
    <td align="center" width="25%"><img src="docs/apercu/04-cible.png" alt="Choix du joueur qui reçoit une carte Trois à la suite, avec ses cartes, ses points de la manche et son total" width="200"><br><sub>Choisir qui reçoit la carte</sub></td>
  </tr>
  <tr>
    <td align="center" width="25%"><img src="docs/apercu/05-animation.png" alt="Animation plein écran d'une élimination : deux 7, le joueur sort de la manche" width="200"><br><sub>Les moments forts en grand</sub></td>
    <td align="center" width="25%"><img src="docs/apercu/06-decompte.png" alt="Décompte de fin de manche : mains finales, points gagnés et nouveaux totaux" width="200"><br><sub>Le décompte de la manche</sub></td>
    <td align="center" width="25%"><img src="docs/apercu/07-podium.png" alt="Podium de fin de partie, puis Rejouer ou Retour à l'accueil" width="200"><br><sub>Le podium</sub></td>
    <td align="center" width="25%"><img src="docs/apercu/08-salle.png" alt="Salle d'attente d'une partie à plusieurs : code de la salle à copier, lien à partager, QR code et joueurs" width="200"><br><sub>À plusieurs : la salle d'attente</sub></td>
  </tr>
</table>

<p align="center"><img src="docs/apercu/09-ordinateur.png" alt="La table sur ordinateur, en thème clair : six joueurs sur deux colonnes, dont cinq robots" width="820"><br><sub>Sur ordinateur, en thème clair : la table sur deux colonnes</sub></p>

## 🎯 Principe du jeu

Flip 7 est un jeu de **stop ou encore** : manche après manche, chacun collectionne des cartes pour marquer autant de points que leur valeur totale, mais doit savoir s'arrêter avant de recevoir un numéro qu'il possède déjà. Le premier à **200 points** déclenche la fin de la partie.

> Les règles appliquées par l'application sont celles du **livret officiel français**, consultable depuis le bouton (i) en cours de partie (`src/presentation/assets/rules/regles-flip7.pdf`).

### Déroulement d'une manche

1. **Distribution.** Le Donneur (tiré au sort pour la première manche) donne une carte face visible à chaque joueur, en commençant par sa gauche et en se servant en dernier.
2. **Stop ou encore.** Chacun son tour, chaque joueur choisit :
   - **Encore** : il reçoit une nouvelle carte ;
   - **Stop** : il sort de la manche et ajoutera ses points à son total en fin de manche.
3. **Cartes Numéro (0 à 12).** Un numéro qu'on n'a pas encore : tout va bien. Un numéro qu'on possède déjà : on est **éliminé**, la manche s'arrête pour ce joueur et il ne marque **aucun point**.
4. **Flip 7.** Avec 7 cartes Numéro différentes, la manche s'arrête pour tout le monde. Le joueur gagne **15 points** de bonus, et tous les joueurs qui n'ont pas été éliminés comptent leurs points.
5. **Fin de manche.** Quand tout le monde est sorti (Stop ou élimination) ou après un Flip 7. Le Donneur passe le paquet à sa gauche. Les cartes jouées sont mises de côté et ne reviennent dans le paquet que lorsqu'il est vide.

### Cartes Bonus

- **+2, +4, +6, +8, +10** : ajoutent leur valeur aux points.
- **×2** : double la somme des cartes Numéro seulement, ni les Bonus ni les 15 points du Flip 7.
- Les Bonus ne comptent pas pour le Flip 7, n'éliminent jamais, et sont perdus si l'on est éliminé.

### Cartes Spéciales (effet immédiat)

- **Stop** : cible un joueur encore dans la manche (soi-même compris, obligatoirement si l'on est seul). Il sort immédiatement de la manche **et garde ses points**.
- **Trois à la suite** : le joueur ciblé (éventuellement soi-même) reçoit les 3 prochaines cartes. La distribution s'**interrompt** s'il est éliminé ou réalise un Flip 7. Une carte Spéciale révélée pendant l'effet compte parmi les 3 cartes mais n'est appliquée **qu'après**. Si le joueur a été éliminé, c'est lui qui doit alors cibler un autre joueur encore dans la manche.
- **Seconde Chance** : se garde devant soi. Elle annule un doublon : seuls le numéro pioché en double et la Seconde Chance sont défaussés, la première carte de ce numéro reste en jeu. Un joueur n'en a qu'une à la fois : une deuxième doit être donnée à un autre joueur encore dans la manche, ou est défaussée si personne ne peut la recevoir. Toutes sont défaussées en fin de manche.

### Calcul des points

1. Somme des cartes Numéro → 2. ×2 éventuel → 3. + cartes Bonus → 4. +15 si Flip 7.

Exemples du livret : `3+11+5+7+10 = 36`, avec ×2 = `72`, avec +10 = `46`, Flip 7 `3+11+5+7+10+9+4 + 15 = 64`.

### Fin de la partie

À la fin d'une manche, si au moins un joueur a atteint ou dépassé **200 points**, celui qui a le plus haut score gagne (ce n'est pas forcément le premier à avoir passé 200). **Il ne peut y avoir qu'un seul vainqueur** : en cas d'égalité en tête, une **manche de départage** est jouée par tous les joueurs.

## 🛠️ Stack technique

| Catégorie        | Technologie                                             |
| ---------------- | ------------------------------------------------------- |
| **Frontend**     | Vue 3 (`<script setup>`) + TypeScript (strict mode)     |
| **Build**        | Vite + PWA (installable, mode hors-ligne)               |
| **État**         | Pinia + pinia-plugin-persistedstate (reprise de partie) |
| **Routing**      | Vue Router                                              |
| **Styles**       | Tailwind CSS v4 + Geist / Big Shoulders Display         |
| **Utilitaires**  | VueUse                                                  |
| **Multijoueur**  | Serveur Node.js + Socket.IO (WebSocket)                 |
| **Tests**        | Vitest + @vue/test-utils                                |
| **Qualité code** | ESLint + Prettier                                       |

## 📦 Architecture

Le projet suit une **Clean Architecture** en 4 couches (du plus stable au plus volatil) :

```
src/
├── domain/             # Entités, règles pures du jeu (0 dépendance externe)
├── application/        # Cas d'usage (orchestrent le domaine) + ports
├── infrastructure/     # Adapters (persistance, localStorage, etc.)
└── presentation/       # Vue, Pinia, Tailwind, assets
server/                 # Serveur multijoueur : réutilise domain/ et application/
```

En multijoueur, le serveur fait autorité : il mélange, distribue et applique les règles avec le même moteur que le jeu solo. Les téléphones n'envoient que des intentions (créer, rejoindre, lancer…) et l'ordre du paquet ne quitte jamais le serveur. Rien n'est stocké : les salles vivent en mémoire, sans compte ni base de données.

Les robots jouent dans le navigateur (`src/application/bots/`), sans serveur. Ils ne reçoivent que la table visible, sans le paquet ni la défausse : ils ne peuvent pas connaître les prochaines cartes, et comptent celles déjà sorties comme le ferait un joueur attentif.

**Avantage clé** : Le moteur de jeu (domaine + cas d'usage) est entièrement testable sans Vue. Les règles ne dépendent jamais du framework.

## 🚀 Installation et lancement

### Prérequis

- Node.js 24 (LTS), version 24.24.0 ou plus récente
- npm

### Installation locale

```bash
git clone https://github.com/Mart1n-S/FliipSeven.git
cd FliipSeven
npm install
```

### Lancer en développement

```bash
npm run dev
```

L'app sera accessible à `http://localhost:5173/FliipSeven/`.

### Tester le jeu à plusieurs en local

Le jeu à plusieurs passe par le serveur multijoueur (`server/`). Dans deux terminaux :

```bash
npm run dev:server   # serveur multijoueur, port 3000
npm run dev:multi    # l'app, avec le bouton « Jouer à plusieurs »
```

Puis ouvrir `http://localhost:5173/` une fois par joueur, chacun dans un navigateur à part (ou une fenêtre normale et une fenêtre privée) : un même navigateur retient une seule place. Pour essayer depuis un téléphone sur le même Wi-Fi : `npm run dev:multi -- --host`, puis ouvrir l'adresse « Network » affichée.

La version publiée sur GitHub Pages reste en solo : le bouton et les écrans du jeu à plusieurs n'y sont pas inclus.

### Le serveur multijoueur en conteneur

L'image Docker contient le serveur et la page du jeu à plusieurs, servie par le serveur lui-même :

```bash
docker build -t flip7 .
docker run --rm -p 3000:3000 flip7
```

Puis ouvrir `http://localhost:3000/`. Le serveur se règle par variables d'environnement :

| Variable               | Par défaut          | Rôle                                                                                    |
| ---------------------- | ------------------- | --------------------------------------------------------------------------------------- |
| `PORT`                 | `3000`              | Port d'écoute                                                                           |
| `PUBLIC_ORIGIN`        | aucune              | Adresse publique du site (`https://…`) : seules ses pages peuvent se connecter          |
| `TRUST_PROXY`          | aucune              | Adresse du proxy de confiance, seul autorisé à indiquer l'adresse du joueur             |
| `LOG_LEVEL`            | `info`              | `debug`, `info`, `warn` ou `error`                                                      |
| `MAX_ROOMS`            | `50`                | Parties ouvertes en même temps                                                          |
| `MAX_PLAYERS_PER_ROOM` | `18`                | Joueurs par partie (2 à 18)                                                             |
| `DRAIN_TIMEOUT_MS`     | `570000`            | À l'arrêt, temps laissé aux parties en cours pour se terminer                           |
| `STATIC_DIR`           | `/app/dist` (image) | Dossier de la page servie ; sans lui, le serveur ne sert que le jeu (Vite sert la page) |

Avec `PUBLIC_ORIGIN`, le serveur refuse toute ouverture de connexion dont l'en-tête `Origin` n'est pas exactement cette adresse : il répond `400 {"code":4,"message":"Forbidden"}`. C'est voulu (une autre page ne peut pas ouvrir de connexion au nom d'un visiteur), mais une sonde manuelle sur `/socket.io/` doit donc envoyer `Origin: <PUBLIC_ORIGIN>`, sans quoi elle croira à une panne. Pour la santé du serveur, `/healthz` et `/readyz` suffisent.

`MAX_ROOMS` et `MAX_PLAYERS_PER_ROOM` bornent aussi la mémoire : le serveur accepte au plus `MAX_ROOMS × MAX_PLAYERS_PER_ROOM × 2` connexions à la fois (chaque place deux fois : après une coupure réseau, l'ancienne connexion d'un téléphone reste ouverte quelques secondes pendant que la nouvelle arrive) et refuse les suivantes.

### Build de production

```bash
npm run build
```

Génère un bundle optimisé dans le dossier `dist/`.

### Prévisualiser le build

```bash
npm run preview
```

## 🧪 Tests

```bash
# Exécuter les tests une fois
npm run test

# Mode watch (re-test automatique)
npm run test:watch

# Interface visuelle des tests
npm run test:ui
```

Les tests couvrent le moteur de jeu (`domain/`), les cas d'usage (`application/`), le store et les composants clés de l'interface :

- **`officialRules.spec.ts`** : le miroir du livret officiel, une section `describe` par chapitre des règles et un test par règle, avec la phrase exacte du livret ;
- **`fullGame.spec.ts`** : des centaines de parties aléatoires jouées de bout en bout, qui vérifient à chaque étape la conservation des 94 cartes et le respect des règles (interruption du Trois à la suite, calcul des points recalculé indépendamment, vainqueur unique, rotation du Donneur) ;
- des tests unitaires par règle et par cas d'usage, ainsi que des tests de composants (barre d'action, bannières, animations, écrans de fin).

## 🔍 Qualité du code

```bash
npm run lint          # Linter ESLint
npm run lint:fix      # Correction automatique ESLint
npm run format        # Formatage Prettier
npm run format:check  # Vérification du formatage
npm run typecheck     # Vérification des types TypeScript
```

## 🚀 Déploiement (CI/CD)

Deux workflows GitHub Actions :

- **CI** (`.github/workflows/ci.yml`), sur chaque push et pull request vers `main` : lint, typecheck, vérification du formatage, **tests** et build.
- **Déploiement** (`.github/workflows/deploy.yml`), sur push vers `main` (ou déclenchement manuel) : la **suite de tests doit passer avant** la construction et la publication sur GitHub Pages. Un build rouge n'est jamais déployé.

Le serveur multijoueur, lui, suit `main` en GitOps :

- à chaque pull request, la CI construit l'image Docker et la démarre comme en production (utilisateur sans droits, système de fichiers en lecture seule) pour vérifier qu'elle répond et s'arrête proprement.
- sur `main`, cette même image est publiée sur `ghcr.io/mart1n-s/fliipseven`, étiquetée par commit (`sha-…`), puis la CI réécrit l'image dans `deploy/k8s/flip7.yaml` : le cluster se met à jour depuis ce manifeste. Revenir en arrière, c'est annuler ce commit.
- Dependabot propose les mises à jour de l'image de base (Node 24).

## ✅ Fonctionnalités V1

- Gestionnaire de partie complet sur un seul appareil (2–18 joueurs)
- Règles officielles Flip 7 (livret français) : élimination sur doublon, cartes Stop, Trois à la suite et Seconde Chance, Bonus, bonus Flip 7, manche de départage en cas d'égalité
- Scoring automatique (additifs, ×2, bonus Flip 7 +15 pts)
- Distribution automatique en début de manche
- Récapitulatif de fin de manche : mains finales de chaque joueur, points gagnés et raison de fin (Flip 7, élimination, carte Stop…)
- Journal de partie pour résoudre les litiges (snapshots des mains par manche)
- Persistance de la partie (reprise après fermeture du navigateur, y compris le détail de l'écran de fin de manche)
- Thème clair / sombre (préférence OS détectée, persistée, sans flash au chargement)
- PWA : installable sur l'écran d'accueil, mode hors-ligne. Toute l'application (environ 12 Mo, dont les images des cartes en WebP sans perte) est mise en cache dès la première ouverture en ligne ; si une image n'est pas encore en cache, la carte s'affiche avec son numéro ou son symbole
- Animations plein écran pour les moments forts (carte Stop, Seconde Chance piochée ou utilisée, Trois à la suite, élimination, Flip 7) : 8 à 10 secondes pour lire, avec une barre de temps restant. Un appui permet de les passer, et elles sont désactivées si le système demande de réduire les animations. Une carte résolue automatiquement (une seule cible possible) attend la fin de l'animation en cours au lieu de la remplacer
- Choix de la cible d'une carte Stop, Trois à la suite ou Seconde Chance : cartes, points de la manche et total provisoire de chaque joueur (total d'avant la manche + manche), sans avoir à revenir à la table
- Historique : chaque fin de manche détaille le score d'avant, les points de la manche et le nouveau total
- Pendant la manche, chaque joueur voit en grand ses points de la manche, et dessous son total provisoire détaillé (« 64 + 17 = 81 »)
- Écran d'accueil : chaque façon de jouer (sur un seul téléphone, contre des robots, à plusieurs) a son icône et une phrase qui l'explique
- Écran d'accueil avec un accès direct aux règles et « Comment jouer » : 8 exemples à faire défiler (piocher ou s'arrêter, doublon, Flip 7, cartes bonus, Seconde Chance, carte Stop, Trois à la suite, fin de partie à 200 points). Chacun s'affiche terminé et se rejoue avec son bouton « Lire » (pause et reprise possibles), un seul à la fois
- Fin de partie animée : podium des trois premiers, puis « Rejouer » avec les mêmes joueurs. Si la manche se termine sur une animation (Flip 7, élimination, carte Stop), la table reste affichée dessous et l'écran de fin de manche ou le podium n'apparaît qu'une fois l'animation terminée
- Confirmation avant de quitter une partie, à tout moment
- Une couleur par joueur selon sa place autour de la table, et un jeton « D » sur l'avatar du Donneur
- Design responsive mobile-first

### Jouer contre des robots (les deux versions)

- En solo sur un seul téléphone, face à 1 à 17 robots (un robot est prévu d'office), avec les mêmes règles qu'une partie à plusieurs
- Les robots ne trichent pas : ils ne voient que la table (cartes posées, scores), jamais le paquet, et estiment le risque de doublon d'après les cartes déjà sorties
- Ils piochent ou s'arrêtent selon ce risque et les points en jeu, choisissent la cible de leurs cartes Stop, Trois à la suite et Seconde Chance, et jouent après les animations, un peu plus d'une seconde par coup
- Les boutons n'apparaissent qu'au tour du joueur humain ; les robots sont marqués d'une icône à la table
- Sans serveur : disponible sur GitHub Pages et hors-ligne, avec reprise après rechargement face aux mêmes robots

### Jouer à plusieurs (version complète)

- Chacun sur son téléphone, en temps réel (WebSocket), de 2 à 18 joueurs
- Salle d'attente : code de 6 caractères (copiable d'un appui), lien d'invitation, QR code à scanner, exclusion d'un joueur avec changement de code
- Retour à sa place après un rechargement ou une coupure réseau, depuis l'accueil
- Seul le joueur concerné voit les boutons (piocher, s'arrêter, choisir qui reçoit une carte) ; les autres suivent la table et les animations en même temps
- Minuteurs (30 s pour piocher ou s'arrêter, 20 s pour choisir une cible) : un temps écoulé ne profite jamais à l'absent, et un joueur parti trop longtemps est mis en pause
- « Prêt » entre les manches, « Rejouer » en fin de partie avec le même code
- Mise à jour du serveur sans couper les parties en cours

## 📝 Licence

Ce projet est une adaptation web du jeu Flip 7 créé par Eric Olsen (The Op Games).  
Tous les droits du jeu original appartiennent à leurs détenteurs respectifs.

---

**Amusez-vous bien au Flip 7 ! 🎲**
