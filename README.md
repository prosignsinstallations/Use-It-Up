# Use It Up — Version 13.1 Development Candidate

Use It Up is a family-first household kitchen assistant for reducing food waste, planning meals and coordinating grocery shopping. The grocery organiser manages the pantry, shopping and household budget; teenagers and other household members can find snacks and meals, contribute to shopping and join positive food-saving challenges.

**Product promise:** A smarter kitchen. A happier household. Less food wasted.

## Current architecture
- Static, mobile-first web app and installable PWA hosted on Vercel.
- GitHub source: `prosignsinstallations/Use-It-Up`; development branch: `useit-up-new-features`.
- Supabase Auth, Postgres, Row Level Security, private Storage and Edge Functions.
- Gemini 3.5 Flash-Lite for ingredient-based recipes and kitchen-photo recognition.
- PayPal Subscriptions for the optional Use It Up Plus plan.

## Included in the development build
- Family-first Home screen and five everyday destinations: Home, My Food, Discover, Shopping and More.
- More hub for meal planning, storage/leftovers, rewards, household settings, local resources, help and Plus.
- Shared pantry for fridge, freezer and pantry items.
- Shared grocery list, leftovers and household activity.
- Household owner/adult/child roles, invitations and a six-person household limit.
- Use-first reminders with rough item-and-storage estimates for suitable products. No automatic date guesses for higher-risk chilled foods such as raw meat, seafood, dairy, eggs and leftovers. Users are prompted to follow packaging dates and storage instructions.
- AI kitchen-photo recognition. People review suggestions and choose which items to save.
- AI recipe generation: aim for six to eight genuinely suitable recipes when ingredients support that many; return fewer rather than pad with implausible or repetitive ideas. Dinner mode returns up to three ideas.
- Dietary filters, metric quantities, Australian ingredient wording, on-hand/missing ingredient separation and serving-size adjustment.
- What's for Dinner Tonight suggestions.
- Food-saving actions, points, streaks, badges and household challenges.
- Weekly meal planner and manually estimated grocery budget.
- Barcode lookup through Open Food Facts, with camera support where the browser allows it and a manual fallback.
- Retailer catalogue/special links for Woolworths, Coles, ALDI and IGA.
- Map searches for nearby supermarkets, independent food shops, donation points and food-support services.
- Household photo library stored in a private Supabase Storage bucket with signed URLs.

## Use It Up Plus
- Optional household-level subscription: $5.99 AUD per month.
- 14-day trial. The trial does not automatically charge the household. The owner must actively approve a PayPal subscription.
- Household sharing for up to six people.
- Expanded AI kitchen scanning and AI recipe creation.

PayPal remains in Sandbox until checkout, activation, successful payment/renewal, failed payment, reversal/refund and cancellation have all been tested. Do not enter real payment details in Sandbox.

## Food-date and safety guidance
Suggested reminders are planning prompts, not expiry or food-safety determinations. The app does not replace a printed Use By or Best Before date, supplier instructions or safe storage practice. In Australia, food should not be eaten after its Use By date and perishable food should be kept at 5°C or colder. See [FSANZ date-marking guidance](https://www.foodstandards.gov.au/consumer/labelling/dates) and [storing food safely](https://www.foodstandards.gov.au/business/food-safety/storing-food-safely).

## Planned, not yet included
The product roadmap identifies these as future work, not live features:
- Receipt photo import with review and confirmation.
- Date-label OCR as a prefill that the user confirms.
- Full food lifecycle tracking: purchased, opened, partially used, cooked, leftover, frozen, used or discarded.
- A quick "I'm hungry" snack/lunch/simple-meal experience.
- Household purchase/consumption insights based only on actions people choose to record.
- Recipe ratings/saving and richer leftover-portion tracking.

## External-service limits
- There is no licensed live supermarket price/catalogue feed. Retailer links open each retailer's own catalogue or specials pages; Use It Up does not scrape, compare or guarantee live prices.
- Meal costs are user-entered estimates, not live retailer prices.
- Nearby shop and donation discovery opens map searches. It is not a curated, independently verified directory.
- Barcode matches depend on Open Food Facts coverage.
- Camera barcode scanning depends on browser support and permissions.
- AI output is a suggestion, not a food-safety, medical or allergy guarantee. Always check packaging, labels, allergies and suitability.
- Pet recipes, where requested, are occasional treats only and never complete diets.

## Deployment and verification
Read [Version 13.1 Deployment Guide](VERSION-13.1-DEPLOYMENT-GUIDE.md).

The Version 13.1 development branch is the release candidate. Production remains on the older `main` branch and must not be promoted without explicit approval and passing the release checklist. The Vercel Preview currently connects to the existing Supabase project, so it is not an isolated test environment. Avoid destructive or payment tests in Preview until a separate test database is available.

The Supabase project is healthy, the public tables have Row Level Security enabled, and kitchen images are stored privately. Leaked Password Protection is still disabled and must be enabled in Supabase Authentication settings. The PayPal webhook event table is empty, so the Sandbox payment lifecycle has not yet been proven.

Vercel's static deployment readiness and JavaScript syntax checks do not replace real browser, household multi-account, Gemini, PayPal and mobile-device testing. Do not describe this release as production-certified until those tests pass.
