const test = require('node:test'), assert = require('node:assert');
const S8 = require('../section8.js'), M = require('../model.js'), { mergeScan } = require('../scan-merge.js');
const home = { address: '10 Example St', city: 'Bryan', zip: '77803', type: 'House', beds: '3/2', price: 100000, rent: 1500, year: 1995 };
const check = (extra = {}, a = {}) => S8.evaluate({ ...home, ...extra }, a);

test('reads bedrooms per unit', () => {
  for (const [beds, type, want] of [['3/2', 'House', [3]], ['3 bed', 'House', [3]], ['2 x 3/2', 'Duplex', [3, 3]], ['2x2/1 + 2x1/1', 'Fourplex', [2, 2, 1, 1]], ['3', 'Half duplex', [3]], ['6/4 total', 'Duplex', null], ['4/2', 'Duplex', null], ['4 units', 'Fourplex', null], ['', 'House', null]])
    assert.deepEqual(S8.unitsOf({ beds, type }), want, beds);
});
test('rent is the limit less utilities, held to market rent', () => {
  assert.equal(check().rent, 1705 - 386);
  assert.deepEqual([check({ rent: 1200 }).rent, check({ rent: 1200 }).capped], [1200, true]);
  assert.equal(check({ beds: '2 x 2/1', type: 'Duplex', rent: 5000 }).rent, 2 * (1231 - 294));
  assert.equal(check({ s8Rent: 1450 }).rent, 1450);
  assert.equal(check({}, { s8Limit3: 1600 }).rent, 1600 - 386);
  assert.deepEqual([check({ s8Utilities: 228 }).rent, check({ s8Utilities: 0 }).rent], [1705 - 228, 1500]);
  assert.deepEqual(['77845', '77868'].map(zip => check({ zip, rent: 5000 }).rent), [1705 - 386, 1262 - 386]);
});
test('uses the same loan, costs and target as the regular model', () => {
  const v = check({ rent: 1200 }), r = M.analyze({ ...home, rent: 1200 }, {});
  assert.deepEqual([v.r.cashFlow, v.r.walkAway, v.r.target], [r.cashFlow, r.walkAway, 200]);
  assert.ok(v.cashNeeded > r.cashToClose);
});
test('sorts homes by money and upkeep', () => {
  assert.equal(check({ price: 90000 }).result, 'fit');
  assert.equal(check({ price: 90000, year: 1985 }).result, 'check');
  assert.equal(check({ price: 90000, year: undefined }).result, 'check');
  assert.equal(check({ price: 90000, year: 1950 }).result, 'upkeep');
  assert.equal(check({ price: 90000, year: 1950, upkeep: 'low' }).result, 'fit');
  assert.equal(check({ price: 90000, notes: 'Sold as-is' }).result, 'upkeep');
  assert.equal(check({ price: 300000 }).result, 'no');
  const near = check({ price: 105000 }); assert.equal(near.result, 'near'); assert.ok(near.off > 0 && near.off <= 0.2);
});
test('Fair Market Rent and a current lease are not proof of market rent', () => {
  for (const rentBasis of ['Fair Market Rent (ZIP)', 'Section 8 FMR (ZIP)', 'Existing lease to 10/2027']) assert.equal(check({ price: 90000, rentBasis }).market, null);
  assert.equal(check({ rentBasis: 'Fair Market Rent (ZIP)', zillow: { rent: 1250 } }).rent, 1250);
  assert.equal(check({ price: 90000, rentBasis: 'Fair Market Rent (ZIP)' }).result, 'check');
});
test('says what is missing instead of guessing', () => {
  for (const extra of [{ price: null }, { beds: '' }, { zip: '99999' }, { type: 'Condo' }]) assert.equal(check(extra).result, 'unscored');
  assert.equal(check({ type: 'Condo', hoa: 0, price: 90000 }).result, 'fit');
});
test('a scan adds homes that work only for Section 8, unless that is off', () => {
  const l = { ...home, price: 80000, rent: undefined, state: 'active' }, scan = { date: '2026-12-28', listings: [l] };
  const on = mergeScan({}, scan, {}), off = mergeScan({}, scan, {}, { section8: false });
  assert.deepEqual([on.added, on.vouchers, off.added, off.vouchers], [1, 1, 0, 0]);
});
test('a scan fills a missing year but keeps one you entered', () => {
  const scan = { date: '2026-12-28', listings: [{ ...home, year: 2001, state: 'active' }] };
  assert.equal(mergeScan({ a: { ...home, year: '' } }, scan, {}).changes.a.year, 2001);
  assert.equal(mergeScan({ a: home }, scan, {}).changes.a.year, 1995);
});
test('utility allowances match BVCOG\'s June 2026 all-electric totals', () => {
  assert.deepEqual([S8.allowance('house', 3), S8.allowance('duplex', 2), S8.allowance('townhome', 2), S8.allowance('apartment', 2), S8.allowance('house', 6)], [386, 294, 288, 264, 465]);
});
