# Repository asset browser

Select **Assets**, next to Changes and History, to browse the current repository's
working-directory files. This is a read-only view; it does not stage or modify files.
Tracked and non-ignored untracked files are included. Use Refresh after external
changes. Search matches full paths; the type filter and folder headings organize
sounds, NBT, models, JSON and other files. Narrow searches with more than 3,000 matches.

- **NBT:** `.nbt`, `.dat`, `.schematic`, `.schem`, `.litematic` files using Java big-endian NBT, raw,
  gzip or zlib compressed. Expand the tag tree or inspect its JSON representation.
  Long values are represented as exact decimal strings. This browser targets Java
  Edition; region containers are not supported.
- **Blockbench:** `.bbmodel` files show textured cube geometry, face/box UVs,
  element rotations and nested group transforms. Embedded PNGs and repository-local
  PNG references load automatically. Drag to orbit, scroll to zoom and right-drag
  to pan. Reset camera and Wireframe controls are available.
- **Java models:** JSON in `assets/<namespace>/models/` offers the same preview,
  including local parent inheritance, texture-variable references, implicit UVs,
  face UV rotations and element rescale. Parent models and referenced textures
  must be present in the repository; vanilla game assets are not downloaded.
- **GeckoLib:** `.geo.json` files preview cube geometry, bone parents/pivots,
  rotations, inflation, mirrored box UVs and per-face UVs. Choose the intended
  PNG in **Texture override** and an `.animation.json` file in **Animation file**.
  Select a clip, play/pause it, scrub its timeline and adjust playback speed.
  Embedded Blockbench animation tracks can also be selected. Numeric position,
  rotation and scale tracks support linear, step and Catmull-Rom interpolation.
  Unsupported easing falls back to linear with a warning. Molang expressions,
  game-side controllers, sound/particle events, meshes, generated-item extrusion
  and animated PNG texture strips are not simulated. The preview flags unsupported
  data. This is a Java/GeckoLib asset viewer, not an in-game rendering emulator.
- **Textures:** PNG files have a pixel-sharp image view and can be selected as
  model texture overrides. The texture filter groups them separately.
- **Sounds:** `.ogg`, `.wav`, `.mp3` and `.flac` files are grouped by folder, with
  native playback, seeking and volume controls. Codec availability depends on Electron.
- **JSON:** `.json` and `.mcmeta` files offer expandable trees and raw text.
  Invalid JSON displays an error alongside the original text.

Previews are limited to regular files of at most 16 MiB. Symlinks resolving outside
the repository are refused. Decompressed NBT is limited to 16 MiB, 100,000 values
and 64 nesting levels. Model previews show up to 2,000 cubes and 512 bones. PNGs
are limited to 8,192 pixels per dimension and 16 million pixels each, with combined
limits of 32 MiB encoded and 32 million pixels decoded. Texture and animation
selectors show the first 1,000 matching paths. Tree nodes show
up to 500 children; raw view retains the full parsed document.
