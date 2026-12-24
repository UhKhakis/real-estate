// The deal model. Pure functions, no page code, so it can be tested on its own.
// The formulas match the "Deal Analyzer" and "All Listings Scanned" tabs of the original workbook.
(function (root) {
  const DEFAULTS = {
    downPct: 25, closingPct: 3, rate: 7.875, termYears: 30, pointsPct: 0, miPct: 0,
    vacancyPct: 8, capexPct: 5, mgmtPct: 0, repairsPct: 7,
    taxBryan: 2.05, taxCollegeStation: 1.943928, taxOther: 1.55,
    insPerSqft: 1.6, insMin: 2400, makeReady: 5000, target: 200,
  };
  // Fields a single home may override. Blank means "use the Assumptions page".
  const OVERRIDES = ['downPct', 'rate', 'pointsPct', 'closingPct', 'vacancyPct', 'repairsPct', 'capexPct', 'mgmtPct', 'makeReady'];

  const has = v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
  const num = (v, fallback = 0) => (has(v) ? Number(v) : fallback);

  function payment(annualPct, years, loan) {
    const r = annualPct / 1200, n = years * 12;
    if (loan === 0) return 0;
    return r === 0 ? loan / n : (loan * r) / (1 - Math.pow(1 + r, -n));
  }

  function taxRate(city, a) {
    if (city === 'College Station') return a.taxCollegeStation;
    if (city === 'Bryan') return a.taxBryan;
    return a.taxOther;
  }

  function settingsFor(home, assumptions) {
    const s = { ...DEFAULTS, ...assumptions };
    for (const k of OVERRIDES) if (has(home[k])) s[k] = Number(home[k]);
    return s;
  }

  function insuranceFor(home, s) {
    if (has(home.insurance)) return Number(home.insurance);
    return Math.max(s.insMin, num(home.sqft) * s.insPerSqft);
  }

  const canScore = home => num(home.price) > 0 && num(home.rent) > 0;

  // Everything about one home at one price.
  function analyze(home, assumptions, price) {
    const s = settingsFor(home, assumptions);
    price = num(price, num(home.price));
    const rent = num(home.rent), other = num(home.otherIncome);
    const fixed = num(home.hoa) + num(home.utilities);
    const d = s.downPct / 100, v = s.vacancyPct / 100, rep = s.repairsPct / 100;
    const cap = s.capexPct / 100, m = s.mgmtPct / 100, t = taxRate(home.city, s) / 100;
    const insurance = insuranceFor(home, s) / 12;
    const loan = price * (1 - d);
    const pi = payment(s.rate, s.termYears, loan);
    const mi = loan * s.miPct / 1200;
    const mortgage = pi + mi;
    const tax = price * t / 12;
    const vacancy = rent * v, repairs = rent * rep, capex = rent * cap, mgmt = rent * (1 - v) * m;
    const noi = rent + other - vacancy - repairs - capex - mgmt - tax - insurance - fixed;
    const cashFlow = noi - mortgage;
    const cashToClose = price * d + price * s.closingPct / 100 + s.makeReady + loan * s.pointsPct / 100;

    const badVac = Math.min(1, 2 * v), badRent = rent * 0.9;
    const badYear = badRent * (1 - badVac - rep - cap - (1 - badVac) * m) + other - tax - insurance - fixed - mortgage;

    const keep = 1 - v - rep - cap - m * (1 - v);
    const perDollar = t / 12 + (1 - d) * (payment(s.rate, s.termYears, 1) + s.miPct / 1200);
    const beforePrice = rent * keep + other - insurance - fixed;
    const maxPrice = goal => Math.max(0, (beforePrice - goal) / perDollar);
    const rentFor = goal => (tax + insurance + fixed + mortgage - other + goal) / keep;

    return {
      price, rent, loan, pi, mi, mortgage, tax, insurance, vacancy, repairs, capex, mgmt, fixed, other,
      noi, cashFlow, cashToClose, badYear,
      annual: cashFlow * 12,
      cashOnCash: cashToClose > 0 ? cashFlow * 12 / cashToClose : 0,
      capRate: price > 0 ? noi * 12 / price : 0,
      dscr: mortgage > 0 ? noi / mortgage : 0,
      rentToPrice: price > 0 ? rent / price : 0,
      breakEvenRent: rentFor(0), targetRent: rentFor(s.target),
      breakEvenPrice: maxPrice(0), walkAway: maxPrice(s.target),
      target: s.target, settings: s,
    };
  }

  // How a home does at its asking price.
  function score(home, assumptions) {
    if (!canScore(home)) return { result: 'unscored', off: null, r: null };
    const r = analyze(home, assumptions, home.price);
    const off = Math.max(0, 1 - r.walkAway / Number(home.price));
    const result = r.cashFlow >= r.target ? 'pass' : off <= 0.2 ? 'near' : r.cashFlow >= 0 ? 'thin' : 'loss';
    return { result, off, r };
  }

  function verdict(r) {
    if (r.cashFlow < 0) return ['loss', 'Loses money every month. Pass or renegotiate.'];
    if (r.cashFlow < r.target) return ['thin', r.badYear < 0
      ? 'Positive, but under your target and negative in a bad year.'
      : 'Positive and survives a bad year, but under your target.'];
    if (r.badYear < 0) return ['near', 'Meets your target, but goes negative in a bad year.'];
    return ['pass', 'Meets your target and survives a bad year.'];
  }

  const LOANS = [
    { name: 'Conventional, 25% down', downPct: 25, rate: 7.875, pointsPct: 0, note: 'Lowest risk. Most cash up front. Qualifies on your income.' },
    { name: 'Conventional, 20% down', downPct: 20, rate: 8.125, pointsPct: 0, note: 'Less cash in, higher rate. Often single-unit homes only.' },
    { name: 'DSCR loan, 25% down', downPct: 25, rate: 7.75, pointsPct: 1.5, note: "Qualifies on the property's rent, not your income. Watch for points and prepayment penalties." },
  ];

  root.Model = { DEFAULTS, OVERRIDES, LOANS, analyze, score, verdict, payment, canScore, insuranceFor, settingsFor, has, num };
  if (typeof module !== 'undefined') module.exports = root.Model;
})(typeof window !== 'undefined' ? window : globalThis);
