USE IT UP - DESIGN REFINEMENT V9
================================

This package is based on the latest useit-up-new-features branch supplied by the user.

Included:
- Refined premium/editorial green-and-cream visual system.
- More consistent navigation, card spacing, typography and responsive layouts.
- Compact two-column food inventory cards on desktop and mobile where space permits.
- More polished recipe cards and ingredient finder presentation.
- "Create something from what you have" entry point.
- Australian language conventions retained in the interface.
- Service-worker cache version bumped to v9.

Important exclusions and dependencies:
- No automatic shopping-list removal or automatic suggestion that a household needs more of an item has been added. The app does not make that judgement.
- The AI recipe creator button calls the Supabase Edge Function named create-recipes-from-ingredients. That function is not included in this frontend-only source package, so AI-generated recipe creation will show a clear service-not-connected message until the function is built, configured with a server-side Gemini API key, deployed and tested.
- The existing recognise-kitchen-photo Edge Function is not included in the supplied project ZIP. The Gemini model error cannot be repaired by changing index.html alone. Its deployed source, model access and server-side secrets need to be checked separately.
- This package does not implement or certify household-wide billing, family sharing, real-time catalogue feeds, live price comparisons or a verified donation directory. Existing integrations and database schema are preserved.
- The existing Supabase schema.sql has not been changed.

Upload the files in this package to the useit-up-new-features branch for preview testing. Do not merge to main until the preview and backend dependencies have been tested.
