# Floating Islands

Floating island generator for Minecraft, in the browser: live settings, 3D preview, export to Litematica.

**Online: https://betanow.github.io/iles-flottantes/**

The page address holds the seed and every setting, so copying it shares the exact island on screen.

## Importing into Litematica

1. Pick your Minecraft version, then "Export .litematic".
2. Put the file in the `schematics` folder of your Minecraft instance.
3. In game, open the Litematica menu (`M`), choose "Load Schematics" and load the file.

The placement origin is the middle of the main island, at shore level.
The `.schem` format (Sponge v2) is for WorldEdit, FAWE or Axiom.

## Running it locally

```bash
npm install
npm run dev
```

`npm run build` writes a static version to `dist/`. Everything is computed on your machine, there is no server.
Every push to `main` runs the tests, then updates the online page.

## Layout

| File | Role |
| --- | --- |
| `src/core/shape.ts` | Coastline, relief, underside and spike placement |
| `src/core/generate.ts` | Turning shapes into blocks: rock, veins, vegetation, islets |
| `src/core/trees.ts` | Trees |
| `src/core/blocks.ts` | Block catalogue and properties |
| `src/core/fields.ts` | Settings shown in the panel, and their limits |
| `src/core/presets.ts` | Ready-made styles |
| `src/core/export.ts`, `nbt.ts` | Writing `.litematic` and `.schem` files |
| `src/render/textures.ts` | Loading Minecraft's block textures |
| `src/render/tiles.ts` | Painted look-alikes, used when those cannot be loaded |
| `src/render/mesh.ts`, `scene.ts` | Meshing and Three.js scene |

To add a block: one line in `blocks.ts` and a look-alike in `tiles.ts`. If its texture file has another name or a
biome tint, add it to `SPECIAL_TILES` in `textures.ts`.

## Tests

```bash
npm test
```

Among other things, they check that every island is one solid piece, that nothing would fall or float in game, and
that exported files give back exactly the same blocks.

## Credits

Minecraft's textures belong to Mojang and are not part of this repository: the page loads them from
[misode/mcmeta](https://github.com/misode/mcmeta) when it opens.

Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.
