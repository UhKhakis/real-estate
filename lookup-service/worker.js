// Address lookup service. It keeps the RentCast key out of the website: the app sends an address and
// the owner's sign-in, this checks both, asks RentCast, and sends back the few facts the app uses.
// It runs on Cloudflare's free plan and stops itself before RentCast's free requests run out.
const RENTCAST = 'https://api.rentcast.io/v1';
const GOOGLE_KEYS = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const DAY = 86400000;
// Any 31 days in a row, so it holds whichever day of the month RentCast's billing starts on.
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
  if (claims.aud !== env.FIREBASE_PROJECT_ID || claims.iss !== `https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}`) throw no;
  if (!(claims.exp > now - slack) || !(claims.iat <= now + slack) || !(claims.auth_time <= now + slack) || !claims.sub) throw no;
  // The weekly scan has its own account in the same project, so being signed in isn't enough.
  const owner = (env.OWNER_EMAIL || '').trim().toLowerCase();
  if (!owner) throw new Refusal(503, 'The lookup service has no owner email yet. Add OWNER_EMAIL in Cloudflare.');
  if (String(claims.email || '').toLowerCase() !== owner) throw new Refusal(403, "This account can't use address lookup. OWNER_EMAIL in Cloudflare must match your sign-in email.");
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

// One copy of this runs for the whole service, so two lookups at once can't slip past the limit.
export class Meter {
  constructor(ctx, env) {
    this.env = env; this.sql = ctx.storage.sql; this.running = new Map();
    this.sql.exec('CREATE TABLE IF NOT EXISTS calls (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS answers (key TEXT PRIMARY KEY, at INTEGER NOT NULL, body TEXT NOT NULL)');
  }

  usage() {
    this.sql.exec('DELETE FROM calls WHERE at <= ?', Date.now() - WINDOW);
    const cap = Number(this.env.REQUEST_CAP);
    return { used: this.sql.exec('SELECT COUNT(*) AS n FROM calls').toArray()[0].n, cap: Number.isFinite(cap) && cap >= 0 ? cap : 50 };
  }

  saved(key) {
    this.sql.exec('DELETE FROM answers WHERE at <= ?', Date.now() - KEEP_ANSWERS);
    const row = this.sql.exec('SELECT at, body FROM answers WHERE key = ?', key).toArray()[0];
    return row && { at: row.at, ...JSON.parse(row.body) };
  }

  async ask(kind, address, key) {
    const id = this.sql.exec('INSERT INTO calls (at) VALUES (?) RETURNING id', Date.now()).toArray()[0].id;
    // No answer at all may still be billed, so it stays counted. RentCast doesn't bill error replies.
    let res;
    try {
      res = await fetch(`${RENTCAST}${PATHS[kind]}?${new URLSearchParams({ address })}`, { headers: { 'X-Api-Key': this.env.RENTCAST_API_KEY.trim(), accept: 'application/json' }, signal: AbortSignal.timeout(25000) });
      if (res.ok) {
        const answer = trim(kind, await res.json()), at = Date.now();
        this.sql.exec('INSERT OR REPLACE INTO answers (key, at, body) VALUES (?, ?, ?)', key, at, JSON.stringify(answer));
        return { at, ...answer };
      }
    } catch (e) { throw explain(500); }
    this.sql.exec('DELETE FROM calls WHERE id = ?', id);
    throw explain(res.status);
  }

  async lookup(address) {
    if (!this.env.RENTCAST_API_KEY) throw new Refusal(503, 'The lookup service has no RentCast key yet. Add RENTCAST_API_KEY in Cloudflare.');
    const place = address.toLowerCase().replace(/[^a-z0-9#]+/g, ' ').trim();
    const jobs = ['value', 'rent'].map(kind => { const key = `${kind}|${place}`; return { kind, key, had: this.saved(key) || this.running.get(key) }; });
    const need = jobs.filter(j => !j.had).length, { used, cap } = this.usage();
    if (used + need > cap) {
      const row = this.sql.exec('SELECT at FROM calls ORDER BY at LIMIT 1 OFFSET ?', Math.max(0, used + need - cap - 1)).toArray()[0];
      const when = row && cap >= need ? ` The next lookup opens ${new Date(row.at + WINDOW).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'America/Chicago' })}.` : '';
      throw new Refusal(429, `You've used ${used} of ${cap} free requests, so lookups are paused to avoid a charge.${when}`);
    }
    // Nothing above waits, so the check and the counting in ask() happen as one step.
    const [value, rent] = await Promise.allSettled(jobs.map(j => {
      if (j.had) return j.had;
      const job = this.ask(j.kind, address, j.key).finally(() => this.running.delete(j.key));
      this.running.set(j.key, job);
      return job;
    }));
    if (value.status === 'rejected' && rent.status === 'rejected') throw value.reason;
    const v = value.value, r = rent.value;
    return {
      at: Math.min(...[v, r].filter(Boolean).map(x => x.at)),
      property: { ...r?.property, ...v?.property },
      value: v && { ...v.estimate, comps: v.comps }, rent: r && { ...r.estimate, comps: r.comps },
      problem: (value.reason || rent.reason)?.message,
    };
  }

  async fetch(request) {
    try {
      const { address } = await request.json();
      const found = address ? await this.lookup(address) : { ready: !!this.env.RENTCAST_API_KEY };
      return Response.json({ ...found, usage: this.usage() });
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      return Response.json({ error: e.message, usage: this.usage() }, { status: e.status });
    }
  }
}

export default {
  async fetch(request, env) {
    const cors = { 'access-control-allow-origin': env.ALLOWED_ORIGIN, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST', 'access-control-max-age': '86400', vary: 'origin', 'cache-control': 'no-store' };
    const reply = (status, body) => Response.json(body, { status, headers: cors });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const path = `${request.method} ${new URL(request.url).pathname}`;
    try {
      if (path !== 'GET /usage' && path !== 'POST /lookup') throw new Refusal(404, 'This is the address lookup service for the rental deals app.');
      await checkOwner(request, env);
      let address = '';
      if (path === 'POST /lookup') {
        const body = await request.json().catch(() => null);
        address = typeof body?.address === 'string' ? body.address.replace(/\s+/g, ' ').trim() : '';
        if (address.length < 8 || address.length > 200) throw new Refusal(400, 'Enter a street address with its city or ZIP.');
      }
      const meter = env.METER.get(env.METER.idFromName('owner'));
      const res = await meter.fetch('https://meter/', { method: 'POST', body: JSON.stringify({ address }) });
      return reply(res.status, await res.json());
    } catch (e) {
      if (e instanceof Refusal) return reply(e.status, { error: e.message });
      console.error(e);
      return reply(500, { error: 'The lookup service hit a problem. Try again in a minute.' });
    }
  },
};
