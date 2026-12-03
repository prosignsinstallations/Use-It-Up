# Use It Up product and commercial roadmap

This roadmap distinguishes what is already in the development build from ideas that still need implementation and validation. Do not present planned capabilities as live features.

## Product direction

Use It Up is a family-first kitchen assistant. The grocery organiser uses it to manage food, shopping and the household budget. Teenagers and other household members use it to find snacks and meals, contribute to the shopping list and take part in positive food-saving challenges.

The product promise: **A smarter kitchen. A happier household. Less food wasted.**

The product should reduce household admin, not create another chore. Keep the everyday navigation to Home, My Food, Discover, Shopping and More. Put less-frequent tools under More.

## Development build changes in this release

- Simplified desktop and mobile navigation to five destinations.
- Reframed Home around the household, food discovery, quick actions and a shared family challenge.
- Added a More hub for meal planning, storage and leftovers, rewards, household settings, local resources, help and Plus.
- Clarified that food lifespan reminders are estimates, not use-by or food-safety dates.
- Avoid automatic guesses for higher-risk chilled products such as raw meat, seafood, dairy and leftovers; prompt users to follow the package date and storage instructions.
- Added autocomplete hints to dynamically-created food and shopping forms to reduce password-manager confusion. Browser-specific behaviour still requires manual testing.

## Priority 1: Make the core loop effortless

1. Test sign-up, sign-in, household invitations and shared permissions.
2. Test adding, editing and removing pantry and grocery items on desktop and mobile.
3. Test barcode lookup and camera scanning on supported mobile browsers.
4. Add a clear unpack-shopping flow: scan, confirm product, choose storage, read or enter the printed date when applicable, save, scan next.
5. Add receipt photo import with a review-and-confirm step. Product matching and quantities must never be silently assumed.
6. Add date-label OCR as a prefill only. The user confirms the date and whether it is Use By or Best Before.
7. Improve food lifecycle tracking: purchased, opened, partially used, cooked, leftover, frozen, used or discarded.

## Priority 2: Personalised household usefulness

- Learn household purchase and consumption patterns only from actions users choose to record.
- Let people mark approximate quantities such as half a packet or two servings remaining.
- Build a quick "I'm hungry" experience with snack, lunch and simple meal suggestions.
- Add leftover portions and sensible reminders, with safe storage guidance.
- Let household members rate and save recipes.
- Improve dinner recommendations using food that needs attention, time available, household preferences and servings.
- Keep manual entry available as a fallback.

## Food-date and safety principles

- A normal retail barcode identifies a product; it usually does not encode the individual pack's printed date.
- Use GS1 2D date fields only when the scanned code actually contains them and the parser has been tested.
- Keep Use By, Best Before, estimated freshness, opened-on and frozen-on concepts distinct in the data model and interface.
- Never replace a printed Use By date with an AI estimate.
- Never label an estimate as a safety guarantee.
- For raw meat, seafood, dairy and ready-to-eat leftovers, follow package instructions and authoritative food-safety guidance.
- Store the estimate's source, confidence and last-updated date once the data model supports it.

## Family and teen experience

- One household database with role-appropriate experiences, not separate apps.
- Adult/owner controls for invitations, household membership and subscription.
- Teen-friendly Discover experience: quick snacks, easy meals, realistic preparation times and clear steps.
- Shared shopping list with one-tap "add it" actions.
- Family challenges reward meaningful food-saving actions, not app opens or excessive engagement.
- Avoid public leaderboards, location exposure, direct messaging between minors and behavioural advertising to children.
- Collect only the personal data needed to operate the household. Review Australian privacy, child-safety and consumer-law obligations before public launch.

## Commercial model to validate

### Free household tier
Keep the core habit loop genuinely useful: shared shopping list, a modest food inventory, manual date reminders, basic recipe discovery and basic household participation. A useful free tier supports adoption and word of mouth.

### Use It Up Plus
Test the existing AUD $5.99/month household price rather than assuming it is proven. Potential premium value:
- Higher fair-use limits for AI photo and receipt scans.
- More personalised recipe generation and meal planning.
- Household food-waste and spending insights.
- Advanced food-lifespan preferences and history.
- Convenience automations that materially reduce data entry.

Keep essential food-safety information, core inventory access and existing household data available on Free. Clearly disclose trial and renewal terms. Do not charge for a feature until it works reliably.

### Later revenue opportunities
1. Clearly disclosed affiliate links for relevant kitchen products or grocery services, without letting commissions distort recommendations.
2. Retailer partnerships for opt-in shopping links, verified offers or loyalty integrations. Do not promise live price comparisons until a licensed feed exists.
3. Sponsored recipes or ingredient placements only when visibly labelled, relevant and never targeted to minors.
4. A business offering for grocers, food brands, councils or community organisations to support measurable food-waste reduction, after consumer retention is proven.
5. Aggregated, de-identified impact reporting only with privacy review and appropriate consent. Never sell identifiable household food or behaviour data.

Do not launch with intrusive advertising. Trust and retention come first.

## Success measures

Track product usefulness, not vanity metrics:
- Percentage of new households that add their first food item.
- Percentage that get a useful recipe in their first session.
- Weekly active households and active household members.
- Grocery list contributions per household.
- Food items recorded as used before disposal.
- Receipt/barcode scan completion and correction rates.
- Retention at 7, 30 and 90 days.
- Free-to-Plus conversion, trial conversion and cancellation reasons.
- Support issues, failed scans and date-correction rates.

Measure money saved as an estimate based on user-entered or validated values. Clearly label it as an estimate.

## Release gates

- Keep all work on the development branch until preview testing is complete.
- Do not merge to main or promote production without explicit approval.
- Test desktop and mobile layouts, authentication, household isolation, RLS, storage uploads, recipe generation, barcode lookup and payment Sandbox flows.
- Confirm any required Supabase migration and Edge Function deployment before relying on a new backend capability.
- Never claim PayPal Live or end-to-end subscription behaviour is verified until a complete Sandbox lifecycle test passes.
