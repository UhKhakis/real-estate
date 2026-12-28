// Address lookup service. It keeps the RentCast key out of the website: the app sends an address and
// the owner's sign-in, this checks both, asks RentCast, and sends back the few facts the app uses.
// It runs on Cloudflare's free plan and stops itself before RentCast's free requests run out.
// Needs two secrets in Cloudflare: RENTCAST_API_KEY and OWNER_EMAIL.
const APP = 'https://uhkhakis.github.io';
const FIREBASE_PROJECT = 'real-estate-dd627';
// Most RentCast requests in any 31 days in a row, so it holds whichever day RentCast's billing starts on.
// The free plan includes 50, then charges for each one.
const REQUEST_CAP = 50;
const RENTCAST = 'https://api.rentcast.io/v1';
const GOOGLE_KEYS = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const DAY = 86400000;
const WINDOW = 31 * DAY;
const KEEP_ANSWERS = 30 * DAY;

class Refusal extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// ---- who is asking ----
let keys = { list: [], until: 0, at: 0 };

async function googleKey(kid) {
  const find = () => keys.list.find(k => k.kid === kid);
  const now = Date.now();
  if (now > keys.until || (!find() && now - keys.at > 5 * 60000)) {
    const res = await fetch(GOOGLE_KEYS);
    if (!res.ok) throw new Refusal(503, "Your sign-in couldn't be checked. Try again in a minute.");
    const age = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') || '')?.[1] || 300);
    keys = { list: (await res.json()).keys || [], until: now + age * 1000, at: now };
  }
  return find();
}

const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const part = s => JSON.parse(new TextDecoder().decode(bytes(s)));

// Follows Firebase's rules for checking an ID token without its Admin SDK.
async function checkOwner(request, env) {
  const no = new Refusal(401, 'Sign in again, then retry the lookup.');
  const pieces = (/^Bearer (.+)$/.exec(request.headers.get('authorization') || '')?.[1] || '').split('.');
  if (pieces.length !== 3) throw no;
  let head, claims, signature;
  try { head = part(pieces[0]); claims = part(pieces[1]); signature = bytes(pieces[2]); } catch (e) { throw no; }
  if (head?.alg !== 'RS256' || !head.kid || !claims) throw no;
  const jwk = await googleKey(head.kid);
  if (!jwk) throw no;
  const rsa = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e }, rsa, false, ['verify']);
  if (!await crypto.subtle.verify(rsa, key, signature, new TextEncoder().encode(`${pieces[0]}.${pieces[1]}`))) throw no;
  const now = Date.now() / 1000, slack = 60;
  if (claims.aud !== FIREBASE_PROJECT || claims.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT}`) throw no;
  if (!(claims.exp > now - slack) || !(claims.iat <= now + slack) || !(claims.auth_time <= now + slack) || !claims.sub) throw no;
  // The weekly scan has its own account in the same project, so being signed in isn't enough.
  const owner = (env.OWNER_EMAIL || '').trim().toLowerCase();
  if (!owner) throw new Refusal(503, 'The lookup service has no owner email yet. Add OWNER_EMAIL in Cloudflare.');
  if (String(claims.email || '').toLowerCase() !== owner) throw new Refusal(403, "This account can't use address lookup. OWNER_EMAIL in Cloudflare must match your sign-in email.");
  return { uid: claims.sub, token: pieces.join('.') };
}

// ---- what comes back from RentCast ----
const some = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));
const comp = c => some({
  address: c.formattedAddress, price: c.price, beds: c.bedrooms, baths: c.bathrooms, sqft: c.squareFootage, year: c.yearBuilt,
  miles: c.distance, active: c.status === 'Active', seen: String(c.lastSeenDate || '').slice(0, 10),
});
function trim(kind, d) {
  const p = d.subjectProperty || {}, [amount, low, high] = kind === 'value' ? [d.price, d.priceRangeLow, d.priceRangeHigh] : [d.rent, d.rentRangeLow, d.rentRangeHigh];
  return {
    property: some({
      address: p.formattedAddress, street: [p.addressLine1, p.addressLine2].filter(Boolean).join(' '), city: p.city, state: p.state, zip: p.zipCode, county: p.county,
      type: p.propertyType, beds: p.bedrooms, baths: p.bathrooms, sqft: p.squareFootage, lot: p.lotSize, year: p.yearBuilt,
      soldOn: String(p.lastSaleDate || '').slice(0, 10), soldFor: p.lastSalePrice,
    }),
    estimate: some({ amount, low, high }),
    comps: (d.comparables || []).slice(0, 5).map(comp),
  };
}

const PATHS = { value: '/avm/value', rent: '/avm/rent/long-term' };
function explain(status) {
  if (status === 400 || status === 404) return new Refusal(404, "RentCast couldn't find that address. Check the street, city and ZIP.");
  if (status === 401) return new Refusal(502, "RentCast didn't accept the key. Check RENTCAST_API_KEY in Cloudflare.");
  if (status === 403) return new Refusal(502, "RentCast refused the request. Check that your RentCast plan is active and the key isn't restricted.");
  return new Refusal(502, 'RentCast is having trouble. Try again in a few minutes.');
}

async function ask(kind, address, env) {
  let res;
  try {
    res = await fetch(`${RENTCAST}${PATHS[kind]}?${new URLSearchParams({ address })}`, { headers: { 'X-Api-Key': env.RENTCAST_API_KEY.trim(), accept: 'application/json' }, signal: AbortSignal.timeout(25000) });
    if (res.ok) return { at: Date.now(), ...trim(kind, await res.json()) };
  } catch (e) { throw explain(500); }
  // RentCast doesn't bill error replies. No reply at all may still be billed, so that stays counted.
  throw Object.assign(explain(res.status), { free: true });
}

// ---- the count and past answers, kept in the owner's own Firebase data under lookups/ ----
function records(owner) {
  const api = 'https://firestore.googleapis.com/v1/', root = `projects/${FIREBASE_PROJECT}/databases/(default)/documents`, folder = `${root}/users/${owner.uid}/lookups/`;
  const headers = { authorization: `Bearer ${owner.token}`, 'content-type': 'application/json' };
  const down = () => new Refusal(503, "The request count couldn't be checked, so nothing was looked up. Try again in a minute.");
  async function read(id) {
    const res = await fetch(api + folder + id, { headers });
    if (res.status === 404) return { data: null };
    if (!res.ok) throw down();
    const doc = await res.json();
    return { data: JSON.parse(doc.fields.json.stringValue), version: doc.updateTime };
  }
  const write = (id, data, only) => fetch(`${api}${root}:commit`, { method: 'POST', headers, body: JSON.stringify({ writes: [{ update: { name: folder + id, fields: { json: { stringValue: JSON.stringify(data) } } }, ...(only && { currentDocument: only }) }] }) });
  // Saves only if nobody else changed the count since it was read, so two lookups at once can't slip past the cap.
  async function count(change) {
    for (let n = 0; n < 8; n++) {
      const { data, version } = await read('count');
      const calls = change((data?.calls || []).filter(at => at > Date.now() - WINDOW));
      const res = await write('count', { calls }, version ? { updateTime: version } : { exists: false });
      if (res.ok) return calls.length;
      if (![400, 409, 412].includes(res.status)) break;
      await new Promise(r => setTimeout(r, 40 + Math.random() * 120 * (n + 1)));
    }
    throw down();
  }
  return { read, write, count, used: async () => ((await read('count')).data?.calls || []).filter(at => at > Date.now() - WINDOW).length };
}

async function answerId(address) {
  const place = address.toLowerCase().replace(/[^a-z0-9#]+/g, ' ').trim();
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(place)));
  return 'a' + [...hash.slice(0, 16)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function lookup(address, owner, env) {
  if (!env.RENTCAST_API_KEY) throw new Refusal(503, 'The lookup service has no RentCast key yet. Add RENTCAST_API_KEY in Cloudflare.');
  const store = records(owner), id = await answerId(address), had = (await store.read(id)).data || {};
  const fresh = Object.fromEntries(Object.entries(had).filter(([, a]) => a.at > Date.now() - KEEP_ANSWERS));
  const missing = ['value', 'rent'].filter(kind => !fresh[kind]), failed = [];
  let used;
  if (missing.length) {
    const now = Date.now(), need = missing.length;
    used = await store.count(calls => {
      if (calls.length + need <= REQUEST_CAP) return [...calls, ...missing.map(() => now)];
      const when = new Date(calls[calls.length + need - REQUEST_CAP - 1] + WINDOW).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'America/Chicago' });
      throw Object.assign(new Refusal(429, `You've used ${calls.length} of ${REQUEST_CAP} free requests, so lookups are paused to avoid a charge. The next lookup opens ${when}.`), { used: calls.length });
    });
    const got = await Promise.allSettled(missing.map(kind => ask(kind, address, env)));
    got.forEach((g, i) => { if (g.status === 'fulfilled') fresh[missing[i]] = g.value; else failed.push(g.reason); });
    const free = failed.filter(e => e.free).length;
    // If either save fails the lookup still counts, which only errs on the safe side.
    await Promise.allSettled([
      free && store.count(calls => { const left = [...calls]; for (let n = 0; n < free; n++) { const i = left.lastIndexOf(now); if (i >= 0) left.splice(i, 1); } return left; }).then(n => { used = n; }),
      failed.length < need && store.write(id, fresh),
    ]);
  } else used = await store.used();
  const { value: v, rent: r } = fresh;
  if (!v && !r) throw Object.assign(failed[0], { used });
  return {
    at: Math.min(...[v, r].filter(Boolean).map(x => x.at)),
    property: { ...r?.property, ...v?.property },
    value: v && { ...v.estimate, comps: v.comps }, rent: r && { ...r.estimate, comps: r.comps },
    problem: failed[0]?.message, usage: { used, cap: REQUEST_CAP },
  };
}

export default {
  async fetch(request, env) {
    const cors = { 'access-control-allow-origin': APP, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST', 'access-control-max-age': '86400', vary: 'origin', 'cache-control': 'no-store' };
    const reply = (status, body) => Response.json(body, { status, headers: cors });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const path = `${request.method} ${new URL(request.url).pathname}`;
    try {
      // What you see when you open the link yourself, to check the setup.
      if (path === 'GET /') {
        const missing = ['RENTCAST_API_KEY', 'OWNER_EMAIL'].filter(k => !env[k]);
        return new Response(missing.length ? `Address lookup is running, but still needs: ${missing.join(' and ')}.` : 'Address lookup is running and both secrets are set. Paste this link into the app.', { headers: { 'cache-control': 'no-store' } });
      }
      if (path !== 'GET /usage' && path !== 'POST /lookup') throw new Refusal(404, 'Not found.');
      const owner = await checkOwner(request, env);
      if (path === 'GET /usage') return reply(200, { ready: !!env.RENTCAST_API_KEY, usage: { used: await records(owner).used(), cap: REQUEST_CAP } });
      const body = await request.json().catch(() => null);
      const address = typeof body?.address === 'string' ? body.address.replace(/\s+/g, ' ').trim() : '';
      if (address.length < 8 || address.length > 200) throw new Refusal(400, 'Enter a street address with its city or ZIP.');
      return reply(200, await lookup(address, owner, env));
    } catch (e) {
      if (e instanceof Refusal) return reply(e.status, { error: e.message, ...(e.used !== undefined && { usage: { used: e.used, cap: REQUEST_CAP } }) });
      console.error(e);
      return reply(500, { error: 'The lookup service hit a problem. Try again in a minute.' });
    }
  },
};
