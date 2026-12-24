// Turns a scan's listings into changes to the saved homes. Pure functions, tested with node --test.
(function (root) {
  const M = root.Model || require('./model.js');
  const words = { street: 'st', avenue: 'ave', drive: 'dr', road: 'rd', lane: 'ln', court: 'ct', circle: 'cir', place: 'pl', apt: '', unit: '', north: 'n', south: 's', east: 'e', west: 'w' };
  const zpid = link => /\/(\d+)_zpid/.exec(link || '')?.[1];
  const place = h => `${h.address || ''}`.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').map(w => words[w] ?? w).filter(Boolean).join(' ') + '|' + (h.zip || '');
  const text = (v, n = 160) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, n) : '');
  const amount = (v, max) => (Number.isFinite(Number(v)) && Number(v) > 0 && Number(v) <= max ? Number(v) : undefined);
  const CITIES = ['Bryan', 'College Station'];

  // Listings come from web pages, so keep only known fields in known shapes.
  function tidy(l) {
    const link = text(l.link, 400);
    return {
      address: text(l.address), city: CITIES.includes(l.city) ? l.city : 'Other Brazos County', zip: text(l.zip, 5), type: text(l.type, 40), beds: text(l.beds, 30),
      sqft: amount(l.sqft, 100000), year: amount(l.year, 2100), price: amount(l.price, 5e7), rent: amount(l.rent, 1e5), hoa: amount(l.hoa, 5000),
      rentBasis: text(l.rentBasis), notes: text(l.notes, 400), link: /^https:\/\//.test(link) ? link : '',
      state: ['active', 'pending', 'gone'].includes(l.state) ? l.state : 'active',
    };
  }
  const drop = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ''));

  function mergeScan(homes, scan, assumptions) {
    const byId = {}, byPlace = {}, changes = {};
    for (const [id, h] of Object.entries(homes)) { if (zpid(h.link)) byId[zpid(h.link)] = id; byPlace[place(h)] = id; }
    const date = text(scan.date, 10), label = { active: 'Active', pending: 'Pending', gone: 'No longer listed' };
    let added = 0, cuts = 0, checked = 0;
    for (const raw of Array.isArray(scan.listings) ? scan.listings.slice(0, 1500) : []) {
      const l = tidy(raw || {}); if (!l.address) continue;
      checked++;
      const status = `${label[l.state]} (Zillow, ${date})`, id = byId[zpid(l.link)] || byPlace[place(l)];
      if (id) {
        const h = homes[id], next = { ...h, status };
        if (h.stage === 'Owned') continue;
        if (!h.link && l.link) next.link = l.link;
        if (l.price && l.price !== Number(h.price)) {
          Object.assign(next, { price: l.price, priceWas: h.price, priceChanged: date });
          if (l.price < Number(h.price) && l.state === 'active' && (h.stage !== 'Passed' || M.score(next, assumptions).result === 'pass')) { next.isNew = true; cuts++; }
        }
        changes[id] = drop(next);
        continue;
      }
      if (l.state !== 'active' || !M.canScore(l)) continue;
      const { state, ...rest } = l, home = drop({ ...rest, repairsPct: l.year && l.year < 1980 ? 10 : 8, status, stage: 'Scanned', added: date, isNew: true });
      // Only homes that pass, or would with 20% or less off, are worth adding.
      if (!['pass', 'near'].includes(M.score(home, assumptions).result)) continue;
      const nid = 'z' + (zpid(l.link) || place(l).replace(/[^a-z0-9]+/g, '-'));
      changes[nid] = home; byPlace[place(l)] = nid; if (zpid(l.link)) byId[zpid(l.link)] = nid;
      homes = { ...homes, [nid]: home }; added++;
    }
    return { changes, checked, added, cuts };
  }
  root.ScanMerge = { mergeScan, tidy, place };
  if (typeof module !== 'undefined') module.exports = root.ScanMerge;
})(typeof window !== 'undefined' ? window : globalThis);
