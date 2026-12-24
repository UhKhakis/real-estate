// Run with: node --test
const test = require('node:test'), assert = require('node:assert');
const M = require('../model.js');
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`);
const example = { city: 'College Station', price: 250000, rent: 2000, insurance: 3600 };

test('matches the workbook example', () => {
  const r = M.analyze(example, {});
  near(r.cashFlow, -464.49); near(r.cashToClose, 75000); near(r.walkAway, 155852.39);
  near(r.breakEvenPrice, 184189.19); near(r.targetRent, 2830.61); near(r.badYear, -768.49);
});
test('buying at the walk-away price earns exactly the target', () => {
  for (const extra of [{}, { hoa: 90 }, { mgmtPct: 10 }, { downPct: 40, rate: 6 }, { repairsPct: 10, sqft: 3000, insurance: null }]) {
    const h = { ...example, ...extra }, price = M.analyze(h, {}).walkAway;
    near(M.analyze(h, {}, price).cashFlow, 200);
  }
});
test('a zero rate and an all-cash purchase still work', () => {
  near(M.payment(0, 30, 360000), 1000);
  near(M.analyze({ ...example, downPct: 100 }, {}).mortgage, 0);
});
test('homes without a price or rent are not scored', () => {
  assert.equal(M.score({ price: 100000 }, {}).result, 'unscored');
});
