# Dofus Build

Application de bureau pour préparer un personnage Dofus : stuff, caractéristiques, bonus de sorts et calcul des dégâts.

Construite avec **Tauri 2** (Rust), **React 18** et **TypeScript**, compilée avec **Vite**. Les données du jeu viennent de l'API publique de [DofusDB](https://dofusdb.fr) (version beta).

> Projet de fan, non affilié à Ankama. Dofus et ses contenus appartiennent à Ankama Games.

## Fonctionnalités

**Personnages**
- Plusieurs persos sauvegardés localement, avec leur classe, leur niveau et leurs caractéristiques.
- Deux modes de fiche :
  - saisie manuelle des stats ;
  - stuff complet.

**Stuff**
- Équipement de tous les emplacements (Dofus, trophées, familiers et montures compris), avec recherche et filtres.
- Forgemagie : exos, jets modifiables, runes de transcendance.
- Panoplies : bonus selon le nombre d'objets portés, équipement d'une panoplie entière en un clic.
- Lignées de la Bellaphone (Bellauras).
- Récapitulatif des stats au format du jeu, avec les stats secondaires calculées (pods, tacle, fuite, initiative…).

**Calcul**
- Tous les sorts de la classe et les sorts communs, effets normaux et critiques.
- Dégâts, vols de vie et soins calculés ligne par ligne, avec les totaux par lancer.
- Mode « Arme » :
  - dégâts de frappe ;
  - forgemagie élémentaire ;
  - Maîtrise d'Arme normale ou critique.
- Mode « Manuel » pour un calcul libre.
- Bonus actifs : boosts de sorts, passifs d'objets, cumuls, variantes critiques.
- Effets basés sur les PV (PV actuels, manquants, érodés) avec des jauges.
- Taux de critique réel.
- Pastilles « Dernier patch » : ce qui a changé depuis la version précédente des sorts.

**Formule de dégâts**, calculée en entiers côté Rust avec un seul arrondi à la fin :

```
floor( (base × (100 + stat + puissance) / 100 + dommages fixes) × (100 + dommages %) / 100 × (100 + dommages finaux) / 100 )
```

Les résistances de la cible ne sont pas prises en compte.

## Données du jeu

| Emplacement | Contenu |
|---|---|
| `public/data/` | Instantané des données livré avec l'app : `breeds.json`, `items.json`, `spells/*.json`, `manifest.json` |
| `public/icons/`, `public/breeds/` | Icônes de l'interface et des classes, livrées avec l'app |
| `public/items/`, `public/spells/` | Icônes d'objets et de sorts, utilisées en développement seulement |
| `scripts/` | Scripts d'import (Node), dont `scripts/core/` partagé avec l'app |

**Au lancement**, l'app vérifie auprès de l'API si des données ont changé, en une requête par collection. Si c'est le cas, elle ne refait que :
- les objets modifiés ;
- les classes touchées.

Le tout se fait en arrière-plan. Les fichiers mis à jour sont enregistrés dans le dossier de données de l'app ; l'instantané livré reste intact. Une notification en bas à droite indique le résultat.

**Les icônes d'objets et de sorts ne sont pas livrées** dans l'app compilée (plus de 70 Mo). Quand le fichier local manque, l'app les affiche depuis l'API.

### Import complet

Il refait l'instantané de zéro. C'est long (de nombreuses requêtes espacées pour ménager le serveur) et utile surtout avant de compiler une nouvelle version.

```powershell
npm run import            # classes + sorts, puis objets
npm run import:spells     # classes et sorts seulement
npm run import:spells -- 8 21     # seulement les classes 8 et 21
npm run import:spells -- commun   # seulement les sorts communs
npm run import:items      # objets, panoplies et runes seulement
```

## Développement

**Prérequis**
- Node.js 18 ou plus récent (LTS conseillée)
- Toolchain Rust
- Prérequis Tauri pour Windows : Microsoft C++ Build Tools et WebView2

**Commandes**

```powershell
npm install
npm run tauri dev      # app de bureau en développement
npm run dev            # interface seule dans le navigateur (sans mise à jour des données)
```

## Compiler l'application

```powershell
npm run tauri build
```

L'installateur est créé dans `src-tauri/target/release/bundle/`.

## Structure

```
src/                 interface React
  pages/             Calcul (DamageCalculator), Fiche perso (CharacterSheet), Stuff (StuffSheet)
  components/        composants partagés (fiches de sort, modales, icônes…)
  spells.ts          sorts, zones, effets
  stuff.ts           objets, stats, forgemagie
  bonus.ts           bonus actifs
  dataStore.ts       lecture des données (instantané ou dossier de l'app)
  dataUpdate.ts      mise à jour des données au lancement
src-tauri/           partie Rust (calcul des dégâts, lecture / écriture des données)
scripts/             import depuis l'API DofusDB
public/data/         instantané des données du jeu
```
