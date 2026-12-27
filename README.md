# Real estate: rental deal dashboard

Saved homes, a cash flow calculator, a deal pipeline with a closing checklist, weekly scan areas and a portfolio tracker, behind an email and password. Plain HTML, CSS and JavaScript with no build step, served by GitHub Pages.

**No deal data or passwords belong in this repository.** Homes, offers and settings live in a Firebase database that only the signed-in account can read. A password check inside a static site can't protect anything on its own, which is why the login and data sit outside the repository.

## Firebase setup (free Spark plan)

1. Create a project in the [Firebase console](https://console.firebase.google.com/).
2. **Authentication**: turn on Email/Password, add your user, then turn off sign-ups under Settings > User actions.
3. **Firestore Database**: create it in production mode, then paste `firestore.rules` into the Rules tab and publish.
4. **Project settings**: add a web app and copy its settings into `config.js`. These are identifiers, not secrets.

With `config.js` set to `null`, the app runs without a login and saves in that browser only.

## Files

- `model.js`: the deal math. Test it with `node --test`.
- `section8.js`: the Section 8 model. Same loan, costs and target as `model.js`, with the rent a voucher would pay and an upkeep check.
- `store.js`: sign-in, and where data is read and saved.
- `config.js`, `firestore.rules`: the Firebase connection and who may read what.
- `scan-merge.js`, `scan/`: how the weekly scan reads Zillow and how its results become saved homes.
- `steps.js`: the closing checklist text.
- `app.js`, `style.css`, `index.html`: the pages.
- `lookup.js`, `lookup-service/`: fills in a home from its address, using RentCast.

Rates, taxes and insurance are estimates. Check them against real quotes before making an offer.
