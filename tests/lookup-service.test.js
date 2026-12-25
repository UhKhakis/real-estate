// Runs the lookup service against a pretend Google and RentCast. No real requests are made.
const test = require('node:test'), assert = require('node:assert');
const { DatabaseSync } = require('node:sqlite');
const { webcrypto: wc } = require('node:crypto');
const b64 = v => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const rsa = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };

async function setup(vars = {}) {
  const { default: worker, Meter } = await import(`../lookup-service/worker.js?${Math.random()}`);
  const good = await wc.subtle.generateKey(rsa, true, ['sign', 'verify']), other = await wc.subtle.generateKey(rsa, true, ['sign', 'verify']);
  const jwk = { ...await wc.subtle.exportKey('jwk', good.publicKey), kid: 'k1' };
  const asked = [], reply = {};
  globalThis.fetch = async (url, init) => {
    url = new URL(url);
    if (url.hostname === 'www.googleapis.com') return Response.json({ keys: [jwk] }, { headers: { 'cache-control': 'max-age=3600' } });
    assert.equal(init.headers['X-Api-Key'], 'secret');
    const kind = url.pathname.includes('rent') ? 'rent' : 'value'; asked.push(kind);
    await new Promise(r => setTimeout(r, 5));
    const status = reply[kind] || 200;
    if (status === 'lost') throw new TypeError('network');
    if (status !== 200) return Response.json({ status, error: 'x', message: 'x' }, { status });
    return Response.json({ price: 200000, priceRangeLow: 180000, priceRangeHigh: 220000, rent: 1600, rentRangeLow: 1500, rentRangeHigh: 1700,
      subjectProperty: { formattedAddress: '10 Example St, Bryan, TX 77803', addressLine1: '10 Example St', bedrooms: 3 }, comparables: Array(15).fill({ formattedAddress: 'c', price: 1, status: 'Active' }) });
  };
  const env = { ALLOWED_ORIGIN: 'https://site.example', FIREBASE_PROJECT_ID: 'proj', REQUEST_CAP: '50', RENTCAST_API_KEY: 'secret', OWNER_EMAIL: 'Owner@example.com', ...vars };
  const db = new DatabaseSync(':memory:');
  const sql = { exec: (q, ...a) => { const s = db.prepare(q), rows = /^SELECT|RETURNING/.test(q) ? s.all(...a) : (s.run(...a), []); return { toArray: () => rows }; } };
  const meter = new Meter({ storage: { sql } }, env);
  env.METER = { idFromName: n => n, get: () => ({ fetch: (u, i) => meter.fetch(new Request(u, i)) }) };
  const now = Math.floor(Date.now() / 1000);
  const token = async (claims = {}, key = good, head = {}) => {
    const body = `${b64({ alg: 'RS256', kid: 'k1', ...head })}.${b64({ aud: 'proj', iss: 'https://securetoken.google.com/proj', sub: 'u1', email: 'owner@example.com', iat: now - 5, auth_time: now - 5, exp: now + 3600, ...claims })}`;
    return `${body}.${Buffer.from(await wc.subtle.sign(rsa.name, key.privateKey, Buffer.from(body))).toString('base64url')}`;
  };
  const send = async (address, t) => {
    const res = await worker.fetch(new Request(`https://w/${address ? 'lookup' : 'usage'}`, { method: address ? 'POST' : 'GET', headers: { authorization: `Bearer ${t ?? await token()}` }, body: address && JSON.stringify({ address }) }), env);
    return { status: res.status, ...await res.json() };
  };
  return { send, token, other, asked, reply, db, now };
}
const A = '10 Example St, Bryan, TX 77803';

test('returns value, rent and comparables, and the same address again is free', async () => {
  const s = await setup(), r = await s.send(A);
  assert.deepEqual([r.status, r.value.amount, r.rent.amount, r.rent.comps.length, r.property.beds], [200, 200000, 1600, 5, 3]);
  assert.deepEqual(r.usage, { used: 2, cap: 50 });
  assert.equal((await s.send('10 example st,  bryan TX 77803')).usage.used, 2);
  assert.equal(s.asked.length, 2);
});
test('only the owner, with a real and current sign-in, gets through', async () => {
  const s = await setup(), t = s.token, none = `${b64({ alg: 'none', kid: 'k1' })}.${b64({ email: 'owner@example.com' })}.`;
  const bad = [['', 401], ['a.b.c', 401], [none, 401], [await t({}, s.other), 401], [await t({}, undefined, { kid: 'k2' }), 401], [await t({ aud: 'x' }), 401], [await t({ iss: 'x' }), 401], [await t({ exp: s.now - 100 }), 401], [await t({ sub: '' }), 401], [await t({ email: 'scan@example.com' }), 403], [await t({ email: undefined }), 403]];
  for (const [token, status] of bad) assert.equal((await s.send(A, token)).status, status);
  assert.equal(s.asked.length, 0);
});
test('stops at the cap, even with lookups at the same moment', async () => {
  const s = await setup({ REQUEST_CAP: '5' });
  const all = await Promise.all([1, 2, 3, 4].map(n => s.send(`${n} Example St, Bryan, TX`)));
  assert.deepEqual(all.map(r => r.status).sort(), [200, 200, 429, 429]);
  assert.equal(s.asked.length, 4);
  assert.match(all.find(r => r.status === 429).error, /4 of 5 .* opens \w+ \d+\.$/);
  s.db.exec(`UPDATE calls SET at = at - ${32 * 86400000}`);
  assert.equal((await s.send('9 Example St, Bryan, TX')).status, 200);
});
test('two taps on one address cost one lookup', async () => {
  const s = await setup();
  await Promise.all([s.send(A), s.send(A)]);
  assert.equal(s.asked.length, 2);
});
test('error replies are not counted, lost replies are', async () => {
  const s = await setup();
  Object.assign(s.reply, { value: 404, rent: 404 });
  assert.deepEqual([(await s.send(A)).status, (await s.send()).usage.used], [404, 0]);
  s.reply.value = 'lost';
  assert.deepEqual([(await s.send(A)).status, (await s.send()).usage.used], [502, 1]);
});
test('half an answer is still returned, and a retry asks only for the rest', async () => {
  const s = await setup(); s.reply.value = 500;
  const r = await s.send(A);
  assert.deepEqual([r.status, r.rent.amount, r.value, !!r.problem, r.usage.used], [200, 1600, undefined, true, 1]);
  s.reply.value = 200; s.asked.length = 0;
  assert.equal((await s.send(A)).value.amount, 200000);
  assert.deepEqual(s.asked, ['value']);
});
test('missing settings are named', async () => {
  assert.match((await (await setup({ RENTCAST_API_KEY: '' })).send(A)).error, /RENTCAST_API_KEY/);
  assert.match((await (await setup({ OWNER_EMAIL: '' })).send(A)).error, /OWNER_EMAIL/);
});
