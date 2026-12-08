# NO REFLECTION — Asset Manifest

All paths are relative to the project folder (unzip so `./assets` exists). Units: **metres**, Y-up, glTF 2.0 binary (.glb). Every file below was downloaded and verified (sizes checked, every GLB parsed with gltf-transform; characters test-rendered with three.js r-latest in headless Chrome, see `assets/characters_preview_walk.png`).

Licenses: everything is **CC0 1.0** except the fonts (**SIL OFL 1.1**, free to use/embed). See `LICENSES.md`.

## 1. HDRI (`assets/hdri/`) — Poly Haven, CC0

| File | Use | Source |
|---|---|---|
| `assets/hdri/blaubeuren_church_square_1k.hdr` (1.75 MB) | Night town env: snowy European church square with Christmas lights. Use as environment for night reflections/market (NOT as visible background — it contains buildings). | https://polyhaven.com/a/blaubeuren_church_square |
| `assets/hdri/blaubeuren_church_square_2k.hdr` (6.97 MB) | Night town env: snowy European church square with Christmas lights. Use as environment for night reflections/market (NOT as visible background — it contains buildings). | https://polyhaven.com/a/blaubeuren_church_square |
| `assets/hdri/winter_lake_01_1k.hdr` (1.50 MB) | Arrival/dusk sky: overcast snowy sunset, flat snowy horizon (cold blue). Use as scene.environment + background, darken over time. | https://polyhaven.com/a/winter_lake_01 |
| `assets/hdri/winter_lake_01_2k.hdr` (5.99 MB) | Arrival/dusk sky: overcast snowy sunset, flat snowy horizon (cold blue). Use as scene.environment + background, darken over time. | https://polyhaven.com/a/winter_lake_01 |

Load with `RGBELoader` (three/addons/loaders/RGBELoader.js) + `PMREMGenerator`. Use the 1k files for fast preview, 2k for final.

## 2. PBR textures (`assets/textures/<material>/`) — Poly Haven, CC0

Each folder has: `*_diff_<res>.jpg` (albedo, **sRGB**), `*_nor_gl_<res>.jpg` (normal, **OpenGL** convention, linear), `*_arm_<res>.jpg` (**packed AO=R, Roughness=G, Metalness=B**, linear — assign the same texture to `aoMap`, `roughnessMap` and `metalnessMap` of MeshStandardMaterial; aoMap uses uv channel 0 in recent three.js, set `material.aoMap.channel=0` if needed), `*_disp_1k.jpg` (height, optional). All tileable — set `wrapS/wrapT = RepeatWrapping` and choose repeat for ~1–2 m per tile.

| Material folder | Res | Intended use | Source |
|---|---|---|---|
| `assets/textures/blue_plaster_weathered/` | 1k | Saxon house facades (blue) | https://polyhaven.com/a/blue_plaster_weathered |
| `assets/textures/castle_wall_slates/` | 1k | fortified church walls & towers | https://polyhaven.com/a/castle_wall_slates |
| `assets/textures/clay_roof_tiles_02/` | 2k | steep red Saxon roofs | https://polyhaven.com/a/clay_roof_tiles_02 |
| `assets/textures/cobblestone_floor_08/` | 2k | village street & market square | https://polyhaven.com/a/cobblestone_floor_08 |
| `assets/textures/fabric_pattern_07/` | 1k | stall awnings, curtains, rugs, scarves | https://polyhaven.com/a/fabric_pattern_07 |
| `assets/textures/medieval_wood/` | 1k | timber framing, beams, ceiling joists | https://polyhaven.com/a/medieval_wood |
| `assets/textures/old_wood_floor/` | 2k | inn hall & room floor | https://polyhaven.com/a/old_wood_floor |
| `assets/textures/red_plaster_weathered/` | 1k | Saxon house facades (oxblood) | https://polyhaven.com/a/red_plaster_weathered |
| `assets/textures/rock_face/` | 1k | mountain rock, road cuttings, Carpathian cliffs | https://polyhaven.com/a/rock_face |
| `assets/textures/roof_slates_02/` | 1k | church spire / tower roofs | https://polyhaven.com/a/roof_slates_02 |
| `assets/textures/snow_02/` | 2k | fresh snow ground (footprint layer) | https://polyhaven.com/a/snow_02 |
| `assets/textures/snow_field_aerial/` | 1k | distant snowfield / mountain slopes | https://polyhaven.com/a/snow_field_aerial |
| `assets/textures/stair_planks/` | 1k | inn staircase | https://polyhaven.com/a/stair_planks |
| `assets/textures/stone_wall/` | 1k | house plinths, garden walls, inn fireplace | https://polyhaven.com/a/stone_wall |
| `assets/textures/weathered_planks/` | 1k | market stalls, fences, carts | https://polyhaven.com/a/weathered_planks |
| `assets/textures/white_rough_plaster/` | 2k | whitewashed walls, inn interior walls | https://polyhaven.com/a/white_rough_plaster |
| `assets/textures/wood_shutter/` | 1k | window shutters (the slamming wave) | https://polyhaven.com/a/wood_shutter |
| `assets/textures/wool_boucle/` | 1k | coats, blankets, bedspread | https://polyhaven.com/a/wool_boucle |
| `assets/textures/yellow_plaster_02/` | 1k | Saxon house facades (ochre) | https://polyhaven.com/a/yellow_plaster_02 |

## 3. Props (`assets/models/props/`) — Poly Haven, CC0

Size = bounding box W×H×D in metres at scale 1. `minY` ≠ 0 means the origin is not at the base (offset when placing). All materials are PBR with baseColor + normal + ORM maps.

| File | Size (m) W×H×D | minY | Tris | Notes / materials | Source |
|---|---|---|---|---|---|
| `assets/models/props/Barrel_01.glb` (0.8 MB) | 0.563×0.88×0.563 | -0.007 | 2,682 |  Barrel_01[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/Barrel_01 |
| `assets/models/props/boulder_01.glb` (3.9 MB) | 1.272×1.004×1.83 | -0.074 | 66,122 |  boulder_01[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/boulder_01 |
| `assets/models/props/brass_candleholders.glb` (4.2 MB) | 1.053×0.835×0.365 | 0 | 41,936 |  brass_candleholders_03[baseColor,normal,ORM/metalRough]; brass_candleholders_flame[baseColor](BLEND); brass_candleholders_02[baseColor,normal,ORM/metalRough]; b | https://polyhaven.com/a/brass_candleholders |
| `assets/models/props/brass_goblets.glb` (1.7 MB) | 0.453×0.273×0.298 | 0.005 | 9,600 |  brass_goblets_01[baseColor,normal,ORM/metalRough]; brass_goblets_02[baseColor,normal,ORM/metalRough]; brass_goblets_03[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/brass_goblets |
| `assets/models/props/brass_pot_01.glb` (0.5 MB) | 0.302×0.291×0.302 | -0.001 | 3,760 | mulled-wine pot (add steam) brass_pot_01[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/brass_pot_01 |
| `assets/models/props/carved_wooden_plate.glb` (0.5 MB) | 0.272×0.038×0.269 | -0.002 | 2,112 |  carved_wooden_plate[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/carved_wooden_plate |
| `assets/models/props/dead_tree_trunk.glb` (3.1 MB) | 3.051×0.29×0.278 | -0.028 | 101,802 |  dead_tree_trunk[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/dead_tree_trunk |
| `assets/models/props/fir_sapling.glb` (5.1 MB) | 2.742×1.301×0.817 | -0.008 | 45,110 | small fir (decimated); instance & scale 1.5–4× for trees fir_sapling_branches[baseColor,normal,ORM/metalRough]; fir_sapling_twigs[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/fir_sapling |
| `assets/models/props/food_apple_01.glb` (0.5 MB) | 0.098×0.085×0.096 | 0 | 7,012 |  food_apple_01[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/food_apple_01 |
| `assets/models/props/GothicBed_01.glb` (1.3 MB) | 1.494×1.534×2.04 | 0 | 18,745 | the room GothicBed_01[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/GothicBed_01 |
| `assets/models/props/GothicCabinet_01.glb` (1.1 MB) | 1.719×2.361×1.117 | 0 | 12,170 |  GothicCabinet_01[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/GothicCabinet_01 |
| `assets/models/props/GothicCommode_01.glb` (0.7 MB) | 1.201×1.212×0.581 | 0 | 3,897 |  GothicCommode_01[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/GothicCommode_01 |
| `assets/models/props/hanging_picture_frame_01.glb` (0.4 MB) | 0.594×0.841×0.016 | -0.42 | 2,586 | origin at centre hanging_picture_frame_01_glass[baseColor,normal,ORM/metalRough](BLEND); hanging_picture_frame_01_artwork[baseColor]; hanging_picture_frame_01[baseColor,normal,O | https://polyhaven.com/a/hanging_picture_frame_01 |
| `assets/models/props/jug_01.glb` (0.4 MB) | 0.275×0.211×0.168 | 0 | 5,770 |  jug_01[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/jug_01 |
| `assets/models/props/Lantern_01.glb` (3.4 MB) | 0.122×0.294×0.097 | 0 | 33,902 | **HERO HANDHELD LANTERN** (brass + glass, 2k textures). Player carries this; add a flickering PointLight inside. Lantern_01_brass[baseColor,normal,ORM/metalRough](transmission); Lantern_01_glass[baseColor,normal,ORM/metalRough](BLEND) | https://polyhaven.com/a/Lantern_01 |
| `assets/models/props/lantern_chandelier_01.glb` (1.7 MB) | 0.579×0.878×0.575 | -0.865 | 5,971 | hanging lantern chandelier for inn hall (origin at top) lantern_chandelier_01[baseColor,normal,ORM/metalRough]; lantern_chandelier_01_glass[baseColor,normal,ORM/metalRough](BLEND)(transmission); lantern_chandelier_01 | https://polyhaven.com/a/lantern_chandelier_01 |
| `assets/models/props/large_castle_door.glb` (1.4 MB) | 2.012×2.965×0.296 | -0.03 | 12,640 | inn / church door large_castle_door[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/large_castle_door |
| `assets/models/props/mantel_clock_01.glb` (1.6 MB) | 0.342×0.16×0.126 | 0 | 25,721 | room mantel mantel_clock_01[baseColor,normal,ORM/metalRough]; mantel_clock_01_glass[baseColor,normal,ORM/metalRough](BLEND) | https://polyhaven.com/a/mantel_clock_01 |
| `assets/models/props/metal_jug.glb` (0.6 MB) | 0.197×0.288×0.195 | 0 | 6,040 |  metal_jug[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/metal_jug |
| `assets/models/props/ornate_mirror_01.glb` (1.5 MB) | 0.486×0.744×0.026 | -0.411 | 14,246 | **HERO MIRROR** frame (arched, gilded). Only 0.74 m tall: scale ×2.4 for a tall mirror, or mount on a GothicCommode. Its glass is part of the mesh — hide/replace the glass with a `Reflector` plane. ornate_mirror_01[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/ornate_mirror_01 |
| `assets/models/props/painted_wooden_bench.glb` (0.6 MB) | 1.165×0.889×0.497 | 0 | 630 |  painted_wooden_bench[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/painted_wooden_bench |
| `assets/models/props/painted_wooden_nightstand.glb` (0.7 MB) | 0.505×0.616×0.509 | 0 | 470 |  painted_wooden_nightstand[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/painted_wooden_nightstand |
| `assets/models/props/pine_sapling_small.glb` (4.4 MB) | 2.642×1.299×0.77 | -0.015 | 47,040 | small pine (decimated); instance & scale for forest pine_sapling_small_bark[baseColor,normal,ORM/metalRough]; pine_sapling_small_twig[baseColor,normal,ORM/metalRough](MASK) | https://polyhaven.com/a/pine_sapling_small |
| `assets/models/props/pot_enamel_01.glb` (0.6 MB) | 0.263×0.178×0.18 | 0 | 11,416 |  pot_enamel_01[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/pot_enamel_01 |
| `assets/models/props/Rockingchair_01.glb` (0.9 MB) | 0.708×0.995×0.833 | 0.102 | 11,866 |  Rockingchair_01[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/Rockingchair_01 |
| `assets/models/props/round_wooden_table_01.glb` (0.6 MB) | 1.399×1.005×1.399 | -0.001 | 8,640 |  round_wooden_table_01[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/round_wooden_table_01 |
| `assets/models/props/tree_stump_01.glb` (2.0 MB) | 1.426×0.573×1.59 | -0.193 | 41,046 |  tree_stump_01[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/tree_stump_01 |
| `assets/models/props/vintage_grandfather_clock_01.glb` (1.5 MB) | 0.626×2.191×0.427 | 0 | 8,582 | inn hall vintage_grandfather_clock_01[baseColor,normal,ORM/metalRough]; vintage_grandfather_clock_01_glass[baseColor,ORM/metalRough](BLEND) | https://polyhaven.com/a/vintage_grandfather_clock_01 |
| `assets/models/props/vintage_oil_lamp.glb` (0.9 MB) | 0.22×0.802×0.22 | 0 | 7,208 |  vintage_oil_lamp_glass[baseColor,normal,ORM/metalRough](BLEND); vintage_oil_lamp[baseColor,normal,ORM/metalRough]; vintage_oil_lamp_flame[baseColor](BLEND) | https://polyhaven.com/a/vintage_oil_lamp |
| `assets/models/props/wicker_basket_01.glb` (1.3 MB) | 0.383×0.117×0.295 | -0.001 | 22,276 |  wicker_basket_01[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/wicker_basket_01 |
| `assets/models/props/wine_barrel_01.glb` (1.0 MB) | 0.742×0.871×0.756 | 0.001 | 10,820 |  wine_barrel_01[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/wine_barrel_01 |
| `assets/models/props/wine_bottles_01.glb` (2.3 MB) | 0.676×0.331×0.081 | 0 | 28,848 |  wine_bottles_01_glass_orange[baseColor,normal,ORM/metalRough](transmission); wine_bottles_01_seal_cork[baseColor,normal,ORM/metalRough](MASK); wine_bottles_01_w | https://polyhaven.com/a/wine_bottles_01 |
| `assets/models/props/wooden_axe.glb` (0.7 MB) | 0.047×0.63×0.214 | -0.219 | 3,348 |  wooden_axe[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/wooden_axe |
| `assets/models/props/wooden_barrels_01.glb` (3.2 MB) | 4.44×0.957×3.345 | -0.04 | 33,142 |  wooden_barrels_01_barrel01[baseColor,normal,ORM/metalRough]; wooden_barrels_01_barrel02[baseColor,normal,ORM/metalRough]; wooden_barrels_01_pieces[baseColor,nor | https://polyhaven.com/a/wooden_barrels_01 |
| `assets/models/props/wooden_bowl_01.glb` (0.8 MB) | 0.313×0.094×0.309 | 0.001 | 14,122 |  wooden_bowl_01[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/wooden_bowl_01 |
| `assets/models/props/wooden_bucket_01.glb` (0.8 MB) | 0.367×0.55×0.342 | 0 | 5,116 |  wooden_bucket_01[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/wooden_bucket_01 |
| `assets/models/props/wooden_candlestick.glb` (1.7 MB) | 0.097×0.22×0.099 | 0 | 40,000 |  wooden_candlestick[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/wooden_candlestick |
| `assets/models/props/wooden_crate_01.glb` (0.8 MB) | 0.825×0.35×0.409 | -0.008 | 6,576 |  wooden_crate_01[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/wooden_crate_01 |
| `assets/models/props/wooden_crate_02.glb` (0.8 MB) | 0.529×0.464×1.166 | -0.01 | 5,176 |  wooden_crate_02[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/wooden_crate_02 |
| `assets/models/props/wooden_display_shelves_01.glb` (0.5 MB) | 0.372×1.556×1.078 | 0 | 3,174 |  wooden_display_shelves_01[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/wooden_display_shelves_01 |
| `assets/models/props/wooden_lantern_01.glb` (1.6 MB) | 0.221×0.53×0.235 | -0.011 | 8,321 | market/stall/door lanterns wooden_lantern_01[baseColor,normal,ORM/metalRough]; wooden_lantern_01_glass[baseColor,normal,ORM/metalRough](BLEND) | https://polyhaven.com/a/wooden_lantern_01 |
| `assets/models/props/wooden_stool_01.glb` (1.0 MB) | 0.425×0.437×0.442 | 0 | 10,946 |  wooden_stool_01[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/wooden_stool_01 |
| `assets/models/props/wooden_table_02.glb` (0.5 MB) | 1.134×0.8×0.706 | 0 | 196 |  wooden_table_02[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/wooden_table_02 |
| `assets/models/props/WoodenChair_01.glb` (1.2 MB) | 0.688×2.274×0.658 | -0.001 | 19,992 | check scale on load (bbox reports 2.27 m tall) WoodenChair_01[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/WoodenChair_01 |
| `assets/models/props/WoodenTable_01.glb` (0.6 MB) | 1.8×0.549×0.657 | 0 | 952 |  WoodenTable_01[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/WoodenTable_01 |
| `assets/models/props/yellow_onion.glb` (0.6 MB) | 0.072×0.086×0.069 | 0 | 5,444 |  yellow_onion[baseColor,normal,ORM/metalRough] | https://polyhaven.com/a/yellow_onion |

## 4. Animated characters (`assets/models/characters/`) — Quaternius, CC0

Four ready-to-use villagers, each ONE self-contained skinned GLB (outfit + head + eyes + hair + animation clips baked in). Height ≈ 1.8 m, feet at y=0, facing +Z. All share the same 65-bone humanoid rig (bones: `root, pelvis, spine_01..03, neck_01, Head, clavicle/upperarm/lowerarm/hand_l|r, fingers, thigh/calf/foot/ball_l|r`), so clips from any of them work on all four (`AnimationMixer` binds by bone name). Use `SkeletonUtils.clone()` to make many villagers from one file; vary them with material tints (coat colours), scale 0.95–1.05, and added scarves/hats parented to the `Head`/`neck_01` bone. The hair texture reads light grey/white — tint `hair` materials darker (brown/black) for most villagers.

| File | What | 
|---|---|
| `villager_male_peasant.glb` | man, linen shirt + vest, trousers, boots, beard + parted hair |
| `villager_female_peasant.glb` | woman, blouse + laced bodice, boots, hair in buns (use for the mother) |
| `villager_male_hooded.glb` | man in green hooded cloak (tint to dark wool brown/grey), beard |
| `villager_female_hooded.glb` | woman in hooded cloak (tint), use for market women |

**Animation clips in every character (exact names):** `Idle_Loop`, `Walk_Loop`, `Walk_Formal_Loop`, `Idle_Talking_Loop`, `Idle_Torch_Loop`, `Idle_Lantern_Loop`, `Idle_FoldArms_Loop`, `Idle_No_Loop`, `Interact`, `PickUp_Table`, `Hit_Chest`, `Spell_Simple_Enter`, `Sitting_Idle_Loop`, `Walk_Carry_Loop`, `Consume`, `Yes`. Suggested mapping: market walkers → `Walk_Loop`/`Walk_Carry_Loop`; stall keepers → `Idle_Talking_Loop`/`Idle_FoldArms_Loop`; lantern holders → `Idle_Lantern_Loop`; drinking mulled wine → `Consume`; flinch when the player passes → `Hit_Chest` (short) then `Idle_No_Loop`; crossing oneself → `Spell_Simple_Enter` played on the upper body (or procedural right-arm rotation); innkeeper sliding the key → `PickUp_Table`/`Interact`. Root motion is off (move the character yourself along its path, match ~1.3 m/s to Walk_Loop). Crossfade with `action.crossFadeTo(next, 0.4)`.

Built by me from: Modular Character Outfits – Fantasy [Standard] (https://quaternius.com/packs/modularcharacteroutfitsfantasy.html, downloaded from the official itch.io page), Universal Base Characters [Standard] (heads/eyes/hair), Universal Animation Library 1 & 2 [Standard] (clips; rotations + pelvis translation kept). Preview: `assets/characters_preview_walk.png`.

**No dog is included** — build the dog procedurally (see prompt).

## 5. Fonts (`assets/fonts/`) — SIL Open Font License 1.1

| File | Use | Source |
|---|---|---|
| `UnifrakturMaguntia-Book.ttf` | gothic blackletter — title "NO REFLECTION" | https://fonts.google.com/specimen/UnifrakturMaguntia |
| `Cinzel-Variable.ttf` (wght 400–900) | HUD objective text + end credit | https://fonts.google.com/specimen/Cinzel |
| `IMFellEnglish-Regular.ttf` | optional alt serif (signs, inn board) | https://fonts.google.com/specimen/IM+Fell+English |

Load with CSS `@font-face` and wait for `document.fonts.ready` before rendering frames.

## 6. Audio (`assets/audio/`) — real recorded CC0 sound effects
See **`assets/audio/AUDIO_MANIFEST.md`** for every sound (description, duration, loop, source, license). Subfolders: ambience (wind, market murmur), footsteps (snow / wood / stairs, 6 variations each), bells, doors (creaks, open/close, shutter slams), fire (fireplace loop), dog (barks, whimpers), props (key on wood), impacts (sub-rumble swell, thunder, distant boom, whooshes). No music.
