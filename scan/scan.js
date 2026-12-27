// Used by the weekly scan. Needs RENTAL_SCAN_KEY, which the dashboard creates.
//   node scan/scan.js areas               print the areas and limits to scan
//   node scan/scan.js save results.json   hand in the results
//   node scan/scan.js add home.json       save and star one home the person asked for
const fs = require('fs'), path = require('path');
const window = {}; new Function('window', fs.readFileSync(path.join(__dirname, '../config.js'), 'utf8'))(window);
const { apiKey, projectId } = window.FIREBASE_CONFIG;
const AUTH = process.env.SCAN_AUTH_URL || 'https://identitytoolkit.googleapis.com', DB = process.env.SCAN_DB_URL || 'https://firestore.googleapis.com';
const PROJECT = process.env.SCAN_PROJECT || projectId;
const fail = m => { console.error(m); process.exit(1); };

function plain(v) {
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, plain(x)]));
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(plain);
  if ('integerValue' in v) return Number(v.integerValue);
  return Object.values(v)[0];
}
async function call(url, options = {}) {
  const res = await fetch(url, options), body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error?.message || res.statusText), { status: res.status });
  return body;
}

(async () => {
  const [cmd, file] = process.argv.slice(2);
  if (!process.env.RENTAL_SCAN_KEY) fail('RENTAL_SCAN_KEY is not set. Create it on the Scan page and add it to the environment.');
  let key;
  try { key = JSON.parse(Buffer.from(process.env.RENTAL_SCAN_KEY.trim(), 'base64').toString()); } catch (e) { fail('RENTAL_SCAN_KEY is damaged. Create a new one on the Scan page.'); }
  const { idToken } = await call(`${AUTH}/v1/accounts:signInWithPassword?key=${apiKey}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: key.e, password: key.p, returnSecureToken: true }) });
  const at = p => `${DB}/v1/projects/${PROJECT}/databases/(default)/documents/users/${key.o}/${p}`, headers = { authorization: `Bearer ${idToken}`, 'content-type': 'application/json' };
  const requests = async () => {
    const doc = await call(at('scans/latest'), { headers }).catch(e => { if (e.status === 404) return {}; throw e; });
    return JSON.parse(doc.fields?.requests?.stringValue || '[]');
  };
  // Each command writes only its own fields, so a scan never drops a request that hasn't reached the dashboard yet.
  const write = fields => call(at('scans/latest') + '?' + Object.keys(fields).map(k => 'updateMask.fieldPaths=' + k).join('&'), { method: 'PATCH', headers, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { stringValue: v }])) }) });
  if (cmd === 'areas') {
    const doc = await call(at('meta/scan'), { headers }).catch(e => { if (e.status === 404) return fail('No scan areas are saved yet.'); throw e; });
    const watch = (await requests()).map(({ address, zip, price, link }) => ({ address, zip, price, link }));
    console.log(JSON.stringify({ ...plain({ mapValue: { fields: doc.fields } }), watch }, null, 1));
  } else if (cmd === 'save') {
    const r = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!/^\d{4}-\d\d-\d\d$/.test(r.date) || !Array.isArray(r.listings) || !r.listings.length) fail('The file needs a date (YYYY-MM-DD) and at least one listing.');
    const json = JSON.stringify(r); if (json.length > 900000) fail('Too many listings for one save.');
    await write({ ranAt: new Date().toISOString(), json });
    console.log(`Saved ${r.listings.length} listings.`);
  } else if (cmd === 'add') {
    const h = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!h.address || !/^\d{4}-\d\d-\d\d$/.test(h.date)) fail('The file needs an address and a date (YYYY-MM-DD).');
    const list = [...(await requests()), { ...h, id: Date.now().toString(36) }].slice(-100);
    await write({ requests: JSON.stringify(list) });
    console.log(`Saved ${h.address}. The dashboard adds it the next time it's open.`);
  } else fail('Use: areas, save <file>, or add <file>');
})().catch(e => fail(/PASSWORD|CREDENTIAL|EMAIL/.test(e.message) ? 'The scan key no longer works. Create a new one on the Scan page.' : e.status === 403 ? 'Firebase refused the scan. Either the key was replaced on the Scan page, or the current firestore.rules are not published yet.' : e.message));
