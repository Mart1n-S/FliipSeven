# 🎮 Flip 7

Une adaptation web responsive du jeu de cartes **Flip 7** (créé par Eric Olsen, The Op Games).

> **Jouable entièrement sur un seul téléphone.** Parfait pour les soirées jeux entre amis et en famille, de 2 à 18 joueurs !

## 📱 Accès en ligne

L'application est directement accessible via GitHub Pages :  
👉 **[Flip 7 - Jouer maintenant](https://mart1n-s.github.io/FliipSeven/#/)**

> Compatible PWA : installable sur l'écran d'accueil de votre téléphone, fonctionne hors-ligne.

## 🎯 Principe du jeu

Flip 7 est un jeu de **stop ou encore** : manche après manche, chacun collectionne des cartes pour marquer autant de points que leur valeur totale, mais doit savoir s'arrêter avant de recevoir un numéro qu'il possède déjà. Le premier à **200 points** déclenche la fin de la partie.

> Les règles appliquées par l'application sont celles du **livret officiel français**, consultable depuis le bouton (i) en cours de partie (`src/presentation/assets/rules/regles-flip7.pdf`).

### Déroulement d'une manche

1. **Distribution.** Le Donneur (tiré au sort pour la première manche) donne une carte face visible à chaque joueur, en commençant par sa gauche et en se servant en dernier.
2. **Stop ou encore.** Chacun son tour, chaque joueur choisit :
   - **Encore** : il reçoit une nouvelle carte ;
   - **Stop** : il sort de la manche et ajoutera ses points à son total en fin de manche.
3. **Cartes Numéro (0 à 12).** Un numéro qu'on n'a pas encore : tout va bien. Un numéro qu'on possède déjà : on **saute**, la manche s'arrête pour ce joueur et il ne marque **aucun point**.
4. **Flip 7.** Avec 7 cartes Numéro différentes, la manche s'arrête pour tout le monde. Le joueur gagne **15 points** de bonus, et tous les joueurs qui n'ont pas sauté comptent leurs points.
5. **Fin de manche.** Quand tout le monde est sorti (Stop ou saut) ou après un Flip 7. Le Donneur passe le paquet à sa gauche. Les cartes jouées sont mises de côté et ne reviennent dans le paquet que lorsqu'il est vide.

### Cartes Bonus

- **+2, +4, +6, +8, +10** : ajoutent leur valeur aux points.
- **×2** : double la somme des cartes Numéro seulement, ni les Bonus ni les 15 points du Flip 7.
- Les Bonus ne comptent pas pour le Flip 7, ne font jamais sauter, et sont perdus si l'on saute.

### Cartes Spéciales (effet immédiat)

- **Stop** : cible un joueur encore dans la manche (soi-même compris, obligatoirement si l'on est seul). Il sort immédiatement de la manche **et garde ses points**.
- **Trois à la suite** : le joueur ciblé (éventuellement soi-même) reçoit les 3 prochaines cartes. La distribution s'**interrompt** s'il saute ou réalise un Flip 7. Une carte Spéciale révélée pendant l'effet compte parmi les 3 cartes mais n'est appliquée **qu'après**. Si le joueur a sauté, c'est lui qui doit alors cibler un autre joueur encore dans la manche.
- **Seconde Chance** : se garde devant soi. Elle annule un doublon (le doublon et la Seconde Chance sont défaussés). Un joueur n'en a qu'une à la fois : une deuxième doit être donnée à un autre joueur encore dans la manche, ou est défaussée si personne ne peut la recevoir. Toutes sont défaussées en fin de manche.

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
| **Styles**       | Tailwind CSS v4 + Geist / Geist Mono                    |
| **Utilitaires**  | VueUse                                                  |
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
```

**Avantage clé** : Le moteur de jeu (domaine + cas d'usage) est entièrement testable sans Vue. Les règles ne dépendent jamais du framework.

## 🚀 Installation et lancement

### Prérequis

- Node.js 18+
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

L'app sera accessible à `http://localhost:5173`.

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
- des tests unitaires par règle et par cas d'usage, ainsi que des tests de composants (barre d'action, bannières, écrans de fin).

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

## ✅ Fonctionnalités V1

- Gestionnaire de partie complet sur un seul appareil (2–18 joueurs)
- Règles officielles Flip 7 (livret français) : saut sur doublon, cartes Stop, Trois à la suite et Seconde Chance, Bonus, bonus Flip 7, manche de départage en cas d'égalité
- Scoring automatique (additifs, ×2, bonus Flip 7 +15 pts)
- Distribution automatique en début de manche
- Récapitulatif de fin de manche : mains finales de chaque joueur, points gagnés et raison de fin (Flip 7, saut, carte Stop…)
- Journal de partie pour résoudre les litiges (snapshots des mains par manche)
- Persistance de la partie (reprise après fermeture du navigateur, y compris le détail de l'écran de fin de manche)
- Thème clair / sombre (préférence OS détectée, persistée, sans flash au chargement)
- PWA : installable sur l'écran d'accueil, mode hors-ligne
- Design responsive mobile-first

## 🔜 Futures versions

- **Multijoueur en temps réel** – chaque joueur suit la partie sur son propre téléphone (WebSocket), sans avoir à se passer un seul appareil.

## 📝 Licence

Ce projet est une adaptation web du jeu Flip 7 créé par Eric Olsen (The Op Games).  
Tous les droits du jeu original appartiennent à leurs détenteurs respectifs.

---

**Amusez-vous bien au Flip 7 ! 🎲**
