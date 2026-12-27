// Runs the lookup service against a pretend Google, RentCast and Firestore. No real requests are made.
// Set FIRESTORE_EMULATOR_HOST to use the Firestore emulator, which also checks firestore.rules.
const test = require('node:test'), assert = require('node:assert');
const { webcrypto: wc } = require('node:crypto');
const realFetch = globalThis.fetch;
const b64 = v => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const rsa = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };

async function setup(vars = {}) {
  const { default: worker } = await import(`../lookup-service/worker.js?${Math.random()}`);
  const good = await wc.subtle.generateKey(rsa, true, ['sign', 'verify']), other = await wc.subtle.generateKey(rsa, true, ['sign', 'verify']);
  const jwk = { ...await wc.subtle.exportKey('jwk', good.publicKey), kid: 'k1' };
  const asked = [], reply = {}, docs = {}, uid = 'u' + Math.random().toString(36).slice(2), emulator = process.env.FIRESTORE_EMULATOR_HOST;
  let clock = 0; const real = realFetch;
  globalThis.fetch = async (url, init) => {
    url = new URL(url);
    if (url.hostname === 'www.googleapis.com') return Response.json({ keys: [jwk] }, { headers: { 'cache-control': 'max-age=3600' } });
    if (url.hostname === 'firestore.googleapis.com') {
      if (reply.firestore) return Response.json({}, { status: reply.firestore });
      if (emulator) return real(`http://${emulator}${url.pathname}`, init);
      await new Promise(r => setTimeout(r, 2));
      const save = init.method === 'POST' && JSON.parse(init.body).writes[0], name = save ? save.update.name : url.pathname.slice(4), old = docs[name], only = save?.currentDocument;
      assert.ok(name.includes(`/users/${uid}/lookups/`));
      if (!save) return old ? Response.json(old) : Response.json({}, { status: 404 });
      if (only?.updateTime && old?.updateTime !== only.updateTime) return Response.json({}, { status: 400 });
      if (only?.exists === false && old) return Response.json({}, { status: 409 });
      docs[name] = { fields: save.update.fields, updateTime: `t${++clock}` };
      return Response.json({});
    }
    assert.equal(url.hostname, 'api.rentcast.io');
    assert.equal(init.headers['X-Api-Key'], 'secret');
    const kind = url.pathname.includes('rent') ? 'rent' : 'value'; asked.push(kind);
    await new Promise(r => setTimeout(r, 5));
    const status = reply[kind] || 200;
    if (status === 'lost') throw new TypeError('network');
    if (status !== 200) return Response.json({ status, error: 'x', message: 'x' }, { status });
    return Response.json({ price: 200000, priceRangeLow: 180000, priceRangeHigh: 220000, rent: 1600, rentRangeLow: 1500, rentRangeHigh: 1700,
      subjectProperty: { formattedAddress: '10 Example St, Bryan, TX 77803', addressLine1: '10 Example St', bedrooms: 3 }, comparables: Array(15).fill({ formattedAddress: 'c', price: 1, status: 'Active' }) });
  };
  const env = { RENTCAST_API_KEY: 'secret', OWNER_EMAIL: 'Owner@example.com', ...vars };
  const now = Math.floor(Date.now() / 1000);
  const token = async (claims = {}, key = good, head = {}) => {
    const body = `${b64({ alg: 'RS256', kid: 'k1', ...head })}.${b64({ aud: 'real-estate-dd627', iss: 'https://securetoken.google.com/real-estate-dd627', sub: uid, user_id: uid, email: 'owner@example.com', iat: now - 5, auth_time: now - 5, exp: now + 3600, ...claims })}`;
    return `${body}.${Buffer.from(await wc.subtle.sign(rsa.name, key.privateKey, Buffer.from(body))).toString('base64url')}`;
  };
  const send = async (address, t) => {
    const res = await worker.fetch(new Request(`https://w/${address ? 'lookup' : 'usage'}`, { method: address ? 'POST' : 'GET', headers: { authorization: `Bearer ${t ?? await token()}` }, body: address && JSON.stringify({ address }) }), env);
    return { status: res.status, ...await res.json() };
  };
  // Puts earlier requests on the count, some days ago.
  const docsRoot = 'projects/real-estate-dd627/databases/(default)/documents';
  const spend = (n, daysAgo = 0) => fetch(`https://firestore.googleapis.com/v1/${docsRoot}:commit`, { method: 'POST', headers: { authorization: `Bearer ${sample}`, 'content-type': 'application/json' }, body: JSON.stringify({ writes: [{ update: { name: `${docsRoot}/users/${uid}/lookups/count`, fields: { json: { stringValue: JSON.stringify({ calls: Array(n).fill(Date.now() - daysAgo * 86400000) }) } } } }] }) });
  const sample = await token();
  return { send, token, other, asked, reply, spend, now };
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
  const s = await setup(); await s.spend(45);
  const all = await Promise.all([1, 2, 3, 4].map(n => s.send(`${n} Example St, Bryan, TX`)));
  assert.deepEqual(all.map(r => r.status).sort(), [200, 200, 429, 429]);
  assert.equal(s.asked.length, 4);
  assert.match(all.find(r => r.status === 429).error, /49 of 50 .* opens \w+ \d+\.$/);
  await s.spend(50, 32);
  assert.deepEqual((await s.send('9 Example St, Bryan, TX')).usage, { used: 2, cap: 50 });
});
test('nothing is looked up when the count cannot be read', async () => {
  const s = await setup(); s.reply.firestore = 403;
  assert.deepEqual([(await s.send(A)).status, s.asked.length], [503, 0]);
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
