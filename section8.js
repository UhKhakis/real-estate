// The Section 8 model: what a voucher would pay for a home, and whether the home is worth renting that way.
// It uses the same loan, costs and target as model.js. Only the rent changes. Pure functions, tested with node --test.
(function (root) {
  const M = root.Model || require('./model.js');

  // HUD FY2027 Fair Market Rents by ZIP and bedrooms, utilities included. These stand in for BVCOG's own payment
  // standards, which go on the Assumptions page (saved there as s8Rents, in this shape).
  const STANDARDS = {
    77801: { 1: 980, 2: 1070, 3: 1490, 4: 1770 }, 77802: { 1: 1230, 2: 1340, 3: 1860, 4: 2210 },
    77803: { 1: 1040, 2: 1130, 3: 1560, 4: 1860 }, 77807: { 1: 1150, 2: 1250, 3: 1730, 4: 2060 },
    77808: { 1: 1190, 2: 1290, 3: 1790, 4: 2130 }, 77840: { 1: 1070, 2: 1160, 3: 1610, 4: 1910 },
    77845: { 1: 1170, 2: 1270, 3: 1760, 4: 2100 },
  };
  // Monthly utilities the tenant pays, by bedrooms, are a rough guess until BVCOG's schedule is entered.
  const DEFAULTS = { s8Util1: 130, s8Util2: 170, s8Util3: 215, s8Util4: 260, s8WaitWeeks: 6, s8LowYear: 1990 };
  const LEAD_YEAR = 1978;
  const FIXER = /\b(reo|auction|as[- ]is|fixer|tear ?down|teardown|handyman|cash only|needs (work|repairs?|rehab|updating)|foundation (issues?|problems?|repairs?))\b/i;
  const MANY = /plex|multi|units?\b|\bhouses\b|\+/i;

  const settings = a => ({ ...DEFAULTS, ...a });
  function standard(zip, beds, a) {
    const n = Math.min(beds, 4), own = a?.s8Rents?.[zip]?.[n];
    return M.has(own) ? Number(own) : STANDARDS[zip]?.[n];
  }

  // Bedrooms in each unit: "3/2" is [3], "2 x 3/2" is [3, 3]. Null when the text doesn't say.
  function unitsOf(home) {
    const text = String(home.beds || ''), many = MANY.test(home.type || '') && !/half duplex/i.test(home.type), out = [];
    for (const part of text.split('+')) {
      const m = /^\s*(?:(\d+)\s*x\s*)?(\d+)\s*(?:\/|bed|br\b|$)/i.exec(part);
      if (!m || /total/i.test(part) || (m[1] && +m[1] > 20)) return null;
      for (let i = 0; i < (m[1] || 1); i++) out.push(+m[2]);
    }
    if (many && out.length < 2) return null;
    return out.length && out.every(b => b >= 1) ? out : null;
  }

  // What a tenant without a voucher would pay. BVCOG won't approve more than that. Fair Market Rent isn't evidence of it.
  function marketRent(home, count) {
    const basis = String(home.rentBasis || ''), leased = /existing lease/i.test(basis);
    if (M.num(home.rent) > 0 && !leased && !/\bFMR\b|fair market/i.test(basis)) return Number(home.rent);
    const noted = /zillow est[^$]*\$([\d,]+)/i.exec(basis);
    if (home.zillow?.rent) return home.zillow.rent * count;
    if (home.lookup?.rent?.amount) return home.lookup.rent.amount * count;
    return noted ? Number(noted[1].replace(/,/g, '')) * count : null;
  }

  function upkeepOf(home, a) {
    if (['low', 'medium', 'high'].includes(home.upkeep)) return { level: home.upkeep, why: 'Your own rating' };
    if (FIXER.test(`${home.type || ''} ${home.notes || ''}`)) return { level: 'high', why: 'The listing notes suggest repairs' };
    const year = M.num(home.year);
    if (!year) return { level: 'unknown', why: 'Year built is missing' };
    if (year < LEAD_YEAR) return { level: 'high', why: `Built ${year}. Lead paint rules can apply before ${LEAD_YEAR}` };
    return year >= settings(a).s8LowYear ? { level: 'low', why: `Built ${year}` } : { level: 'medium', why: `Built ${year}` };
  }

  // result: fit (clears the target with low upkeep), check (clears it, but something needs confirming), near (works with
  // 20% or less off), upkeep (the money works but the house needs too much), no, or unscored with what's missing.
  function evaluate(home, assumptions, price) {
    const a = settings(assumptions), missing = [], units = unitsOf(home), set = M.num(home.s8Rent);
    price = M.num(price, M.num(home.price));
    if (!(price > 0)) missing.push('Add an asking price.');
    if (/condo|town/i.test(home.type || '') && !M.has(home.hoa)) missing.push('Add the HOA fee, or 0 if there is none.');
    if (/park lot|rented lot/i.test(home.type || '') && !(M.num(home.hoa) > 0)) missing.push('Add the lot rent under HOA.');
    let full = 0, utilities = 0, market = null, rent = set;
    if (!(set > 0)) {
      if (!units) missing.push('Add bedrooms, like 3/2. For several units, write 2 x 3/2.');
      else {
        const each = units.map(b => standard(home.zip, b, a));
        if (each.some(v => !v)) missing.push(`Add Section 8 rents for ZIP ${home.zip || '(none)'}, or a Section 8 rent for this home.`);
        else {
          full = each.reduce((t, v) => t + v, 0);
          utilities = units.reduce((t, b) => t + M.num(a[`s8Util${Math.min(b, 4)}`]), 0);
          market = marketRent(home, units.length);
          rent = Math.max(0, Math.min(full - utilities, market ?? Infinity));
        }
      }
    }
    const upkeep = upkeepOf(home, a);
    if (missing.length) return { result: 'unscored', missing, upkeep, checks: [], r: null, off: null };

    const r = M.analyze({ ...home, rent }, assumptions, price), off = Math.max(0, 1 - r.walkAway / price);
    const checks = [];
    if (!(set > 0) && market === null) checks.push('Look up the market rent. BVCOG won\'t approve more than similar homes rent for.');
    if (upkeep.level === 'unknown') checks.push('Find the year built.');
    if (upkeep.level === 'medium') checks.push('Get the condition checked. It\'s not new enough to assume low upkeep.');
    if (/existing lease|tenant in place/i.test(`${home.rentBasis || ''} ${home.notes || ''}`)) checks.push('A tenant is already in place, so a voucher tenant has to wait for that lease to end.');
    const pays = r.cashFlow >= r.target;
    const result = !pays && off > 0.2 ? 'no' : upkeep.level === 'high' ? 'upkeep' : !pays ? 'near' : checks.length ? 'check' : 'fit';
    const carry = (r.mortgage + r.tax + r.insurance + r.fixed) * 12 / 52 * a.s8WaitWeeks;
    return { result, missing, checks, upkeep, r, off, rent, set, standard: full, utilities, market, capped: market !== null && market < full - utilities, carry, cashNeeded: r.cashToClose + carry };
  }
  const worthSaving = (home, a) => ['fit', 'check', 'near'].includes(evaluate(home, a).result);

  root.Section8 = { STANDARDS, DEFAULTS, evaluate, unitsOf, marketRent, upkeepOf, standard, worthSaving };
  if (typeof module !== 'undefined') module.exports = root.Section8;
})(typeof window !== 'undefined' ? window : globalThis);
