# Use It Up Version 13.1 — Deployment and Verification Guide

## Source and deployment status
- GitHub repository: `prosignsinstallations/Use-It-Up`
- Development branch: `useit-up-new-features`
- Production branch: `main`
- Supabase project ref: `iqjawdrekljkazqtxier`
- Vercel project: `useitup`

The latest development-branch Vercel Preview is Ready. Production is still on the older `main` branch. The product roadmap explicitly requires development-branch testing and explicit approval before production promotion.

The app is a static HTML/CSS/JavaScript PWA. Vercel's successful static deployment does not run an npm build or validate browser-side behaviour.

**Important:** the Vercel Preview currently uses the same Supabase project as Production. It is not an isolated database. Do not perform destructive tests or real payment tests in Preview. Use a dedicated test Supabase project/branch before full end-to-end testing.

## Existing Supabase database
The existing Supabase project is active and healthy. The expected household, pantry, grocery, leftovers, meal planning, rewards, invitations, scan-quota and membership tables are present. Row Level Security is enabled on the public tables. The `uiu-images` Storage bucket is private and accepts JPG, PNG and WebP files up to 8 MB.

The V13 security/performance migration is recorded in Supabase migration history. The V11/V12 schema objects are present in the live database, but those earlier migrations are not listed in the migration ledger. They appear to have been applied outside the tracked migration history.

**Do not re-run the V11, V12 or V13 SQL files against the existing database just to update the website.** Do not run `supabase/schema.sql` against an established database. It is a base schema for a new project.

For a brand-new Supabase project only:
1. Apply `supabase/schema.sql`.
2. Apply the V11, V12 and V13 migration files in order.
3. Deploy all six Edge Functions.
4. Configure Auth redirect URLs, Storage and secrets.
5. Run the test checklist before connecting real households.

## Supabase Edge Function source
The GitHub AI recipe and kitchen-photo function sources are synchronised with the currently deployed Supabase versions. They use Gemini 3.5 Flash-Lite and retry transient Gemini failures.

The six functions are `create-recipes-from-ingredients`, `recognise-kitchen-photo`, `invite-household-member`, `create-plus-checkout`, `cancel-plus-subscription` and `paypal-webhook`.

The PayPal source includes an atomic checkout lock, stale approval reconciliation, idempotent cancellation, strict plan-ID matching and payment-failure/refund/reversal handling.

Do not deploy updated billing functions to the shared production Supabase project until tested against a separate test project/branch. Deploying Edge Functions changes live behaviour even when the website is only in Preview.

## Supabase secrets
Never put secret values in GitHub, the website source or this guide. Required/used secret names:
- `GEMINI_API_KEY`
- `GEMINI_MODEL` (optional; default `gemini-3.5-flash-lite`)
- `APP_ORIGIN`
- `PAYPAL_CLIENT_ID`
- `PAYPAL_CLIENT_SECRET`
- `PAYPAL_MODE=sandbox`
- `PAYPAL_PLAN_ID`
- `PAYPAL_WEBHOOK_ID`
- `RESEND_API_KEY` and `RESEND_FROM_EMAIL` for invitations to existing accounts

Supabase supplies `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions. Check that required secrets exist without copying their values into chat or GitHub. Keep PayPal in Sandbox.

## Auth security
Supabase's Security Advisor reports **Leaked Password Protection Disabled**. Enable it in Supabase Dashboard → Authentication → Security and Protection (password settings). This is dashboard-managed, not a SQL migration.

The Security Advisor also flags ten authenticated SECURITY DEFINER functions. Review the function bodies and grants before changing them; the V13 migration exposes only the household/RLS RPCs intended for authenticated calls. Do not broadly grant execute to new SECURITY DEFINER functions.

## PayPal Sandbox
Webhook endpoint:
`https://iqjawdrekljkazqtxier.supabase.co/functions/v1/paypal-webhook`

Confirm the Sandbox webhook ID stored in Supabase matches the PayPal webhook configured for this endpoint. Subscribe to the applicable lifecycle and payment events:
- Subscription activated, re-activated, cancelled, expired and suspended.
- Subscription payment succeeded and failed.
- Sale completed, refunded and reversed.
- Capture completed and denied where applicable.

Use a PayPal Sandbox buyer account, not a personal PayPal account or real card. The database currently has no recorded PayPal webhook events, so the billing lifecycle remains unverified.

## End-to-end verification checklist
Use test accounts and a separate test database.

### Accounts and household
1. Sign up and sign in with email/password.
2. Confirm the household is created once and survives refresh.
3. Invite a new email and accept on a second account.
4. Test an existing-account invitation after Resend is configured.
5. Confirm owner/adult/child roles and owner-only actions.
6. Confirm the six-person limit and member removal.
7. Confirm a household member cannot read another household's data.

### Pantry and shopping
8. Add, edit, move and delete pantry items.
9. Add, edit, collect and delete grocery items.
10. Add and remove leftovers.
11. Confirm changes persist after refresh and appear on a second device.
12. Test reminders across fridge, pantry and freezer. Higher-risk chilled foods must prompt users to follow packaging dates and storage instructions rather than invent a safety date.

### AI and food features
13. Scan a clear kitchen photo. Confirm the original is private and only reviewed items are saved.
14. Confirm safe-category photo scans use the app's rough item/storage reminder when saved; high-risk chilled items do not get guessed dates.
15. Confirm the free monthly scan limit and Plus allowance.
16. Generate recipes. Confirm six to eight sensible options when ingredients genuinely support them; fewer are acceptable when explained.
17. Test dietary filters, metric amounts, serving adjustments and missing ingredients.
18. Test baby and pet categories carefully. Pet recipes must be occasional treats, never complete diets, and unsafe ingredients must be filtered.
19. Test What's for Dinner Tonight.
20. Record food-saving actions and cooked recipes. Confirm points, streaks, badges and challenges update without duplicate rewards.
21. Add meal plans and a weekly budget; confirm totals persist.
22. Test known barcodes and manual fallback.

### Billing
23. Confirm the 14-day trial does not charge automatically.
24. Start a Sandbox checkout as household owner and approve with the Sandbox buyer.
25. Confirm activation links the subscription to the correct household and grants Plus.
26. Confirm successful renewal/payment extends `paid_through`.
27. Confirm failed payment sets `past_due` and the app shows a clear warning.
28. Confirm refund/reversal removes Plus entitlement.
29. Cancel renewal. Confirm cancellation is idempotent and Plus access remains only through the confirmed paid-through date.
30. Confirm concurrent checkout attempts cannot create duplicate subscriptions and abandoned approvals can be reconciled.
31. Confirm invalid signatures and unrelated plan IDs are rejected.

### Release and devices
32. Test desktop Chrome/Safari and mobile Safari/Chrome.
33. Install the PWA and confirm the V13.1 cache replaces V12.
34. Confirm icons, hero image, offline shell and app update behaviour.
35. Review Vercel and Supabase logs after testing.
36. Only after all checks pass and the user explicitly approves, merge the development branch to `main` and promote Production.

## Known product boundaries
- No licensed live supermarket price/catalogue API is connected; retailer links open external catalogue pages.
- Meal costs are manually estimated.
- Nearby shop and food-support discovery uses map searches, not a curated verified directory.
- Barcode lookup depends on Open Food Facts coverage.
- Receipt photo import, date-label OCR and full food lifecycle tracking are planned, not current features.
- AI suggestions are not food-safety or medical advice.
- Suggested use reminders are approximate and never replace supplier use-by/best-before dates or storage directions.
