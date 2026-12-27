// Turns a scan's listings into changes to the saved homes. Pure functions, tested with node --test.
(function (root) {
  const M = root.Model || require('./model.js');
  const S8 = root.Section8 || require('./section8.js');
  const words = { street: 'st', avenue: 'ave', drive: 'dr', road: 'rd', lane: 'ln', court: 'ct', circle: 'cir', place: 'pl', apt: '', unit: '', north: 'n', south: 's', east: 'e', west: 'w' };
  const zpid = link => /\/(\d+)_zpid/.exec(link || '')?.[1];
  const place = h => `${h.address || ''}`.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').map(w => words[w] ?? w).filter(Boolean).join(' ') + '|' + (h.zip || '');
  const text = (v, n = 160) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, n) : '');
  const amount = (v, max) => (Number.isFinite(Number(v)) && Number(v) > 0 && Number(v) <= max ? Number(v) : undefined);
  const CITIES = ['Bryan', 'College Station', 'Outside Brazos County'];

  // Listings come from web pages, so keep only known fields in known shapes.
  function tidy(l) {
    const link = text(l.link, 400);
    return {
      address: text(l.address), city: CITIES.includes(l.city) ? l.city : 'Other Brazos County', zip: text(l.zip, 5), type: text(l.type, 40), beds: text(l.beds, 30),
      sqft: amount(l.sqft, 100000), year: amount(l.year, 2100), price: amount(l.price, 5e7), rent: amount(l.rent, 1e5), hoa: amount(l.hoa, 5000),
      rentBasis: text(l.rentBasis), notes: text(l.notes, 400), link: /^https:\/\//.test(link) ? link : '',
      zillowRent: amount(l.zillowRent, 1e5), zillowValue: amount(l.zillowValue, 5e7), updateOnly: l.updateOnly === true,
      state: ['active', 'pending', 'gone'].includes(l.state) ? l.state : 'active',
    };
  }
  // What Zillow said, kept apart from the numbers you enter. Estimates carry their own date because not every scan looks them up.
  function zillowFacts(old, l, date) {
    const z = { ...old, checked: date };
    if (l.link.includes('zillow.com/')) z.link = l.link;
    if (l.zillowRent || l.zillowValue) Object.assign(z, drop({ rent: l.zillowRent, value: l.zillowValue }), { estimated: date });
    return z;
  }
  // A listing on the same street with the same house number, even if Zillow writes the address another way.
  const sameSpot = (h, listings) => {
    const [num, ...rest] = place(h).split('|')[0].split(' '), street = rest.filter(w => /^[a-z0-9]{3,}$/.test(w) && w !== num).sort((a, b) => b.length - a.length)[0];
    return listings.some(l => l.zip === String(h.zip) && ` ${place(l).split('|')[0]} `.includes(` ${num} `) && (!street || place(l).includes(street)));
  };
  const drop = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ''));

  // section8: also keep homes that work as Section 8 rentals, and say how many clear the target that way.
  function mergeScan(homes, scan, assumptions, { section8 = true } = {}) {
    const voucher = h => section8 && S8.worthSaving(h, assumptions), clears = h => section8 && ['fit', 'check'].includes(S8.evaluate(h, assumptions).result);
    const saved = homes;
    const byId = {}, byPlace = {}, changes = {};
    for (const [id, h] of Object.entries(homes)) { if (zpid(h.link)) byId[zpid(h.link)] = id; byPlace[place(h)] = id; }
    const date = text(scan.date, 10), label = { active: 'Active', pending: 'Pending', gone: 'No longer listed' };
    const seen = [];
    let added = 0, cuts = 0, checked = 0, missing = 0, vouchers = 0;
    for (const raw of Array.isArray(scan.listings) ? scan.listings.slice(0, 1500) : []) {
      const l = tidy(raw || {}); if (!l.address) continue;
      checked++; seen.push(l);
      const status = `${label[l.state]} (Zillow, ${date})`, id = byId[zpid(l.link)] || byPlace[place(l)];
      if (id) {
        const h = homes[id], next = { ...h, status, zillow: zillowFacts(h.zillow, l, date) };
        if (h.stage === 'Owned') continue;
        if (!h.link && l.link) next.link = l.link;
        // The Section 8 check needs these. What you entered always stays.
        for (const k of ['year', 'hoa', 'beds']) if ((h[k] === undefined || h[k] === null || h[k] === '') && l[k]) next[k] = l[k];
        if (l.price && l.price !== Number(h.price)) {
          Object.assign(next, { price: l.price, priceWas: h.price, priceChanged: date });
          if (l.price < Number(h.price) && l.state === 'active' && (h.stage !== 'Passed' || M.score(next, assumptions).result === 'pass' || clears(next))) { next.isNew = true; cuts++; }
        }
        changes[id] = drop(next);
        continue;
      }
      if (l.updateOnly || l.state !== 'active') continue;
      const { state, updateOnly, zillowRent, zillowValue, ...rest } = l, home = drop({ ...rest, zillow: zillowFacts({}, l, date), repairsPct: l.year && l.year < 1980 ? 10 : 8, status, stage: 'Scanned', added: date, isNew: true });
      // Only homes that pass either way, or would with 20% or less off, are worth adding.
      if (!['pass', 'near'].includes(M.score(home, assumptions).result) && !voucher(home)) continue;
      if (clears(home)) vouchers++;
      const nid = 'z' + (zpid(l.link) || place(l).replace(/[^a-z0-9]+/g, '-'));
      changes[nid] = home; byPlace[place(l)] = nid; if (zpid(l.link)) byId[zpid(l.link)] = nid;
      homes = { ...homes, [nid]: home }; added++;
    }
    // The scan can't see saved homes, so it says which ZIPs it read in full. A saved home missing from one is no longer an active listing.
    const covered = Object.fromEntries((Array.isArray(scan.covered) ? scan.covered : []).map(c => [text(c?.zip, 5), Number(c?.maxPrice) || 0]));
    for (const [id, h] of Object.entries(saved)) {
      if (changes[id] || h.stage === 'Owned' || h.stage === 'Passed' || !/^(active|listed as of)/i.test(h.status || '')) continue;
      // Near the price ceiling, a small increase could hide a home that is still for sale.
      if (!(Number(h.price) > 0 && Number(h.price) <= covered[h.zip] * 0.9) || /\blot\b|land|manufactured|2 houses|house \+|\d fourplexes/i.test(h.type || '') || sameSpot(h, seen)) continue;
      changes[id] = { ...h, status: `Not in Zillow's active listings (${date})`, zillow: { ...h.zillow, checked: date } }; missing++;
    }
    return { changes, checked, added, cuts, missing, vouchers };
  }
  // Homes the person asked for by name. They're saved and starred whatever the model says. use: 'live' means they might live there.
  function saveRequested(homes, requests) {
    const changes = {};
    for (const raw of requests) {
      const l = tidy(raw || {}), date = text(raw?.date, 10); if (!l.address) continue;
      const { state, updateOnly, zillowRent, zillowValue, ...facts } = l, all = { ...homes, ...changes };
      const id = Object.keys(all).find(k => (zpid(l.link) && zpid(all[k].link) === zpid(l.link)) || place(all[k]) === place(l)) || 'z' + (zpid(l.link) || place(l).replace(/[^a-z0-9]+/g, '-'));
      const old = all[id] || { added: date, isNew: true };
      // What's already saved wins over the listing.
      changes[id] = drop({ ...facts, status: `Active (Zillow, ${date})`, zillow: zillowFacts({}, l, date), ...drop(old), star: true, use: raw.use === 'live' ? 'live' : old.use, stage: !old.stage || old.stage === 'Scanned' ? 'Watching' : old.stage });
    }
    return changes;
  }
  root.ScanMerge = { mergeScan, saveRequested, tidy, place };
  if (typeof module !== 'undefined') module.exports = root.ScanMerge;
})(typeof window !== 'undefined' ? window : globalThis);
