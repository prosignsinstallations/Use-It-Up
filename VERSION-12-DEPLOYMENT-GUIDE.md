# Use It Up Version 13 — Deployment Guide

This guide is for the existing Use It Up project. Keep working in the GitHub branch `useit-up-new-features`. Do not merge into `main` until the release candidate has passed live tests.

## 1. Update the GitHub branch and Vercel preview

From the extracted Version 13 folder, update these files in the existing repository:

- Replace `index.html`, `manifest.webmanifest` and `service-worker.js`.
- Add/replace the files inside `assets` from this release. The approved brand artwork is the `*-v12.png` set. Do not reuse old V10/V11 logo files.
- Inside the existing `supabase` folder, add the Version 12 function folders and the V13 migration file. Keep existing project files and older migrations.
- Keep `supabase/schema.sql` as the clean base schema for a new installation. Do not re-run it over an established live database just to deploy this update.

Commit the changes to `useit-up-new-features`. Vercel should create a new Preview deployment from that branch. Open the newest deployment and confirm it is Ready before continuing.

## 2. Apply the database migrations

For the existing project, open Supabase → SQL Editor and run these three files in this exact order:

1. `supabase/migrations/20261202_v11_rewards_and_food_saving.sql`
2. `supabase/migrations/20261202_v12_household_ai_planning_scans.sql`
3. `supabase/migrations/20261203_v13_security_performance_paypal.sql`

Run each whole file as a separate query, in order. V13 hardens function permissions, consolidates duplicate row-security policies, improves policy performance and adds indexes for foreign-key lookups. Do not run `supabase/schema.sql` against an established project. That base schema is for a fresh project only.

The V12 migration assumes the existing base schema contains `public.households`, `public.household_members`, `public.profiles`, `public.is_household_member(uuid)`, `public.pantry_items`, `public.grocery_items` and `public.leftovers`. It also adds a unique one-household-per-user index. If the live database contains duplicate household memberships for one user, the index will fail rather than silently changing that data. Stop and investigate before making manual changes.

The migrations create the reward tables, membership/trial table, household invitations, AI scan quota, meal-plan and budget tables, private kitchen photo storage bucket and policies, plus the supporting functions and realtime publication entries.

## 3. Deploy the Supabase Edge Functions

The files in GitHub are source files. They do not become live Edge Functions just because Vercel deploys the web app. Deploy them to Supabase using the Supabase CLI from the extracted project folder.

On a Mac with Homebrew:

```bash
brew install supabase/tap/supabase
```

Then open Terminal, change into the extracted `Use-It-Up-Version-13-Complete-Clean` folder and run:

```bash
supabase login
supabase link --project-ref iqjawdrekljkazqtxier
supabase functions deploy create-recipes-from-ingredients
supabase functions deploy recognise-kitchen-photo
supabase functions deploy invite-household-member
supabase functions deploy create-plus-checkout
supabase functions deploy cancel-plus-subscription
supabase functions deploy paypal-webhook
```

The PayPal webhook has an additional V13 update: it distinguishes subscription IDs from payment transaction IDs, verifies the subscription against PayPal, checks the configured plan, and ignores events it cannot safely link to a household.

The `supabase/config.toml` file turns JWT verification off only for `paypal-webhook`, because PayPal signs those requests. The other functions should require an authenticated Supabase session.

## 4. Check Supabase secrets and Auth redirect URLs

Never paste secret keys into GitHub, `index.html`, or this guide.

Required/used secrets:

- `GEMINI_API_KEY` for AI recipe generation and kitchen photo recognition.
- `GEMINI_MODEL` is optional; the default is `gemini-2.5-flash`.
- `APP_ORIGIN` must be the current Vercel Preview URL for this branch while testing, then the production URL when promoted.
- PayPal: `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_MODE=sandbox`, `PAYPAL_PLAN_ID` and `PAYPAL_WEBHOOK_ID`.
- Invitation delivery to an already-registered account: `RESEND_API_KEY` and `RESEND_FROM_EMAIL` (a verified sender). New-user invitation delivery uses Supabase Auth email settings.

Supabase Edge Functions normally receive `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` from the project environment. Check the Edge Function secrets page if an invitation or billing function reports missing Supabase configuration.

In Supabase Authentication URL Configuration, add the Vercel Preview URL and the final production URL to the allowed redirect URLs. The invitation and password reset links must be allowed to return to the app.

The Plus plan ID previously supplied for this project is `P-1ML86915DM748850HNMH42WA`. Keep PayPal in Sandbox for testing.

## 5. Supabase Auth hardening

In Supabase Dashboard → Authentication → Security and Protection (password settings), enable **Leaked Password Protection**. This blocks passwords known to have appeared in data breaches. This setting is dashboard-managed and is not changed by the SQL migration.

## 6. PayPal webhook

In PayPal Developer Dashboard, confirm the Sandbox webhook points to:

`https://iqjawdrekljkazqtxier.supabase.co/functions/v1/paypal-webhook`

Subscribe it to the billing subscription activated, re-activated, cancelled, expired and suspended events, and the relevant completed sale/capture payment event. Confirm the webhook ID in Supabase secrets matches this exact Sandbox webhook.

Do not set `PAYPAL_MODE=live` or use live credentials until the Sandbox checkout, activation webhook, renewal/payment webhook and cancellation flow have all been tested.

## 7. End-to-end test checklist

Use a test household and test email addresses. Do not use real PayPal payment details while in Sandbox.

1. Sign in with an existing account. Confirm the household and pantry load.
2. Add, edit, collect and delete a grocery item. Refresh the page and confirm it persists.
3. Add, edit and remove pantry items. Confirm the use-first status and storage location persist.
4. Open the same household on a second account/device. Confirm pantry/list updates appear on both devices.
5. Upload a clear fridge or pantry photo. Confirm the original is saved in the private scan library, AI suggestions appear, and only checked items are saved.
6. Enter a short list of ingredients and generate up to three AI recipes. Confirm quantities, instructions, diet filters and missing ingredients. The AI may return fewer than three when the combination cannot sensibly support three recipes.
7. Open What's for Dinner Tonight and confirm it returns practical suggestions based on the household's ingredients.
8. Log a food-saving action and cook a recipe. Confirm the rewards points and event history update without duplicate awards.
9. Add a meal and estimate its cost. Save the weekly budget. Confirm the household planner loads after refresh.
10. Look up a known barcode. Check the returned item before adding it to the pantry or grocery list.
11. Invite a new email address and accept on a separate browser/account. Confirm the invited person joins the same household. Repeat with an existing account after Resend is configured.
12. Confirm the six-person limit, owner-only invitations, owner-only billing and child/adult role display.
13. Confirm the 14-day trial does not take a payment automatically. After the trial, the owner must explicitly choose Subscribe.
14. Test PayPal Sandbox approval, webhook activation and cancellation. Confirm Plus access remains through the paid-through date after cancellation.
15. Test the responsive layout on a real iPhone and desktop browser, including the photo and barcode camera permissions.

## 8. Known release boundaries

- No direct retailer catalogue or supermarket pricing API is included. The catalogue section links to official retailer pages only.
- Nearby shops and food-support results are map searches, not verified in-app listings.
- The meal budget uses manual estimates.
- Open Food Facts barcode results are subject to its public database coverage. Live camera support varies by browser.
- A successful static code check is not proof of live service connectivity. Complete the checklist above before calling the app production-ready.
