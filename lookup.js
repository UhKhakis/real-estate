// Address lookup: asks the lookup service (see lookup-service/) and turns its answer into calculator fields.
(function (root) {
  const TYPES = { 'Single Family': 'House', Townhouse: 'Townhome', 'Multi-Family': 'Multi-family' };
  const CITIES = ['Bryan', 'College Station'];
  const blank = v => v === undefined || v === null || v === '';
  const drop = o => Object.fromEntries(Object.entries(o).filter(([, v]) => !blank(v)));
  // RentCast gives the rent for one unit of these, and the calculator needs the whole building.
  const perUnit = l => ['Multi-Family', 'Apartment'].includes(l?.property?.type);
  const number = s => /^\s*(\d+)/.exec(s || '')?.[1];

  // What a lookup says about a home, in the calculator's own fields.
  function fields(l) {
    if (!l) return {};
    const p = l.property || {}, r = l.rent || {}, usd = n => '$' + Math.round(n).toLocaleString('en-US');
    return drop({
      address: p.street, zip: p.zip, city: p.city && (CITIES.includes(p.city) ? p.city : 'Other Brazos County'),
      type: TYPES[p.type] || p.type, beds: blank(p.beds) ? '' : blank(p.baths) ? `${p.beds} bed` : `${p.beds}/${p.baths}`, sqft: p.sqft, year: p.year,
      rent: perUnit(l) ? '' : r.amount,
      rentBasis: r.amount && !perUnit(l) ? `RentCast estimate, ${l.date}${r.low && r.high ? ` (${usd(r.low)} to ${usd(r.high)})` : ''}` : '',
    });
  }

  const sameHouse = (asked, l) => !number(l.property?.street) || number(asked) === number(l.property.street);

  // Fills blanks and refreshes what an earlier lookup filled. Numbers the person typed always stay.
  function fill(draft, l, isSaved) {
    const now = fields(l), before = fields(draft.lookup), out = { lookup: l };
    const free = k => blank(draft[k]) || String(draft[k]) === String(before[k]);
    for (const k of ['type', 'beds', 'sqft', 'year', 'rent']) {
      if (!free(k)) continue;
      if (!blank(now[k])) out[k] = now[k]; else if (!blank(draft[k]) && !isSaved) out[k] = '';
    }
    if ('rent' in out) out.rentBasis = now.rentBasis || '';
    for (const k of ['address', 'city', 'zip']) if (!blank(now[k]) && (!isSaved || blank(draft[k]))) out[k] = now[k];
    return out;
  }

  // A street alone could match a house in another state and use up requests.
  function toAsk(text) {
    const t = String(text || '').replace(/\s+/g, ' ').trim().replace(/,$/, '');
    if (!/^\d+\S*\s+\S/.test(t)) return { error: 'Start with the house number and street.' };
    if (!/\b\d{5}$/.test(t) && !/,\s*[a-z]/i.test(t) && !/\b(bryan|college station)\b/i.test(t)) return { error: 'Add the city or ZIP after the street.' };
    if (/\b(TX|Texas)\b/i.test(t)) return { address: t };
    const zip = /^(.*?),?\s+(\d{5})$/.exec(t);
    return { address: zip && zip[1] ? `${zip[1]}, TX ${zip[2]}` : `${t}, TX` };
  }
  const describe = h => [h.address, CITIES.includes(h.city) ? h.city : '', `TX ${h.zip || ''}`.trim()].filter(Boolean).join(', ');

  // Your sign-in goes to this address, so only a Cloudflare Workers link is accepted.
  function serviceUrl(text) {
    let u; try { u = new URL(String(text).trim().replace(/^(?!https?:)/i, 'https://')); } catch (e) { return ''; }
    return u.protocol === 'https:' && !u.port && !u.username && /^[\w-]+\.[\w-]+\.workers\.dev$/.test(u.hostname) ? u.origin : '';
  }

  async function call(url, token, address) {
    let res, body;
    try {
      res = await fetch(url + (address ? '/lookup' : '/usage'), { method: address ? 'POST' : 'GET', headers: { authorization: `Bearer ${token}`, ...(address && { 'content-type': 'application/json' }) }, body: address && JSON.stringify({ address }) });
      body = await res.json();
    } catch (e) { throw new Error("The lookup service can't be reached. Check your connection and the service link on the Assumptions page."); }
    if (!res.ok) throw Object.assign(new Error(body.error || 'The lookup failed. Try again in a minute.'), { usage: body.usage });
    return body;
  }

  root.Lookup = { fields, fill, toAsk, describe, serviceUrl, sameHouse, perUnit, call };
  if (typeof module !== 'undefined') module.exports = root.Lookup;
})(typeof window !== 'undefined' ? window : globalThis);
