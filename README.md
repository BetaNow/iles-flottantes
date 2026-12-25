# Floating Islands

Floating island generator for Minecraft, in the browser: live settings, 3D preview, export to Litematica.

**Online: https://betanow.github.io/iles-flottantes/**

The page address holds the seed and every setting, so copying it shares the exact island on screen.

## Mixing materials

Surface, subsoil and rock each take up to eight blocks, with a share for each and a pattern that spreads them:

| Pattern | What it does |
| --- | --- |
| Gradient | Top to bottom, in list order, with adjustable blending |
| Random | Block by block, in proportion to the shares |
| Patches | Clumps of each block, with adjustable size |
| Sun | Like Axiom's Autoshade: faces turned to the sun take the first blocks, shade and hollows the last. The sun's direction and height also move the preview's light. |

## Trying your own build on an island

Drop a `.litematic` anywhere on the page. It is shown with its real block shapes, and the island adapts: land under its
whole base, level ground, no trees in the way, and enough rock below. The ground level is guessed from its
foundations; "Layers below ground" corrects it. The file is read in the browser and never uploaded.

The exported file holds the island and the build together, chests, signs and paintings included, and keeps the
Minecraft version of the build. Untick "Include it in the export" to get the island alone.

Not shown: banner patterns, sign text, paintings and other entities, and water inside waterlogged blocks. They are still exported.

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
| `src/core/layers.ts` | Material layers and their patterns (the sun pattern lives in `generate.ts`) |
| `src/core/fields.ts` | Settings shown in the panel, their limits, and reading older links |
| `src/core/presets.ts` | Ready-made styles |
| `src/core/schematic.ts`, `site.ts` | Reading a `.litematic`, and what the island must do to hold it |
| `src/core/export.ts`, `nbt.ts` | Writing `.litematic` and `.schem` files |
| `src/render/textures.ts`, `mcmeta.ts` | Loading Minecraft's block textures |
| `src/render/shapes.ts`, `special.ts`, `buildmesh.ts` | Shapes of any Minecraft block, for dropped builds |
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

Minecraft's textures and block shapes belong to Mojang and are not part of this repository: the page loads them from
[misode/mcmeta](https://github.com/misode/mcmeta) when it opens.

Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.
