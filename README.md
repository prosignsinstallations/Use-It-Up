[README.md](https://github.com/user-attachments/files/35741509/README.md)
# Use It Up — Version 12 Consolidated Build

A consolidated development release for the Use It Up household food-saving app.

## What is included

- Updated, non-carrot Use It Up bowl-and-leaf brand mark and wordmark across the sign-in screen, app sidebar, Plus area and PWA icon.
- Warm cream, forest-green and olive styling with a natural kitchen-produce hero image and mobile navigation.
- Supabase email/password authentication, private household data, shared pantry, grocery list and leftovers.
- Household owner/adult/child roles, invitations, membership management and a six-person household cap.
- Household-level 14-day trial and $5.99 AUD monthly PayPal Plus flow. A trial does not automatically charge the household; the owner must actively approve a subscription.
- AI photo recognition for fridge, pantry and freezer images, with original photos stored in a private Supabase Storage bucket and reviewed suggestions before saving.
- AI recipe generation for up to three sensible suggestions, including on-hand and missing ingredient separation, dietary filters and Australian ingredient wording.
- What's for Dinner Tonight suggestions.
- Food-saving event log, points, rewards and household challenges.
- Weekly meal planner and manually estimated grocery budget.
- Retailer catalogue/special links for Woolworths, Coles, ALDI and IGA.
- Map searches for nearby supermarkets, independent food shops, donation points and food-support services.
- Barcode lookup through Open Food Facts, with camera scanning where the browser supports `BarcodeDetector` and a manual barcode fallback.
- Realtime refresh hooks for shared pantry, grocery list, leftovers and meal planning.

## Important external-service limits

This release does **not** include a licensed live retailer price/catalogue feed. Retailer links open each retailer's own catalogue/specials pages; Use It Up does not currently scrape, compare or guarantee live prices.

Nearby shop and donation discovery opens map searches. It is not a curated, independently verified directory. Users must confirm opening hours, stock and food donation acceptance with each organisation.

Meal costs are user-entered estimates, not live retailer prices. Barcode matches depend on Open Food Facts coverage. Camera barcode scanning depends on browser support and permissions.

AI recipes and photo recognition require the Gemini Edge Functions to be deployed and `GEMINI_API_KEY` to be configured as a Supabase secret. AI output is a suggestion, not a food-safety guarantee. Users must inspect food, packaging dates, allergies and suitability before cooking or serving.

Invitation emails to people who already have a Use It Up account require a Resend API key and verified sender. New-user invitations use Supabase Auth email delivery.

PayPal is configured for Sandbox by default. Do not switch it to Live until webhook delivery, approvals, renewals and cancellations have been tested with Sandbox accounts.

## Deployment and test steps

Read `VERSION-12-DEPLOYMENT-GUIDE.md` before deploying. The web code can deploy through the existing Vercel/GitHub branch, but the SQL migrations and Supabase Edge Functions must also be applied to the correct Supabase project.

## Verification performed on this package

- Inline application JavaScript syntax check.
- Service worker JavaScript syntax check.
- Manifest JSON validation.
- Local asset reference check.
- Static HTML ID uniqueness check.
- ZIP archive integrity check.

These are static package checks. They do not replace live Supabase, PayPal, Gemini, browser, iPhone or household multi-account tests. This is a consolidated development release candidate, not a claim of production certification.
