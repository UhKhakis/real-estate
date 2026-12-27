// The Section 8 model: what a voucher would pay for a home, and whether the home is worth renting that way.
// It uses the same loan, costs and target as model.js. Only the rent changes. Pure functions, tested with node --test.
(function (root) {
  const M = root.Model || require('./model.js');

  // BVCOG's FY2027 payment standards by bedrooms, utilities included, for vouchers signed from December 1, 2026.
  // Brazos, Burleson and Robertson counties share one set, which the Assumptions page can change.
  const LIMITS = { s8Limit1: 1130, s8Limit2: 1231, s8Limit3: 1705, s8Limit4: 2033 };
  const MAIN_ZIPS = /^(7780[1-8]|7784[0-5]|77862|77866|77881|77836|77859)$/;
  const OTHER_ZIPS = {
    77868: { 1: 827, 2: 1038, 3: 1262, 4: 1495 }, // Navasota, Grimes County
    77864: { 1: 775, 2: 1014, 3: 1404, 4: 1548 }, // Madisonville, Madison County
    77833: { 1: 963, 2: 1260, 3: 1516, 4: 1694 }, // Brenham, Washington County
  };
  // BVCOG's utility allowances for Brazos County, June 1, 2026, for 1 to 4 bedrooms. Power is heating, cooking, air
  // conditioning, hot water and other electric in an all-electric home (gas adds up to about $25). The owner supplies the
  // stove and refrigerator. Other counties' amounts differ, so enter those on the home.
  const POWER = { house: [129, 180, 228, 278], duplex: [122, 165, 206, 248], townhome: [124, 159, 195, 230], apartment: [104, 135, 166, 196], manufactured: [136, 177, 217, 257] };
  const WATER_SEWER_TRASH = [104, 129, 158, 187];
  function kindOf(home) {
    const t = String(home.type || '');
    return /mobile|manufactured/i.test(t) ? 'manufactured' : /town/i.test(t) ? 'townhome' : /condo|apartment/i.test(t) ? 'apartment' : /plex|multi/i.test(t) ? 'duplex' : 'house';
  }
  const allowance = (kind, beds) => POWER[kind][Math.min(beds, 4) - 1] + WATER_SEWER_TRASH[Math.min(beds, 4) - 1];
  const DEFAULTS = { ...LIMITS, s8WaitWeeks: 6, s8LowYear: 1990 };
  const LEAD_YEAR = 1978;
  const FIXER = /\b(reo|auction|as[- ]is|fixer|tear ?down|teardown|handyman|cash only|needs (work|repairs?|rehab|updating)|foundation (issues?|problems?|repairs?))\b/i;
  const MANY = /plex|multi|units?\b|\bhouses\b|\+/i;

  const settings = a => ({ ...DEFAULTS, ...a });
  const standard = (zip, beds, a) => MAIN_ZIPS.test(zip) ? M.num(settings(a)[`s8Limit${Math.min(beds, 4)}`]) : OTHER_ZIPS[zip]?.[Math.min(beds, 4)];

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
        if (each.some(v => !v)) missing.push(`No Section 8 limit is saved for ZIP ${home.zip || '(none)'}. Check the ZIP, or enter a Section 8 rent for this home.`);
        else {
          full = each.reduce((t, v) => t + v, 0);
          utilities = M.has(home.s8Utilities) ? Number(home.s8Utilities) : units.reduce((t, b) => t + allowance(kindOf(home), b), 0);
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

  root.Section8 = { DEFAULTS, POWER, allowance, evaluate, unitsOf, marketRent, upkeepOf, standard, worthSaving };
  if (typeof module !== 'undefined') module.exports = root.Section8;
})(typeof window !== 'undefined' ? window : globalThis);
