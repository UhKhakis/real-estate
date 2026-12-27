# Scan

The same steps run every Monday and when the person asks for a scan from the dashboard's Scan page.

1. Get the areas and limits: `NODE_USE_ENV_PROXY=1 node scan/scan.js areas`. Skip areas with `on: false`.
2. Search Zillow with the connector (`zillow_property_search`), one ZIP or a few small ones at a time (`"name": "77803, TX"`). Set `homeTypes` to singleFamily, multiFamily, condo and townhome, `salePrice.max` to 400000, and `exclude` to pending, underContract and contingent. Search up to $400,000 even if `maxPrice` is lower, so saved homes above it still get checked.
   - **A search returns at most 100 homes.** If `totalMatchingCount` is higher than `displayResultsCount`, split it by price (`salePrice.min` and `max`) until each part is whole. 77803, 77807 and 77840 need this.
   - Large results are saved to a file for you. Save smaller ones to a file yourself, in the same JSON shape.
3. Put what step 1 printed into `/tmp/settings.json` and add `date` and `covered`: `[{ "zip": "77803", "maxPrice": 400000 }]`. List a ZIP only up to the price where every search below it came back whole. The dashboard marks saved homes missing from a covered ZIP as no longer active, so a wrong entry here mislabels homes. The next step drops any ZIP whose search file was cut off, so pass it only the split searches.
4. Run `node scan/from-zillow.js /tmp/settings.json /tmp/results.json <search files>`. It keeps homes that fit the limits, marks the rest `updateOnly`, uses Fair Market Rent for houses, and prints the homes worth a closer look.
5. For each house it prints, call `get_rent_zestimate` and edit its entry in the results: set `zillowRent` to the estimate, and `rent` to the lower of the estimate and the Fair Market Rent, with `rentBasis` saying which. No estimate means leave `zillowRent` out. Do the same for multi-unit listings, including `updateOnly` ones. **For duplexes to fourplexes the estimate is per unit**, so `rent` is the estimate times the number of units, and only if you know that number. For homes that then clear the target, call `get_zestimate` and set `zillowValue`.
   - The connector gives no HOA, year built, days listed or pending status, and it can't look up a listed home by address. For the few homes that matter, open the listing page. Don't give a condo or townhome a `rent` until you know its HOA (`hoa`).
   - If the connector isn't available, read the area's list pages instead, for example `https://www.zillow.com/bryan-tx-77803/`, then `.../2_p/`. Leave `covered` empty, and say in the report that the connector was missing.
   - Never guess a price, an address, a rent or a status. Leave out what you couldn't read.
6. **Section 8.** Unless `section8` is `false` in the settings, step 4 also prints Section 8 candidates. For each one:
   - Open the listing page for the year built and set `year`. The dashboard treats homes built before 1978 as too much upkeep, and leaves a home with no year as "Worth checking".
   - Put signs of heavy repairs in `notes` in the listing's own terms (as-is, fixer, needs repairs, foundation issues). Those words mark a home as high upkeep.
   - Set `zillowRent` as in step 5. A voucher can't pay more than market rent, and Fair Market Rent alone isn't proof of it. If the ZIP has no Fair Market Rent in `from-zillow.js`, use the estimate as `rent`.
   - For duplexes to fourplexes, write `beds` as `2 x 3/2`, and only if you know each unit's size. Without that the home can't be checked.
   - Add `hoa` for condos and townhomes (`0` counts as unknown here).
   - In the report, name the homes that clear the target as Section 8 rentals apart from the regular ones, and say what still needs confirming.
7. Hand it in: `NODE_USE_ENV_PROXY=1 node scan/scan.js save /tmp/results.json`. Don't commit results.

## Homes the person asks for

When they ask to save a particular home, write one JSON object with `date`, `address`, `city`, `zip`, `type`, `beds`, `sqft`, `year`, `price`, `notes` and `link`, then run `NODE_USE_ENV_PROXY=1 node scan/scan.js add home.json`. Add `"use": "live"` if they might live there, so it isn't scored as a rental. The dashboard saves and stars it, whatever the model says. Outside Brazos County, set `city` to `Outside Brazos County` and put the town in `address`.

Step 1 of the scan prints these homes under `watch`. If one is in a ZIP the scan doesn't cover, look it up and add it to the results with `updateOnly: true`, so its price stays current.

## What the dashboard does with results

The dashboard adds listings that pass or need 20% or less off in the regular model or the Section 8 model (`section8.js`), updates prices on saved homes, flags price cuts, marks saved homes that are no longer active, and shows Zillow's estimates beside the person's own numbers. The scan can't read saved homes, so all of that matching happens in the person's browser.

Two-to-four-unit rents have run $725-$900 per 2-bed unit in 77801, below Fair Market Rent, so use comps there.

The Fair Market Rents (HUD FY2026) are in `from-zillow.js`. For ZIPs it doesn't have, use Zillow's rent estimate.
