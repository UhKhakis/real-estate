# Address lookup service

A small Cloudflare Worker between the app and [RentCast](https://developers.rentcast.io). It exists so the RentCast key never reaches the browser or this public repository.

- **Who can use it**: only the signed-in owner. It checks the Firebase sign-in's signature, project, expiry and email.
- **Cost guard**: each new address uses two RentCast requests (value and rent). It stops at `REQUEST_CAP`, 50 in any 31 days, because RentCast doesn't stop on its own and charges for extra requests. Requests made with the key anywhere else aren't counted.
- **Repeats**: answers are kept for 30 days, so the same address again is free.
- **Where the count lives**: in the owner's own Firebase data (`users/{uid}/lookups`), written with the owner's sign-in. Cloudflare needs no storage.

## Setup

`worker.js` is one file with nothing to install. In Cloudflare, create a Worker from the Hello World template, replace its code with `worker.js`, and add two secrets under Settings > Variables and Secrets: `RENTCAST_API_KEY` and `OWNER_EMAIL`. Open the Worker's link to check both are set, then paste it into the app's Assumptions page.

Changes here don't reach Cloudflare by themselves. Paste the new code in again.

Test with `node --test` from the top folder.
