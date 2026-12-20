# Îles flottantes

Générateur d'îles flottantes pour Minecraft, dans le navigateur : réglages en direct, aperçu 3D, export pour Litematica.

**En ligne : https://betanow.github.io/iles-flottantes/**

## Lancer

```bash
npm install
npm run dev
```

`npm run build` produit une version statique dans `dist/`, à héberger où tu veux. Tout se calcule sur ta machine, il n'y a pas de serveur.
Chaque envoi sur la branche `main` relance les tests, puis met la page en ligne à jour.

## Importer dans Litematica

1. Choisis ta version de Minecraft, puis « Exporter en .litematic ».
2. Place le fichier dans le dossier `schematics` de ton instance Minecraft.
3. En jeu : menu Litematica (touche `M`), « Load Schematics », puis charge le fichier.

L'origine du placement est le centre de l'île principale, au niveau du rivage.
Le format `.schem` (Sponge v2) sert à WorldEdit, FAWE ou Axiom.

## Organisation

| Fichier | Rôle |
| --- | --- |
| `src/core/shape.ts` | Contour, relief, dessous et position des pics |
| `src/core/generate.ts` | Passage en blocs, roches, filons, végétation, îlots |
| `src/core/trees.ts` | Arbres |
| `src/core/blocks.ts` | Catalogue des blocs et de leurs propriétés |
| `src/core/fields.ts` | Réglages affichés et leurs limites |
| `src/core/presets.ts` | Styles prêts à l'emploi |
| `src/core/export.ts`, `nbt.ts` | Écriture des fichiers `.litematic` et `.schem` |
| `src/render/` | Textures peintes par le code, maillage, scène Three.js |

Pour ajouter un bloc : une ligne dans `blocks.ts`, et sa texture dans `render/tiles.ts`.
Les textures sont originales, aucune ressource du jeu n'est incluse.

## Tests

```bash
npm test
```

Ils vérifient notamment que chaque île tient d'un seul tenant, que rien ne tomberait ou ne flotterait en jeu, et que les fichiers exportés redonnent exactement les mêmes blocs.
