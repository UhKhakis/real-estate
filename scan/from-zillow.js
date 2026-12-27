// Turns saved Zillow connector search results into the scan's results file, and lists the homes worth a closer look.
//   node scan/from-zillow.js settings.json results.json search1.txt [search2.txt ...]
// settings.json is what `scan.js areas` prints, plus "date" and "covered": [{ "zip": "77803", "maxPrice": 400000 }].
// List a ZIP under covered only if its searches came back whole: totalMatchingCount equals displayResultsCount.
// A ZIP in a search that was cut off is dropped from covered, so leave that file out once you've split the search.
const fs = require('fs');
const M = require('../model.js'), S8 = require('../section8.js');

// HUD FY2026 Fair Market Rents by ZIP and bedrooms.
const FMR = {
  77801: { 1: 990, 2: 1090, 3: 1530, 4: 1680 }, 77802: { 2: 1380, 3: 1920, 4: 2240 },
  77803: { 1: 1060, 2: 1160, 3: 1610, 4: 1890 }, 77807: { 2: 1280, 3: 1780, 4: 2080 },
};
const TYPES = { singleFamily: 'House', townhome: 'Townhome', condo: 'Condo', multiFamily: 'Multi-unit', manufactured: 'Manufactured' };
const CHOICES = { House: ['House'], Townhome: ['Condo or townhome'], Condo: ['Condo or townhome'], 'Multi-unit': ['Duplex', 'Triplex or fourplex'], Manufactured: ['Manufactured'] };

function convert(raw, settings) {
  const seen = new Set(), out = [];
  for (const { result: r } of raw.results || []) {
    const a = r?.formattedAddress || {}, price = r?.price?.filteredPrice, link = (r?.homeDetailsPageUrl || '').split('?')[0];
    // Skip builder floor plans, homes with no price, and mobile homes on rented lots.
    if (!TYPES[r?.homeType] || !(price > 0) || !link.includes('/homedetails/') || r.fixtureClassification === 'representative' || /stone meadow cir/i.test(a.line1) || seen.has(link)) continue;
    seen.add(link);
    const type = TYPES[r.homeType], beds = r.bedroomCount, l = { address: a.line1, city: a.city, zip: a.postalCode, type, price, link, state: 'active' };
    if (beds) l.beds = `${beds}/${r.bathroomCount || '?'}`;
    if (r.livingAreaSquareFeet) l.sqft = r.livingAreaSquareFeet;
    // The search has no HOA or unit count, so condos, townhomes and multi-unit homes get a rent only after a closer look.
    const fmr = type === 'House' && FMR[l.zip]?.[Math.min(beds, 4)];
    if (fmr) Object.assign(l, { rent: fmr, rentBasis: 'Fair Market Rent (ZIP)' });
    const fits = (!settings.maxPrice || price <= settings.maxPrice) && (!settings.minBeds || beds >= settings.minBeds)
      && (!settings.types?.length || CHOICES[type].some(t => settings.types.includes(t)));
    if (!fits) l.updateOnly = true;
    out.push(l);
  }
  return out;
}

if (require.main === module) {
  const [settingsFile, outFile, ...files] = process.argv.slice(2);
  if (!files.length) { console.error('Use: from-zillow.js settings.json results.json search1.txt ...'); process.exit(1); }
  const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8')), byLink = {}, cut = new Set();
  for (const f of files) {
    const raw = JSON.parse(fs.readFileSync(f, 'utf8')), c = raw.resultCounts || {};
    if (!(c.totalMatchingCount <= c.displayResultsCount)) {
      const zips = [...new Set((raw.results || []).map(x => x.result?.formattedAddress?.postalCode))];
      zips.forEach(z => cut.add(z));
      console.log(`${f} is cut off: ${c.displayResultsCount} of ${c.totalMatchingCount}. Not counting ${zips.join(', ')} as fully read. Split the search by price or ZIP.`);
    }
    for (const l of convert(raw, settings)) byLink[l.link] = l;
  }
  const listings = Object.values(byLink);
  fs.writeFileSync(outFile, JSON.stringify({ date: settings.date, covered: (settings.covered || []).filter(c => !cut.has(String(c.zip))), listings }, null, 1));
  console.log(`${listings.length} listings. Look closer at:`);
  const row = l => `${l.address}, ${l.zip} | ${l.type} ${l.beds || ''} | $${l.price}`;
  const noRent = {}, voucher = [];
  for (const l of listings.filter(l => !l.updateOnly)) {
    if (settings.section8 !== false) { const v = S8.evaluate(l, {}); if (v.r && v.off <= 0.25 && v.upkeep.level !== 'high') voucher.push([l, v]); }
    if (!l.rent) { if (l.type !== 'House') (noRent[l.address.replace(/ (apt|unit|#).*$/i, '')] ||= []).push(l); continue; }
    const { off } = M.score(l, {});
    if (off <= 0.25) console.log(`${row(l)} | needs ${Math.round(off * 100)}% off at $${l.rent} rent | ${l.link}`);
  }
  if (voucher.length) console.log('Section 8 candidates. Find the year built and the rent estimate:');
  for (const [l, v] of voucher) console.log(`${row(l)} | needs ${Math.round(v.off * 100)}% off at up to $${v.rent} rent | ${l.link}`);
  console.log('No rent yet, by building:');
  for (const [building, ls] of Object.entries(noRent)) console.log(`${building}, ${ls[0].zip} | ${ls.length} ${ls[0].type}, from $${Math.min(...ls.map(l => l.price))}${ls.length === 1 ? ` | ${ls[0].link}` : ''}`);
}
module.exports = { convert };
