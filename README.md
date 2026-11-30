# Worldforge Brief Studio

Agis en tant qu'architecte logiciel senior spécialisé en outils de création 3D temps réel, WebGL/Three.js (React Three Fiber) et pipelines assistés par IA.



Crée l'application web complète nommée **"Paz_26"**, un studio modulaire de création de jeux vidéo 3D en monde ouvert pensé pour les créateurs mobiles et le vibe coding. L'application doit adopter un design sombre de studio professionnel (style Unreal Engine / Blender / Linear), fluide, responsive et ultra-structuré.



### 1. ÉCRAN D'ACCUEIL & ANALYSEUR DE PROJET ("PROJECT PARSER")

- À l'ouverture, affiche un espace de brief créatif où le développeur décrit son idée de jeu (ex. : "Un jeu d'action urbain en monde ouvert avec un héros, des policiers PNJ, des voitures de sport, des maisons, des routes en asphalte humide et une forêt").

- Lorsqu'il clique sur **"Générer l'architecture du studio"**, l'IA analyse la description et génère automatiquement les onglets dynamiques nécessaires au projet dans une barre de navigation dédiée (par exemple : `Joueur & PNJ`, `Véhicules`, `Sols & Asphalte`, `Maisons & Bâtiments`, `Forêt & Nature`, plus tout élément spécifique détecté comme `Armes` ou `Météo`).

- Ajoute également un bouton **"Charger un exemple GTA-like"** pour préremplir instantanément un projet complet de démonstration.



### 2. STRUCTURE STANDARDISÉE DE CHAQUE ONGLET D'ASSETS

Chaque onglet généré dynamiquement doit contenir une interface divisée en 3 zones :

- **Panneau gauche (Inventaire & Prompts) :**

  - Liste des assets détectés pour cette catégorie (ex. pour Véhicules : *Voiture Joueur*, *Voiture Police* ; pour Personnages : *Héros (Joueur)*, *Civil PNJ*, *Agent PNJ*).

  - Un champ de description/prompt spécifique à l'asset sélectionné + un bouton **"Générer / Régénérer l'asset"** et un bouton **"Importer un fichier .GLB/.GLTF"** (glisser-déposer local gratuit).

  - Un panneau de paramètres techniques adaptés à la catégorie :

    - *Personnages :* Rôle (Joueur / PNJ), Rig humain réaliste, liste d'animations (Idle, Marche, Course, Saut, Conduite).

    - *Véhicules :* Masse, vitesse max, hauteur de suspension, adhérence.

    - *Sols & Asphalte :* Rugosité PBR, reflets, friction, taille de tuile.

    - *Maisons & Forêt :* Échelle, collisions activées, densité.

- **Panneau central (Viewport 3D d'Inspection Isolée) :**

  - Un canvas 3D Three.js / React Three Fiber avec éclairage studio réaliste, grille au sol, caméra orbite et chargement réel de fichiers `.glb`/`.gltf` (avec un mesh procédural réaliste de démonstration tant qu'aucun `.glb` n'est importé).

  - Sélecteur d'aperçu d'animations si l'asset est un personnage.

- **Panneau droit (Boucle de Validation & Correction IA) :**

  - Statut de l'asset : `Brouillon`, `Correction demandée`, ou `Validé pour le moteur`.

  - Un champ **"Demander une correction précise à l'IA"** (ex. : "Rends l'asphalte plus sombre et humide", "Raccourcis le capot") avec historique des modifications appliquées.

  - Bouton principal **"Valider cet asset"** qui verrouille l'asset comme prêt pour l'assemblage final.



### 3. ONGLET FINAL : "PLAN DE CONSTRUCTION & ASSEMBLAGE MONDE"

- Affiche une feuille de route séquentielle stricte en 4 étapes que l'IA exécute une par une uniquement avec les assets `Validés` :

  1. **Étape 1 : Sols, Rues & Asphalte** (génération de la grille et des collisions au sol).

  2. **Étape 2 : Maisons, Bâtiments & Forêt** (placement environnemental).

  3. **Étape 3 : Véhicules & Physique de conduite**.

  4. **Étape 4 : Joueur, Animations & PNJ**.

- Permet de basculer en **Mode Test Jouable** directement dans le viewport 3D (déplacement clavier/tactile virtuel pour tester le personnage ou le véhicule).



### 4. ARCHITECTURE CODE PRÉPARÉE POUR L'INJECTION DE MON MOTEUR EXTERNE ("IZ-G_Engine")

Organise strictement le code TypeScript du projet pour que je puisse y injecter mon propre moteur `IZ-G_Engine` sans casser l'interface :

- Crée un dossier `src/engine-bridge/` contenant :

  - `EngineTypes.ts` : interfaces propres pour `ProjectBlueprint`, `AssetTabCategory`, `ValidatedAssetItem` (url `.glb`, paramètres PBR/physique/animations), et `WorldBuildPlan`.

  - `IzGAdapter.ts` : une classe/interface adaptateur avec des méthodes claires (`mountViewport(container)`, `inspectAsset(asset)`, `buildWorldStep(step, validatedAssets)`, `startPlaytest()`, `dispose()`) qui utilise actuellement Three.js par défaut mais est conçue pour déléguer directement à mes modules `IzGEngine`, `MaterialFactory`, `RealisticHumanRig`, `VehicleController`, `CharacterController` et `WorldStreamer`.

- Ajoute un bouton **"Exporter la config JSON du projet"** permettant de télécharger le manifeste complet des assets validés et du plan de construction.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://worldforge-brief-studio.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/2e8aeac0-46d6-45c5-bbe0-c8bcad7a3c96).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
