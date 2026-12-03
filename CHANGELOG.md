# Changelog

## Version 13.1 — development branch
- Preserved the latest family-first Home and five-destination navigation work.
- Pinned the browser and Edge Function Supabase JS SDK to 2.120.0.
- Synced AI recipe and kitchen-photo Edge Function source with the versions currently deployed in Supabase.
- Kept Gemini 3.5 Flash-Lite as the default model and made it configurable with `GEMINI_MODEL`.
- Added clear membership UI for payment failures and suspended subscriptions.
- Added a PayPal return handler that waits for signed webhook confirmation and warns users not to start duplicate checkouts.
- Hardened PayPal checkout with an atomic household lock, stale-approval reconciliation and missing-membership checks.
- Hardened cancellation with PayPal status verification, retry-safe behaviour and checked database updates.
- Added strict PayPal plan-ID matching and handling for payment success, failure, refund and reversal events.
- Applied safe-category item/storage reminders to photo-scan saves while retaining no-guess rules for higher-risk chilled foods.
- Bumped the PWA service-worker cache to V13.1 and pre-cached local brand assets.
- Updated deployment notes and explicit release gates. Production remains untouched pending tests and user approval.
