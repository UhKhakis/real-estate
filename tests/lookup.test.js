const test = require('node:test'), assert = require('node:assert');
const L = require('../lookup.js');
const found = (property = {}, more = {}) => ({
  date: '2026-12-25', value: { amount: 180000 }, rent: { amount: 1500, low: 1400, high: 1600 },
  property: { street: '10 Example St', city: 'Bryan', zip: '77803', type: 'Single Family', beds: 3, baths: 2, sqft: 1200, year: 1985, ...property }, ...more,
});

test('fills a new home, and leaves the asking price alone', () => {
  const f = L.fill({ city: 'Bryan', stage: 'Watching' }, found({ city: 'College Station' }));
  assert.deepEqual([f.address, f.city, f.type, f.beds, f.sqft, f.year, f.rent], ['10 Example St', 'College Station', 'House', '3/2', 1200, 1985, 1500]);
  assert.equal(f.rentBasis, 'RentCast estimate, 2026-12-25 ($1,400 to $1,600)');
  assert.equal('price' in f, false);
});
test('keeps numbers the person typed, refreshes ones a lookup filled', () => {
  const saved = { address: '10 Example Street', city: 'Bryan', zip: '77803', rent: 1610, rentBasis: 'Section 8 FMR', sqft: 1200, lookup: found({ sqft: 1200 }) };
  const f = L.fill(saved, found({ sqft: 1250 }), true);
  assert.deepEqual([f.sqft, f.rent, f.rentBasis, f.address, f.city], [1250, undefined, undefined, undefined, undefined]);
});
test('a one-unit rent is never used for a whole building', () => {
  const f = L.fill({}, found({ type: 'Multi-Family' }));
  assert.deepEqual([f.rent, f.type], [undefined, 'Multi-family']);
});
test('asks for enough address to match the right house', () => {
  assert.equal(L.toAsk('10 Example St, Bryan, 77803').address, '10 Example St, Bryan, TX 77803');
  assert.equal(L.toAsk('10 Example St 77803').address, '10 Example St, TX 77803');
  assert.equal(L.toAsk('10 Example St, Bryan').address, '10 Example St, Bryan, TX');
  assert.equal(L.toAsk('10 Example St, Bryan, TX 77803').address, '10 Example St, Bryan, TX 77803');
  assert.ok(L.toAsk('10 Example St').error); assert.ok(L.toAsk('Bryan 77803').error);
  assert.equal(L.toAsk(L.describe({ address: '10 Example St', city: 'Other Brazos County', zip: '77868' })).address, '10 Example St, TX 77868');
  assert.equal(L.sameHouse('10 Example St', found({ street: '12 Example St' })), false);
});
test('the sign-in is only sent to a Workers link', () => {
  assert.equal(L.serviceUrl(' lookup.someone.workers.dev/ '), 'https://lookup.someone.workers.dev');
  for (const bad of ['http://a.b.workers.dev', 'https://a.b.workers.dev.evil.com', 'https://evil.com/a.b.workers.dev', 'https://x@evil.com', '']) assert.equal(L.serviceUrl(bad), '');
});
