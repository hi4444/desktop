# Repository asset browser

Select **Assets**, next to Changes and History, to browse the current repository's
working-directory files. This is a read-only view; it does not stage or modify files.
Tracked and non-ignored untracked files are included. Use Refresh after external
changes. Search matches full paths; the type filter and folder headings organize
sounds, NBT, models, JSON and other files. Narrow searches with more than 3,000 matches.

- **NBT:** `.nbt`, `.dat`, `.schematic`, `.schem`, `.litematic` files using Java big-endian NBT, raw,
  gzip or zlib compressed. Expand the tag tree or inspect its JSON representation.
  Long values are represented as exact decimal strings. Bedrock little-endian NBT
  and region containers are not supported.
- **Blockbench:** `.bbmodel` files show cube geometry with rotation, tilt and zoom
  controls, plus the complete structured/raw document. The geometry preview applies
  element rotations but does not render group transforms, textures, meshes or animations.
- **Sounds:** `.ogg`, `.wav`, `.mp3` and `.flac` files are grouped by folder, with
  native playback, seeking and volume controls. Codec availability depends on Electron.
- **JSON:** `.json` and `.mcmeta` files offer expandable trees and raw text.
  Invalid JSON displays an error alongside the original text.

Previews are limited to regular files of at most 16 MiB. Symlinks resolving outside
the repository are refused. Decompressed NBT is limited to 16 MiB, 100,000 values
and 64 nesting levels. Model previews show up to 2,000 elements. Tree nodes show
up to 500 children; raw view retains the full parsed document.
