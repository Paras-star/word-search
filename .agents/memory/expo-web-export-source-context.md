---
name: Expo web export source context
description: How to validate an Expo web export without relying on a detached archive copy.
---

For authoritative Expo web output, export from the active workspace artifact and direct generated files to a temporary output directory.

**Why:** An archived copy that reused workspace dependencies produced Results route code without the current transparent ScrollView style, even though its copied source was current. Exporting from the active workspace produced the correct style and image asset.

**How to apply:** Run the web export from the active artifact root with an output directory outside the workspace. Inspect the built route and serve that export for browser checks. Do not trust an archive-copy bundle until you confirm it includes the current route implementation.
