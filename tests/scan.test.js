const test = require('node:test'), assert = require('node:assert');
const { mergeScan } = require('../scan-merge.js');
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
