USE IT UP - ENHANCED INTERACTIVE PROTOTYPE

Open index.html in a modern browser. For PWA installation and service worker caching, host the folder on HTTPS or localhost.

Now working in this prototype:
- Responsive desktop/mobile layout
- Grocery list: add, tick collected, untick, delete, search and filter
- Fridge/pantry/freezer inventory: add, remove, search and filter
- Inventory dates stored as actual dates and shown as Today/Tomorrow/In N days
- Storage suggestions added for common ingredients
- Reminder list in Storage & leftovers
- Browser notification permission and due-item notifications while the app is open
- Recipe collection and filters: easy, slow cooker, high protein, lower calorie, dairy-free, vegan
- Recipe details, household serving count and add missing recipe ingredients to grocery list
- Photo upload preview, plus a manual ingredient confirmation field to add what the user sees
- Household size, storage tips and leftovers log
- Local browser persistence

Still requires external services:
1. AI photo recognition: needs a secure server-side vision API. Never put a private AI API key in browser JavaScript.
2. Live family sharing: needs user accounts, a cloud database, household membership and row-level security. Local browser storage cannot sync separate phones.
3. Reliable background/push reminders: needs a hosted PWA push service and server-side scheduling. Current browser reminders are delivered when the app is open and browser permission is granted.
4. Real family invitations and permissions: need backend authentication.
5. Production deployment: HTTPS hosting, privacy policy, tested security and food-safety review.

Important:
- Sample recipe content and storage suggestions are starter guidance, not medical or definitive food-safety advice.
- Food dates are user-entered. Do not assume a printed use-by date from a photo.
- The photo feature does not yet automatically identify ingredients. The manual ingredient confirmation is functional.
- Shared family data is not live yet.
