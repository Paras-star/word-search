---
name: Ad placement and evidence constraints
description: Preserve interruption safeguards and distinguish Android device evidence from mocked ad tests.
---

Do not relax interstitial frequency or timing safeguards to force impressions. Interstitials must not interrupt active puzzles or the dumpling reward sequence.

**Why:** The user explicitly requires optional advertising that preserves the existing game experience and consent/privacy behavior.

**How to apply:** Keep showing confined to safe post-puzzle navigation. Loading/retry callbacks may prepare an ad, but must not independently present it.

For an eligible normal puzzle reward, both Collection and Continue attempt the same guarded interstitial transition after the reward is saved. Results navigation must not create another interstitial; preserve the existing eligibility, consent, frequency, cooldown, loading, and failure safeguards.

**Why:** The user explicitly requested an interstitial before both reward destinations while keeping the existing frequency caps and safe navigation behavior.

**How to apply:** Count validated eligible completions once, retain distinct-puzzle deduplication, save the selected reward before showing, route only to the tapped destination after any ad outcome, and cancel pending presentation when its originating screen is left. Keep Daily/excluded routes ad-free and do not show an ad inside the reveal or again on Results.

Do not assume the reported zero-impression problem was caused by bypassing Results. The user reported completing at least three puzzles in one uninterrupted session lasting over two minutes, tapping Continue to reach normal Results, and then Next Level or Play Again without an interstitial.

**Why:** That Android-device reproduction specifically excludes the earlier routing-bypass explanation for the user's test.

**How to apply:** Treat this as a reported reproduction, not proof of runtime readiness or consent. Require native load/show/skip diagnostics to identify the actual blocker; passing mocked tests or web previews does not prove Android impressions occurred.
