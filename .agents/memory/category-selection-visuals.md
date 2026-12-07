---
name: Word Hunt category selection visuals
description: Approved layout, artwork, category order and progression states for the category picker.
---

Keep the existing Animal forest background and wooden CATEGORY title artwork. Show categories in a continuous, vertically scrollable two-column grid of large circular buttons. Completed categories are golden with a layered metallic rim and subtle highlight, without crowns; the next available category is white, and locked categories stay visible but faded and disabled.

Preserve all existing category IDs and order. The final sequence is Workshop → Mythology → Kitchen → Transport → Buildings → Weather → School → Insects → Festivals. Keep the requested icons: Animals 🐾, Food 🥗, Kitchen 🍴, Mythology 🐉, Transport ✈️, Buildings 🏢, Weather ⛅, School 🏫, Insects 🦋, and Festivals 🎆.

The Festivals targets intentionally use DUNKIRK for the Dunkirk Carnival,
continuous NEWYEAR and MARDIGRAS, and the user's supplied spelling MASLENISA.
Do not silently correct or rename those targets.

**Why:** The user explicitly supplied these spellings and appended the four
categories after Buildings, without authorizing changes to earlier categories.

Derive all three visual states from the existing saved progression; do not add another unlock system or reset progress. Keep screen redesigns scoped to the category picker and preserve game mechanics, Daily Hunt, ads, audio, and other screens.

**Why:** The user approved the supplied category-selection screenshot and explicitly constrained the redesign to preserve existing artwork, progression, gameplay, and unrelated screens.

**How to apply:** When changing the category picker, reuse its forest and title assets, keep the two-column scroll list responsive, and validate completed/available/locked interaction states against saved progress.
