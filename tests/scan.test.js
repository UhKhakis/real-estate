const test = require('node:test'), assert = require('node:assert');
const { mergeScan, saveRequested } = require('../scan-merge.js');
const base = { address: '10 Example Street', city: 'Bryan', zip: '77803', price: 100000, rent: 1400, year: 1990, state: 'active', link: 'https://www.zillow.com/homedetails/10/111_zpid/' };
const run = (homes, ...listings) => mergeScan(homes, { date: '2026-12-28', listings }, {});

test('adds a home that works and skips one that does not', () => {
  const r = run({}, { ...base, price: 90000 }, { ...base, address: '11 Example St', link: '', price: 400000 });
  assert.deepEqual([r.checked, r.added, r.changes.z111.isNew], [2, 1, true]);
});
test('a price cut is flagged and personal fields stay', () => {
  const r = run({ a: { address: '10 Example St', zip: '77803', price: 120000, rent: 1500, offer: 90000, star: true, notes: 'mine' } }, base);
  const h = r.changes.a;
  assert.deepEqual([r.cuts, r.added, h.price, h.priceWas, h.isNew], [1, 0, 100000, 120000, true]);
  assert.deepEqual([h.offer, h.rent, h.star, h.notes], [90000, 1500, true, 'mine']);
});
test('a price rise updates quietly, and owned homes are left alone', () => {
  assert.equal(run({ a: { ...base, price: 95000 } }, base).changes.a.isNew, undefined);
  assert.deepEqual(run({ a: { ...base, price: 120000, stage: 'Owned' } }, base).changes, {});
});
test('bad listing data is dropped', () => {
  const r = run({}, { ...base, link: 'javascript:alert(1)', price: 60000 }, { price: 5 }, null, { ...base, price: 'abc', address: 'x' });
  assert.deepEqual([r.checked, r.added], [2, 1]);
  assert.equal(Object.values(r.changes)[0].link, undefined);
});
test('the same listing twice is added once', () => assert.equal(run({}, { ...base, price: 80000 }, { ...base, price: 80000 }).added, 1));
test('a saved home missing from a ZIP read in full is marked, and others are left alone', () => {
  const home = { ...base, status: 'Active (Zillow, 2026-12-21)', offer: 80000 };
  const homes = { gone: { ...home, address: '20 Example St', link: '' }, dearer: { ...home, address: '21 Example St', link: '', price: 390000 }, otherZip: { ...home, address: '22 Example St', link: '', zip: '77808' }, passed: { ...home, address: '23 Example St', link: '', stage: 'Passed' }, alias: { ...home, address: '138 Watson St', link: '' } };
  const r = mergeScan(homes, { date: '2026-12-28', covered: [{ zip: '77803', maxPrice: 400000 }], listings: [{ ...base, price: 400000, address: '138-138 Watson St #A', link: '' }] }, {});
  assert.deepEqual([Object.keys(r.changes), r.missing, r.changes.gone.offer, r.changes.gone.price], [['gone'], 1, 80000, 100000]);
  assert.match(r.changes.gone.status, /Not in Zillow's active listings/);
  assert.deepEqual(mergeScan(homes, { date: '2026-12-28', listings: [] }, {}).changes, {});
});
test('Zillow estimates sit beside your own rent, and last until the next lookup', () => {
  const first = run({ a: { ...base, rent: 1500 } }, { ...base, zillowRent: 1133, zillowValue: 250000 }).changes.a;
  assert.deepEqual([first.rent, first.zillow.rent, first.zillow.value], [1500, 1133, 250000]);
  const next = mergeScan({ a: first }, { date: '2027-01-04', listings: [base] }, {}).changes.a;
  assert.deepEqual([next.zillow.rent, next.zillow.checked, next.zillow.estimated], [1133, '2027-01-04', '2026-12-28']);
});
test('homes outside your limits update saved homes but are never added', () => assert.equal(run({}, { ...base, price: 60000, updateOnly: true }).added, 0));
test('connector results become listings', () => {
  const { convert } = require('../scan/from-zillow.js');
  const r = (line1, homeType, price, url = 'homedetails') => ({ result: { formattedAddress: { line1, city: 'Bryan', postalCode: '77803' }, homeType, bedroomCount: 3, bathroomCount: 2, price: { filteredPrice: price }, homeDetailsPageUrl: `https://www.zillow.com/${url}/x/${line1.length}_zpid?utm_source=claude` } });
  const out = convert({ results: [r('1 A St', 'singleFamily', 150000), r('22 B St', 'condo', 90000), r('Plan', 'singleFamily', 300000, 'community'), r('No price', 'singleFamily', 0), r('333 Cc St', 'singleFamily', 250000)] }, { maxPrice: 200000 });
  assert.deepEqual(out.map(l => [l.address, l.rent, l.updateOnly]), [['1 A St', 1610, undefined], ['22 B St', undefined, undefined], ['333 Cc St', 1610, true]]);
  assert.equal(out[0].link, 'https://www.zillow.com/homedetails/x/6_zpid');
});
test('a home you asked for is saved and starred even if it would fail as a rental', () => {
  const ask = { ...base, date: '2026-12-28', price: 900000, rent: undefined, city: 'Outside Brazos County', use: 'live' };
  const h = saveRequested({}, [ask]).z111;
  assert.deepEqual([h.star, h.use, h.stage, h.price, h.city], [true, 'live', 'Watching', 900000, 'Outside Brazos County']);
  const saved = saveRequested({ a: { ...base, rent: 1500, stage: 'Toured', notes: 'mine' } }, [ask]);
  assert.deepEqual([Object.keys(saved), saved.a.rent, saved.a.stage, saved.a.notes, saved.a.price, saved.a.star], [['a'], 1500, 'Toured', 'mine', 100000, true]);
});
