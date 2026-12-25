# Address lookup service

A small Cloudflare Worker between the app and [RentCast](https://developers.rentcast.io). It exists so the RentCast key never reaches the browser or this public repository.

- **Who can use it**: only the signed-in owner. It checks the Firebase sign-in's signature, project, expiry and email.
- **Cost guard**: each new address uses two RentCast requests (value and rent). It stops at `REQUEST_CAP`, 50 in any 31 days, because RentCast doesn't stop on its own and charges for extra requests. Requests made with the key anywhere else aren't counted.
- **Repeats**: answers are kept for 30 days, so the same address again is free.

## Setup

The app's Assumptions page has the steps. Cloudflare asks for two secrets, `RENTCAST_API_KEY` and `OWNER_EMAIL`. To change one later: Workers & Pages > rental-address-lookup > Settings > Variables and Secrets.

The setup button copies this folder into a new repository in your GitHub account and deploys from that copy, so later changes here need copying there too.

Test with `node --test` from the top folder.
