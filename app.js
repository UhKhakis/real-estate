(function () {
  const M = Model, S8 = Section8, S = Store.state;
  const $ = (q, el = document) => el.querySelector(q);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US');
  const signed = n => (Math.round(n) > 0 ? '+' : '') + money(n);
  const pct = (n, d = 1) => (n * 100).toFixed(d) + '%';
  const cash = n => `<span class="${Math.round(n) < 0 ? 'neg' : ''}">${signed(n)}</span>`;
  const today = () => new Date().toLocaleDateString('en-CA');
  const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  const STAGES = ['Scanned', 'Watching', 'Toured', 'Offered', 'Under contract', 'Owned', 'Passed'];
  const CITIES = ['Bryan', 'College Station', 'Other Brazos County', 'Outside Brazos County'];
  const RESULTS = { pass: ['●', 'Clears target', 'pass'], near: ['◆', 'Within 20% off', 'near'], thin: ['○', 'Positive, under target', 'rest'], loss: ['▽', 'Loses money', 'rest'], unscored: ['–', 'Not scored', 'rest'], live: ['★', 'Potential primary residence', 'near'] };
  // A home you might live in is kept on the list but never judged as a rental.
  const toLive = h => h.use === 'live';
  // Off the market, so not worth suggesting. The Section 8 filters for each result still show them.
  const offMarket = h => /off market|pending|sold|no longer|not in zillow/i.test(h.status || '');
  const S8_RESULTS = { fit: ['●', 'Good fit', 'pass'], check: ['○', 'Worth checking', 'pass'], near: ['◆', 'Within 20% off', 'near'], upkeep: ['▲', 'Too much upkeep', 'rest'], no: ['▽', "Doesn't pay", 'rest'], unscored: ['–', 'Missing details', 'rest'] };
  const UPKEEP = { low: 'Low', medium: 'Medium', high: 'High', unknown: 'Unknown' };
  const SCAN_TYPES = ['House', 'Duplex', 'Triplex or fourplex', 'Condo or townhome', 'Manufactured'];

  const assumptions = () => ({ ...M.DEFAULTS, ...S8.DEFAULTS, ...S.meta.assumptions });
  const homes = () => Object.entries(S.homes).map(([id, h]) => ({ id, ...h }));
  const strip = ({ id, ...h }) => h;
  const stageOf = h => STAGES.includes(h.stage) ? h.stage : 'Scanned';
  const where = h => [h.city, h.zip].filter(Boolean).join(' ');
  const facts = h => [h.type, h.beds, h.sqft && Number(h.sqft).toLocaleString('en-US') + ' sq ft', h.year && 'built ' + h.year].filter(Boolean).join(' · ');
  function listing(h) {
    if (/^https:\/\//.test(h.link || '')) {
      const onZillow = /^https:\/\/(www\.)?zillow\.com\//.test(h.link);
      return `<a class="ext" href="${esc(h.link)}" target="_blank" rel="noopener noreferrer">${onZillow ? 'Zillow' : 'Listing'}</a>`;
    }
    return zillow(`${h.address || ''} ${h.city || ''} TX ${h.zip || ''}`, 'Search Zillow', 'ext');
  }
  // Stays in the page while hidden, so it can appear as soon as a link is pasted.
  function openListing(link) {
    const url = (link || '').trim(), ok = /^https:\/\//.test(url);
    return `<a class="btn" id="open-listing" target="_blank" rel="noopener noreferrer"${ok ? ` href="${esc(url)}"` : ' hidden'}>${/^https:\/\/(www\.)?zillow\.com\//.test(url) ? 'Open on Zillow' : 'Open listing'}</a>`;
  }
  function zillow(place, label, cls = '') {
    const q = place.replace(/[#&/,]/g, ' ').trim().replace(/\s+/g, '-');
    return `<a${cls && ` class="${cls}"`} href="https://www.zillow.com/homes/${encodeURIComponent(q)}_rb/" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
  }
  const perUnit = h => /plex|multi/i.test(h.type || '') || /^\d+ x /.test(h.beds || '');
  const zillowRent = h => h.zillow?.rent ? `${money(h.zillow.rent)}${perUnit(h) ? ' per unit' : ''}` : '';
  const zillowPanel = h => !h.zillow ? '' : `<h2 style="font-size:19px;margin-top:24px">What Zillow shows</h2><dl class="zillow"><dt>Status</dt><dd>${esc(h.status || 'Unknown')}</dd><dt>Last checked</dt><dd>${esc(h.zillow.checked)}</dd>${h.zillow.rent ? `<dt>Rent estimate</dt><dd>${zillowRent(h)}</dd>` : ''}${h.zillow.value ? `<dt>Home value estimate</dt><dd>${money(h.zillow.value)}</dd>` : ''}</dl>
      <p class="small">${h.zillow.estimated ? `Estimates from ${esc(h.zillow.estimated)}. They never replace the rent you enter.` : 'The scan looks up estimates only for homes close to your target.'}${/^https:\/\/www\.zillow\.com\//.test(h.zillow.link || '') ? ` <a href="${esc(h.zillow.link)}" target="_blank" rel="noopener noreferrer">See it on Zillow</a>` : ''}</p>`;
  const chip = k => { const [i, t, c] = RESULTS[k]; return `<span class="chip"><span aria-hidden="true" style="color:var(--${c});margin-right:6px">${i}</span>${t}</span>`; };
  const s8chip = k => { const [i, t, c] = S8_RESULTS[k]; return `<span class="chip"><span aria-hidden="true" style="color:var(--${c});margin-right:6px">${i}</span>${t}</span>`; };
  // Without a confirmed market rent, the Section 8 number is a ceiling.
  const s8cash = v => `${v.market === null && !v.set ? 'up to ' : ''}${cash(v.r.cashFlow)}`;
  const options = (list, on) => list.map(o => `<option${o === on ? ' selected' : ''}>${esc(o)}</option>`).join('');

  // ---- state that belongs to this visit ----
  const blank = () => ({ city: 'Bryan', stage: 'Watching' });
  let ui = { view: '', q: '', result: '', stage: '', sort: 'cash', s8: '', shown: 25, draft: blank(), draftId: null, dirty: false, touched: {}, stepHome: '' };
  let toastTimer, merging = '';
  window.claude?.hot?.snapshot?.(() => ({ ui }));

  function toast(text, undo, ms) {
    const t = $('#toast');
    t.innerHTML = `<span>${esc(text)}</span>${undo ? '<button>Undo</button>' : ''}`;
    t.hidden = false;
    if (undo) $('button', t).onclick = () => { t.hidden = true; undo(); };
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms || (undo ? 9000 : 3500));
  }
  const attempt = (job, ok, undo) => job.then(() => ok && toast(ok, undo), e => toast(e.message));
  const patchHome = (id, fields, ok) => attempt(Store.saveHome(id, { ...S.homes[id], ...fields }), ok);

  // ---- Homes ----
  function scored() {
    const a = assumptions();
    return homes().map(h => toLive(h) ? { h, result: 'live', off: null, r: null, v: { result: 'live', r: null } } : { h, ...M.score(h, a), v: S8.evaluate(h, a) });
  }

  function filtered(list) {
    const words = ui.q.toLowerCase().split(/\s+/).filter(Boolean);
    const out = list.filter(({ h, result, v }) =>
      words.every(w => `${h.address} ${where(h)} ${h.type} ${h.notes || ''}`.toLowerCase().includes(w)) &&
      (!ui.result || result === ui.result) &&
      (!ui.s8 || (ui.s8 === 'works' ? ['fit', 'check', 'near'].includes(v.result) && !offMarket(h) && stageOf(h) !== 'Owned' : v.result === ui.s8)) &&
      (ui.stage === 'new' ? h.isNew : ui.stage ? stageOf(h) === ui.stage : stageOf(h) !== 'Passed'));
    const low = -Infinity, by = {
      cash: x => x.r ? -x.r.cashFlow : Infinity, s8: x => x.v.r ? -x.v.r.cashFlow : Infinity, off: x => x.off ?? Infinity,
      price: x => M.num(x.h.price, Infinity), rent: x => -M.num(x.h.rent, low), recent: x => -(Date.parse(x.h.added) || 0),
    }[ui.sort];
    return out.sort((x, y) => { const a = by(x), b = by(y); return a === b ? String(x.h.address).localeCompare(String(y.h.address)) : a - b; });
  }

  function homesView() {
    const list = scored(), can = list.filter(x => x.r && stageOf(x.h) !== 'Passed'), can8 = list.filter(x => !['Passed', 'Owned'].includes(stageOf(x.h)) && !offMarket(x.h)), target = assumptions().target;
    if (!list.length) return `<h1>Save your first home</h1><div class="empty"><p>Paste a listing link, price and rent, and you'll see the monthly cash flow and the most you can pay.</p>
      <div class="row"><button class="primary" data-act="new">Add a home</button><a class="btn" href="#assumptions">${'Restore a backup'}</a></div></div>`;
    const pass = can.filter(x => x.result === 'pass').length, s8 = k => can8.filter(x => x.v.result === k).length;
    const stars = list.filter(x => x.h.star).sort((a, b) => (a.h.rank ?? 99) - (b.h.rank ?? 99));
    return `<h1><mark>${pass} of ${can.length}</mark> homes clear${pass === 1 ? 's' : ''} ${money(target)} a month at asking</h1>
      <p class="sub lead">For sale now as Section 8 rentals: ${s8('fit')} good ${s8('fit') === 1 ? 'fit' : 'fits'}, ${s8('check')} worth checking, ${s8('near')} within 20% off. <button class="link" data-act="show-s8">Show them</button></p>
      <div class="row"><button class="primary" data-act="new">Add a home</button></div>
      <div id="plot"></div><div id="picked" aria-live="polite"></div>
      <h2>Shortlist${stars.length ? ` <small>${stars.length} ${stars.length === 1 ? 'home' : 'homes'}</small>` : ''}</h2><p class="sub">Offers are yours to change. Everything else recalculates.</p>
      ${stars.length ? `<div class="cards shortlist">${stars.map(card).join('')}</div>` : '<p>Star a home below to keep it here with its offer price.</p>'}
      <h2>All homes</h2><div id="list-tools"></div><div id="homes-list"></div>`;
  }

  function card({ h, r, v }) {
    const offer = M.num(h.offer, M.num(h.price)), live = toLive(h), o = !live && M.canScore(h) ? M.analyze(h, assumptions(), offer) : null;
    const below = o && h.price > 0 ? 1 - offer / h.price : 0;
    return `<article class="card" data-id="${esc(h.id)}"><div><h3><button data-act="open">${esc(h.address)}</button></h3><small>${esc(where(h))} · ${esc(facts(h))}</small></div>
      ${o ? `<div><div class="big">${cash(o.cashFlow)}<span class="small"> /mo at your offer</span></div>
        <span class="small">${o.cashFlow >= o.target ? 'Clears your target' : 'Under your target'}${o.badYear < 0 ? `, ${money(o.badYear)} in a bad year` : ''}</span></div>` : live ? '<div><span class="tag">Potential primary residence</span></div>' : '<p>Add a price and rent to score this home.</p>'}
      <label>Your offer<input class="fill" type="number" inputmode="numeric" min="0" step="500" data-act="offer" value="${esc(h.offer ?? h.price)}"></label>
      <dl class="facts"><div><dt>Asking</dt><dd>${h.price ? money(h.price) : 'Not set'}${h.priceWas > h.price ? ` <small>was ${money(h.priceWas)}</small>` : ''}</dd></div>${o ? `<div><dt>${below < 0 ? 'Above' : 'Below'} asking</dt><dd>${pct(Math.abs(below), 0)}</dd></div><div><dt>At asking price</dt><dd>${cash(r.cashFlow)}</dd></div><div><dt>Most you can pay</dt><dd>${money(o.walkAway)}</dd></div><div><dt>Cash to close</dt><dd>${money(o.cashToClose)}</dd></div>` : ''}${h.zillow?.rent ? `<div><dt>Zillow rent estimate</dt><dd>${zillowRent(h)}</dd></div>` : ''}${live ? '' : `<div><dt>Section 8 at asking</dt><dd>${v.r ? s8cash(v) : S8_RESULTS[v.result][1]}</dd></div>`}</dl>
      ${h.status ? `<small>${esc(h.status)}</small>` : ''}<div class="row" style="margin-top:auto"><select aria-label="Stage for ${esc(h.address)}" data-act="stage" style="flex:1 1 130px;width:auto">${options(STAGES, stageOf(h))}</select>${listing(h)}</div></article>`;
  }

  function listTools() {
    const all = homes(), count = s => all.filter(h => stageOf(h) === s).length, fresh = all.filter(h => h.isNew).length;
    const b = (key, label, n) => `<button data-act="filter-stage" data-key="${key}" aria-pressed="${ui.stage === key}">${label} ${n}</button>`;
    return `<div class="stages">${b('', 'All active', all.length - count('Passed'))}${fresh ? b('new', 'New and price cuts', fresh) : ''}${STAGES.map(s => b(s, s, count(s))).join('')}</div>
      <div class="row filters"><label class="search">Search<input id="q" type="search" placeholder="Address, ZIP, type or note" value="${esc(ui.q)}"></label>
      <label>Result<select id="f-result"><option value="">Any result</option>${Object.entries(RESULTS).map(([k, v]) => `<option value="${k}"${ui.result === k ? ' selected' : ''}>${v[1]}</option>`).join('')}</select></label>
      <label>Section 8<select id="f-s8"><option value="">Any</option><option value="works"${ui.s8 === 'works' ? ' selected' : ''}>For sale and could work</option>${Object.entries(S8_RESULTS).map(([k, v]) => `<option value="${k}"${ui.s8 === k ? ' selected' : ''}>${v[1]}</option>`).join('')}</select></label>
      <label>Sort by<select id="f-sort">${[['cash', 'Best cash flow'], ['s8', 'Best Section 8 cash flow'], ['off', 'Smallest discount needed'], ['price', 'Lowest price'], ['rent', 'Highest rent'], ['recent', 'Newest added']].map(([k, t]) => `<option value="${k}"${ui.sort === k ? ' selected' : ''}>${t}</option>`).join('')}</select></label></div>`;
  }

  function listRows() {
    const rows = filtered(scored()), a = assumptions();
    if (!rows.length) return '<p style="margin-top:20px">No homes match. Clear the search or pick another stage.</p>';
    return `<table id="homes-table"><thead><tr><th>Home</th><th class="n">Asking</th><th class="n">Rent</th><th class="n">Cash flow</th><th class="n">Most you can pay for ${signed(a.target)}</th><th>Result at asking</th><th>Section 8 at asking</th><th>Stage</th></tr></thead><tbody>
      ${rows.slice(0, ui.shown).map(({ h, r, result, off, v }) => `<tr data-id="${esc(h.id)}">
        <td class="full"><div style="display:flex;gap:4px"><button class="star" data-act="star" aria-pressed="${!!h.star}" aria-label="Shortlist ${esc(h.address)}">${h.star ? '★' : '☆'}</button><div style="padding-top:8px"><button class="name" data-act="open">${esc(h.address)}</button> ${h.isNew ? `<span class="tag">${h.priceWas > h.price ? 'Price cut' : 'New'}</span>` : ''}<br><small>${esc(where(h))} · ${esc(facts(h))}<br>${esc(h.status || '')}</small> ${listing(h)}</div></div></td>
        <td class="n" data-l="Asking">${h.price ? money(h.price) : '–'}${h.priceWas > h.price ? `<br><small>was ${money(h.priceWas)}</small>` : ''}</td><td class="n" data-l="Rent">${h.rent ? money(h.rent) : '–'}${h.zillow?.rent ? `<br><small>Zillow ${zillowRent(h)}</small>` : ''}</td>
        <td class="n" data-l="Cash flow"><b>${r ? cash(r.cashFlow) : '–'}</b></td>
        <td class="n" data-l="Most to pay">${r ? `${money(r.walkAway)}<br><small>${off > 0 ? pct(off, 0) + ' off' : 'at or above asking'}</small>` : '–'}</td>
        <td data-l="Result">${chip(result)}</td>
        <td data-l="Section 8">${toLive(h) ? '–' : s8chip(v.result)}${v.r ? `<br><small>${s8cash(v)} /mo</small>` : ''}</td>
        <td class="stage" data-l="Stage"><select aria-label="Stage for ${esc(h.address)}" data-act="stage">${options(STAGES, stageOf(h))}</select></td></tr>`).join('')}</tbody></table>
      <div class="row more"><span class="small">Showing ${Math.min(ui.shown, rows.length)} of ${rows.length}</span>${rows.length > ui.shown ? '<button data-act="more">Show 25 more</button>' : ''}</div>`;
  }

  // Each dot is a home: cash flow at asking across, asking price up.
  function plot() {
    const el = $('#plot'); if (!el) return;
    const FLOOR = -700, target = assumptions().target;
    const all = scored().filter(x => x.r && stageOf(x.h) !== 'Passed'), pts = all.filter(x => x.r.cashFlow >= FLOOR);
    if (!pts.length) { el.innerHTML = ''; return; }
    const W = el.clientWidth, H = W < 600 ? 280 : 340, L = 46, R = 14, T = 30, B = 42;
    const xmax = Math.max(target + 100, ...pts.map(p => p.r.cashFlow + 60)), xmin = Math.min(-100, ...pts.map(p => p.r.cashFlow - 30));
    const ymax = Math.ceil(Math.max(...pts.map(p => p.h.price)) / 100000) * 100000;
    const x = v => L + (v - xmin) / (xmax - xmin) * (W - L - R), y = v => T + (1 - v / ymax) * (H - T - B);
    const step = W < 600 ? 300 : 200, xt = [], yt = [];
    for (let v = Math.ceil(xmin / step) * step; x(v) <= W - R - 16; v += step) xt.push(v);
    for (let v = 0; v <= ymax; v += ymax > 400000 ? 200000 : 100000) yt.push(v);
    const colour = { pass: 'pass', near: 'near' }, order = { pass: 2, near: 1 };
    pts.sort((a, b) => (order[a.result] || 0) - (order[b.result] || 0));
    const mark = p => { const X = x(p.r.cashFlow), Y = y(p.h.price); return `<circle data-id="${esc(p.h.id)}" cx="${X}" cy="${Y}" r="${p.result === 'pass' || p.result === 'near' ? 7 : 5}" fill="var(--${colour[p.result] || 'rest'})"/>`; };
    const hidden = all.length - pts.length;
    el.innerHTML = `<svg height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Homes by monthly cash flow at asking price and by asking price. The table below lists the same homes.">
      ${yt.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v ? `$${v / 1000}K` : '$0'}</text>`).join('')}
      ${xt.map(v => `<text x="${x(v)}" y="${H - B + 19}" text-anchor="middle">${v === 0 ? '$0' : signed(v)}</text>`).join('')}
      <rect x="${x(target)}" y="${T}" width="${W - R - x(target)}" height="${H - T - B}" fill="var(--slab)" opacity=".28"/>
      <line x1="${x(target)}" x2="${x(target)}" y1="${T}" y2="${H - B}" stroke="var(--ink)" stroke-width="2"/>
      <text class="strong" x="${W - R}" y="${T - 10}" text-anchor="end">Your ${signed(target)} target</text>
      <text x="${L}" y="${T - 10}">Asking price</text><text x="${W - R}" y="${H - 4}" text-anchor="end">Monthly cash flow at asking</text>
      ${pts.map(mark).join('')}</svg>
      <div class="legend"><span><i class="dot" style="background:var(--pass)"></i>Clears target</span><span><i class="dot" style="background:var(--near)"></i>Works within 20% off</span><span><i class="dot" style="background:var(--rest)"></i>Everything else</span>${hidden ? `<span>${hidden} losing more than $700 a month ${hidden === 1 ? 'is' : 'are'} not drawn</span>` : ''}</div>`;
  }

  // ---- Calculator ----
  const F = (key, label, opts = {}) => {
    const def = opts.def, v = ui.draft[key];
    return `<label${opts.wide ? ' class="wide"' : ''}>${label}<input class="fill" id="d-${key}" data-field="${key}" ${opts.text ? `type="${opts.text}"` : 'type="number" inputmode="decimal" min="0" step="any"'} value="${esc(v ?? '')}"${def !== undefined ? ` placeholder="${esc(def)}"` : ''}>${opts.hint ? `<small>${opts.hint}</small>` : ''}</label>`;
  };

  // ---- Address lookup ----
  const service = () => (S.mode === 'account' && Lookup.serviceUrl(S.meta.lookup?.url || '')) || '';
  let looking = false, askText = '', usage = null;
  const usageLine = () => usage ? `${usage.used} of ${usage.cap} free requests used in the last 31 days. A new address uses 2.` : 'A new address uses 2 of your 50 free monthly requests. Repeats within 30 days are free.';
  function lookupPanel() {
    if (S.mode !== 'account') return '';
    if (!service()) return '<p class="small">Want these filled in from an address? <a href="#assumptions">Set up address lookup</a></p>';
    const h = ui.draft, label = looking ? 'Looking up…' : ui.draftId ? 'Look up this address' : 'Look up';
    return `<form id="lookup-form" class="lookup">${ui.draftId ? '' : `<label for="lookup-address">Look up an address</label>`}<div class="row">${ui.draftId ? '' : `<input class="fill" id="lookup-address" autocomplete="off" placeholder="Street, city, ZIP" value="${esc(askText)}">`}<button class="${ui.draftId ? '' : 'primary'}"${looking ? ' disabled' : ''}>${label}</button></div>
      <p class="small" id="lookup-usage">${usageLine()}</p></form>${h.lookup ? found(h.lookup) : ''}`;
  }
  function found(l) {
    const p = l.property || {}, range = e => e.low && e.high ? `<small>${money(e.low)} to ${money(e.high)}</small>` : '';
    const comps = (e, title, unit) => e?.comps?.length ? `<h3>${title}</h3><ul class="comps">${e.comps.map(c => `<li><div>${zillow(c.address || '', c.address || 'Address not given')}<small>${esc([c.beds !== undefined && `${c.beds} bed`, c.baths !== undefined && `${c.baths} bath`, c.sqft && Number(c.sqft).toLocaleString('en-US') + ' sq ft', c.miles !== undefined && Number(c.miles).toFixed(1) + ' mi', c.active ? 'listed now' : c.seen && 'last listed ' + c.seen].filter(Boolean).join(' · '))}</small></div><b>${c.price ? money(c.price) + unit : '–'}</b></li>`).join('')}</ul>` : '';
    return `<section class="found" aria-label="Lookup result"><b>${esc(p.address || 'Address matched')}</b><p class="small">RentCast, ${esc(l.date)}${p.soldOn ? ` · last sold ${esc(p.soldOn)}${p.soldFor ? ` for ${money(p.soldFor)}` : ''}` : ''}</p>
      <div class="row pair"><div><span class="small">Estimated value</span><div class="big">${l.value?.amount ? money(l.value.amount) : '–'}</div>${l.value ? range(l.value) : ''}</div><div><span class="small">Estimated rent${Lookup.perUnit(l) ? ' for one unit' : ''}</span><div class="big">${l.rent?.amount ? money(l.rent.amount) : '–'}</div>${l.rent ? range(l.rent) : ''}</div></div>
      ${l.problem ? `<p class="small">Part of the lookup failed. ${esc(l.problem)}</p>` : ''}
      ${Lookup.perUnit(l) ? '<p><b>Enter the rent for all units together.</b> This estimate covers one unit.</p>' : ''}
      ${p.county && !/^brazos/i.test(p.county) ? `<p><b>${esc(p.county)} County is outside Brazos.</b> The tax rate here won't be right.</p>` : ''}
      <p class="small">Asking price and HOA aren't included. Check them on the listing.</p>
      <div class="row">${ui.draft.link || !p.address ? listing(ui.draft) : zillow(p.address, 'Check it on Zillow')}${l.value?.amount ? '<button type="button" data-act="use-value">Use value as asking price</button>' : ''}${l.rent?.amount && !Lookup.perUnit(l) && Number(ui.draft.rent) !== l.rent.amount ? '<button type="button" data-act="use-rent">Use this rent</button>' : ''}</div>
      ${l.rent?.comps?.length || l.value?.comps?.length ? `<details><summary>Comparable homes</summary>${comps(l.rent, 'Rentals nearby', ' /mo')}${comps(l.value, 'Homes for sale nearby', '')}<p class="small">Prices are what was listed, not what was paid.</p></details>` : ''}</section>`;
  }
  async function runLookup() {
    if (looking) return;
    const draft = ui.draft, isSaved = !!ui.draftId, ask = Lookup.toAsk(isSaved ? Lookup.describe(draft) : askText);
    if (ask.error) { toast(ask.error); $('#lookup-address')?.focus(); return; }
    looking = true; draw();
    try {
      const got = await Lookup.call(service(), await Store.token(), ask.address);
      usage = got.usage;
      const { at, usage: _, ...rest } = got, l = { ...rest, date: new Date(at).toLocaleDateString('en-CA') };
      if (ui.draft !== draft) toast('Lookup finished. Look up that address again to see it, at no cost.');
      else if (!Lookup.sameHouse(ask.address, l)) toast(`RentCast matched ${l.property.address} instead, so nothing was filled in.`);
      else {
        // A second address in the same unsaved calculation is a new home, so the first one's price and notes don't carry over.
        const was = { ...ui, draft: { ...draft }, touched: { ...ui.touched } }, another = !isSaved && draft.lookup && draft.lookup.property?.address !== l.property?.address;
        if (another) { ui.draft = blank(); ui.touched = {}; }
        setFields(Lookup.fill(ui.draft, l, isSaved));
        if (another) toast('Started a new home.', () => { Object.assign(ui, { draft: was.draft, draftId: null, touched: was.touched, dirty: true }); go('calculator'); });
      }
    } catch (e) { if (e.usage) usage = e.usage; toast(e.message, null, 9000); }
    looking = false;
    if (ui.view === 'calculator') draw();
  }
  function setFields(values) {
    Object.assign(ui.draft, values); ui.dirty = true;
    for (const k in values) ui.touched[k] = true;
  }
  function lookupSetup() {
    if (S.mode !== 'account') return '';
    const on = service(), form = `<form id="service-form" class="row"><label>Service link<input class="fill" id="service-url" inputmode="url" autocapitalize="off" autocomplete="off" required placeholder="rental-address-lookup.yourname.workers.dev" value="${esc(on)}"></label><button class="primary" style="align-self:flex-end">${on ? 'Check link' : 'Connect'}</button></form>`;
    return `<h2>Address lookup</h2>${on ? `<p>Connected. Type an address on the <a href="#calculator">Calculator</a> page to fill in the details, value and rent.</p><p class="small">${usageLine()}</p>${form}`
      : `<ol class="setup"><li>In the <a href="https://app.rentcast.io/app/api" target="_blank" rel="noopener noreferrer">RentCast API dashboard</a>, pick the free Developer plan and create an API key.</li>
      <li><a href="https://deploy.workers.cloudflare.com/?url=https://github.com/uhkhakis/real-estate/tree/main/lookup-service" target="_blank" rel="noopener noreferrer">Set up the lookup service on Cloudflare</a>. It's free. Paste the key there, and enter ${esc(S.user)} as the owner email.</li>
      <li>Copy the link Cloudflare gives you, ending in workers.dev, and paste it here.</li></ol>${form}`}`;
  }

  function calculatorView() {
    const h = ui.draft, a = assumptions();
    return `<h1>${ui.draftId ? esc(h.address || 'Saved home') : 'What can you pay?'}</h1>
      <p class="sub">Yellow fields are yours to fill in. Results update as you type.</p>
      <div class="calc"><div><div id="lookup" data-for="${esc(S.mode + service())}">${lookupPanel()}</div>
        <div class="fields">${F('address', 'Address', { text: 'text', wide: true })}
          <div class="wide row linked">${F('link', 'Zillow or listing link', { text: 'url' })}${openListing(h.link)}<small>Paste the page address. It must start with https://</small></div>
          <label>Location<select class="fill" id="d-city" data-field="city">${options(CITIES, h.city)}</select><small>Sets the property tax rate</small></label>${F('zip', 'ZIP', { text: 'text' })}
          ${F('price', 'Asking price ($)')}${F('offer', 'Your offer ($)', { hint: 'Blank uses the asking price' })}${F('rent', 'Total rent per month ($)', { hint: 'All units together' })}
          ${F('sqft', 'Square feet', { hint: 'Sets the insurance estimate' })}${F('hoa', 'HOA per month ($)', { def: 0 })}${F('makeReady', 'Repairs before renting ($)', { def: a.makeReady })}</div>
        <details${M.OVERRIDES.some(k => k !== 'makeReady' && k !== 'repairsPct' && M.has(h[k])) ? ' open' : ''}><summary>Loan and cost settings for this home</summary><p class="small">Blank fields use your Assumptions page, shown in grey.</p>
          <div class="fields">${F('downPct', 'Down payment (%)', { def: a.downPct })}${F('rate', 'Interest rate (%)', { def: a.rate })}${F('pointsPct', 'Loan points (%)', { def: a.pointsPct })}${F('closingPct', 'Closing costs (%)', { def: a.closingPct })}
          ${F('vacancyPct', 'Vacancy (% of rent)', { def: a.vacancyPct })}${F('repairsPct', 'Repairs (% of rent)', { def: a.repairsPct, hint: 'Older homes: 8-10' })}${F('capexPct', 'Big-item reserve (% of rent)', { def: a.capexPct, hint: 'Roof, HVAC, water heater' })}${F('mgmtPct', 'Property manager (%)', { def: a.mgmtPct, hint: 'Try 10 to see if you could hire out' })}
          ${F('insurance', 'Insurance per year ($)', { def: 'Estimated' })}${F('utilities', 'Utilities you pay per month ($)', { def: 0 })}${F('otherIncome', 'Other income per month ($)', { def: 0 })}</div></details>
        <details${M.has(h.s8Rent) || M.has(h.s8Utilities) || h.upkeep ? ' open' : ''}><summary>Section 8 settings for this home</summary><div class="fields">${F('s8Rent', 'Section 8 rent, all units ($)', { def: 'Estimated', hint: 'Use the rent BVCOG approves, once you have it' })}${F('s8Utilities', 'Utilities the tenant pays, all units ($)', { def: 'From BVCOG', hint: 'If you pay some, lower this and add your cost under Utilities you pay' })}<label>Upkeep<select class="fill" id="d-upkeep" data-field="upkeep">${[['', 'Judge by age and notes'], ['low', 'Low, checked it myself'], ['medium', 'Medium'], ['high', 'High']].map(([k, t]) => `<option value="${k}"${(h.upkeep || '') === k ? ' selected' : ''}>${t}</option>`).join('')}</select></label></div></details>
        <details${ui.draftId ? ' open' : ''}><summary>Tracking</summary><div class="fields"><label>Stage<select class="fill" id="d-stage" data-field="stage">${options(STAGES, stageOf(h))}</select></label><label>Plan<select class="fill" id="d-use" data-field="use"><option value="rent">Rent it out</option><option value="live"${toLive(h) ? ' selected' : ''}>Maybe live in it</option></select></label>${F('type', 'Type', { text: 'text' })}${F('beds', 'Beds / baths', { text: 'text', hint: 'Several units: 2 x 3/2' })}${F('year', 'Year built')}${F('status', 'Listing status', { text: 'text' })}${F('rentBasis', 'Where the rent number came from', { text: 'text' })}
          <label class="wide">Notes<textarea class="fill" id="d-notes" data-field="notes">${esc(h.notes || '')}</textarea></label></div></details>
        <div class="row"><button class="primary" data-act="save">${ui.draftId ? 'Save changes' : 'Save home'}</button><button data-act="new">New calculation</button>${ui.draftId ? '<button data-act="delete">Delete home</button>' : ''}${ui.draftId ? listing(h) : ''}</div>${ui.draftId ? zillowPanel(S.homes[ui.draftId] || h) : ''}
      </div><section class="out" id="out" aria-label="Results" aria-live="polite"></section></div>
      <button id="peek" data-act="results" hidden></button>
      <div id="below"></div>`;
  }

  function section8Panel(v, h, price) {
    const line = (t, x) => `<dt>${t}</dt><dd>${x}</dd>`, list = v.missing.length ? v.missing : v.checks;
    const why = { fit: 'It clears your target and should need little upkeep.', check: 'The money works, but confirm the points below first.', near: `It clears your target at ${v.r ? money(v.r.walkAway) : ''} or less.`, upkeep: 'The money could work, but the house may need more upkeep than you want.', no: 'It would need more than 20% off to clear your target.', unscored: 'Fill in what\'s missing to check this home.' }[v.result];
    return `<h2>As a Section 8 rental</h2><p>${s8chip(v.result)}. ${why}</p>
      ${v.r ? `<div class="cards"><div class="card"><h3>Monthly cash flow at ${money(price)}</h3><div class="big">${s8cash(v)}</div><dl>${line('Rent to you', money(v.rent))}${h.rent ? line('Rent in the regular model', money(h.rent)) : ''}${line('Most you can pay for ' + signed(v.r.target), money(v.r.walkAway))}${line('Bad year', cash(v.r.badYear))}${line('Cash needed, with the wait for the first payment', money(v.cashNeeded))}</dl></div>
      <div class="card"><h3>${v.set ? 'Rent you entered' : 'How the rent is worked out'}</h3>${v.set ? `<p>${money(v.set)} a month for the whole property.</p>` : `<dl>${line('Section 8 limit', money(v.standard))}${line('Utilities the tenant pays', money(-v.utilities))}${line('Market rent', v.market === null ? 'Not known' : money(v.market))}</dl><small>${v.capped ? 'Held to the market rent, which is lower than the limit.' : 'The limit less utilities.'} Change the limits on the <a href="#assumptions">Assumptions</a> page.</small>`}</div>
      <div class="card"><h3>Upkeep: ${UPKEEP[v.upkeep.level]}</h3><small>${esc(v.upkeep.why)}.</small></div></div>` : ''}
      ${list.length ? `<ul class="checks">${list.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}`;
  }

  // On a phone the results sit below the form, so the key number stays in view until you reach them.
  let peekWatch;
  function watchResults() {
    peekWatch?.disconnect();
    const out = $('#out'), peek = $('#peek');
    peekWatch = new IntersectionObserver(([e]) => peek.classList.toggle('away', e.isIntersecting || e.boundingClientRect.top < 0), { rootMargin: '0px 0px -120px' });
    peekWatch.observe(out);
  }

  function results() {
    const out = $('#out'), peek = $('#peek'); if (!out) return;
    peek.hidden = true;
    const h = ui.draft, a = assumptions();
    const price = M.num(h.offer) > 0 ? Number(h.offer) : M.num(h.price);
    if (toLive(h)) { out.innerHTML = `<span class="tag">Potential primary residence</span><p style="margin:12px 0 0">This home isn't scored as a rental. The loan rates and taxes here are for investors, so ask a lender for owner-occupant numbers. To score it as a rental, change Plan under Tracking.</p>`; $('#below').innerHTML = ''; return; }
    if (!M.canScore(h)) { out.innerHTML = '<p style="margin:0">Enter an asking price and a rent to see the numbers.</p>'; $('#below').innerHTML = price > 0 ? section8Panel(S8.evaluate(h, a, price), h, price) : ''; return; }
    const r = M.analyze(h, a, price), ask = M.analyze(h, a, h.price);
    const [k, text] = M.verdict(r), line = (t, v, c = '') => `<dt class="${c}">${t}</dt><dd class="${c}">${v}</dd>`;
    out.innerHTML = `<div class="small">Monthly cash flow at ${money(price)}</div><div class="big" style="font-size:44px">${cash(r.cashFlow)}</div>
      <p class="verdict"><span aria-hidden="true" style="color:var(--${RESULTS[k][2]})">${RESULTS[k][0]}</span> ${text}</p>
      <dl>${line('Most you can pay for ' + signed(r.target), money(r.walkAway), 'total')}${line('Rent needed for ' + signed(r.target), money(r.targetRent))}${price !== Number(h.price) ? line('Cash flow at full asking', cash(ask.cashFlow)) : ''}${line('Bad year: rent -10%, double vacancy', cash(r.badYear))}${line('Cash to close', money(r.cashToClose))}
      ${line('Rent and other income', money(r.rent + r.other), 'total')}${line('Mortgage', money(-r.mortgage))}${line('Property tax', money(-r.tax))}${line('Insurance', money(-r.insurance))}${line('Vacancy', money(-r.vacancy))}${line('Repairs and reserve', money(-r.repairs - r.capex))}${r.mgmt ? line('Property manager', money(-r.mgmt)) : ''}${r.fixed ? line('HOA and utilities', money(-r.fixed)) : ''}
      ${line('Cash-on-cash return', pct(r.cashOnCash), 'total')}${line('Cap rate', pct(r.capRate))}${line('Debt coverage (DSCR)', r.dscr.toFixed(2))}${line('Rent-to-price (1% rule)', pct(r.rentToPrice, 2))}${line('Break-even rent', money(r.breakEvenRent))}</dl>`;

    peek.hidden = false; peek.innerHTML = `<b>${cash(r.cashFlow)} /mo</b><span>at ${money(price)}</span><span class="go">See results</span>`;

    const v = S8.evaluate(h, a, price), loans = M.LOANS.map(l => ({ l, r: M.analyze({ ...h, downPct: l.downPct, rate: l.rate, pointsPct: l.pointsPct }, a, price) }));
    const near = (v, s) => Math.max(s, Math.round(v / s) * s);
    const ps = [.7, .8, .9, 1, 1.1].map(f => near(price * f, 1000)), rs = [.8, .9, 1, 1.1, 1.2].map(f => near(r.rent * f, 25));
    $('#below').innerHTML = `${section8Panel(v, h, price)}<h2>Ways to finance it</h2><p class="sub">Estimated December 2026 investor rates. Replace them with real quotes.</p>
      <div class="cards">${loans.map(({ l, r: x }) => `<div class="card"><h3>${l.name}</h3><div class="big">${cash(x.cashFlow)}<span class="small"> /mo</span></div><dl><dt>Rate</dt><dd>${l.rate}%${l.pointsPct ? ` + ${l.pointsPct} pts` : ''}</dd><dt>Cash to close</dt><dd>${money(x.cashToClose)}</dd></dl><small>${l.note}</small></div>`).join('')}</div>
      <h2>If price or rent moves</h2><p class="sub">Monthly cash flow. Darker blue clears your target, light blue is positive, grey loses money.</p>
      <div class="scroll"><table class="grid"><tr><th>Price / rent</th>${rs.map(v => `<th>${money(v)}</th>`).join('')}</tr>${ps.map(p => `<tr><th>${money(p)}</th>${rs.map(v => { const c = M.analyze({ ...h, rent: v }, a, p).cashFlow; return `<td class="${c >= a.target ? 'p' : c >= 0 ? 't' : 'l'}">${signed(c)}</td>`; }).join('')}</tr>`).join('')}</table></div>`;
  }

  // ---- Steps ----
  function stepsView() {
    const once = S.meta.checklist || {}, active = homes().filter(h => h.star || ['Watching', 'Toured', 'Offered', 'Under contract', 'Owned'].includes(stageOf(h)));
    if (!active.some(h => h.id === ui.stepHome)) ui.stepHome = active[0]?.id || '';
    const done = S.homes[ui.stepHome]?.steps || {};
    const group = g => { const d = g.once ? once : done; return `<h2>${g.group} <small>${g.items.filter(i => d[i[0]]).length} of ${g.items.length} done</small></h2><ul class="steps">${g.items.map(([id, t, who, cost, why]) => `<li><label><input type="checkbox" data-act="${g.once ? 'once' : 'step'}" data-key="${id}"${d[id] ? ' checked' : ''}><div><b>${t}</b><span>${who} · ${cost}</span><span>${why}</span></div></label></li>`).join('')}</ul>`; };
    return `<h1>Steps to close</h1><p class="sub">Do the first group once. The rest repeats for each home you go after.</p>
      ${group(STEPS[0])}<h2>For one home</h2>${active.length ? `<label style="max-width:420px">Home<select id="step-home">${active.map(h => `<option value="${esc(h.id)}"${h.id === ui.stepHome ? ' selected' : ''}>${esc(h.address)} (${stageOf(h)})</option>`).join('')}</select></label>${STEPS.slice(1).map(group).join('')}` : '<p>Star a home or move it to Watching to track its steps here.</p>'}`;
  }

  // ---- Scan ----
  const scan = () => ({ areas: [], maxPrice: '', minBeds: '', types: [], section8: true, ...S.meta.scan });
  let shownKey = '';
  // The scan runs in Claude, which a web page can't start on its own. The button opens Claude with the request copied.
  const SCAN_REQUEST = 'Run the "Weekly rental deal scan" scheduled task now.';
  const scanLink = text => { let u; try { u = new URL(String(text || '').trim()); } catch (e) { return ''; } return u.protocol === 'https:' && u.hostname === 'claude.ai' && !u.username && !u.port ? u.href : ''; };
  const clock = at => new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  function scanNowPanel(s) {
    if (S.mode === 'local') return '';
    const link = scanLink(S.meta.scanNow?.link), asked = S.meta.scanNow?.askedAt, waiting = asked && !(Date.parse(S.scans.latest?.ranAt) > asked) && Date.now() - asked < 864e5;
    return `<section class="found" style="margin-top:20px"><h2 style="margin-top:0">Scan now</h2><p>Uses the settings below. This opens Claude with the request already copied. Paste it, send it, and the results show up here when the scan finishes.</p>
      <div class="row"><a class="btn primary" id="scan-now" href="${esc(link || 'https://claude.ai/code')}" target="_blank" rel="noopener noreferrer">Open Claude to scan</a></div>
      <p class="small" style="margin-top:10px">${waiting ? `You opened a scan request ${esc(clock(asked))}. No results have come back since. ` : ''}Request that gets copied: ${esc(SCAN_REQUEST)}</p>
      ${s.areas.some(a => a.on) ? '' : '<p class="small"><b>No areas are turned on below.</b> The scan will use its six starting ZIPs in Bryan and College Station.</p>'}
      <details${link ? '' : ' open'}><summary>Your Claude project link</summary><label>Open your project in Claude and copy the page address<input class="fill" id="scan-link" type="url" data-act="scan-link" value="${esc(link)}" placeholder="https://claude.ai/code/project/..."></label></details></section>`;
  }
  // Homes you asked Claude to save. Each request is applied once, so removing the home or its star later sticks.
  const applied = new Set();
  function addRequested() {
    let asked; try { asked = JSON.parse(S.scans.latest?.requests || '[]'); } catch (e) { return; }
    const done = S.meta.requests?.done || [], fresh = asked.filter(r => r?.id && !done.includes(r.id) && !applied.has(r.id));
    if (!fresh.length) return;
    fresh.forEach(r => applied.add(r.id));
    const changes = ScanMerge.saveRequested(S.homes, fresh), names = Object.values(changes).map(h => h.address);
    attempt(Promise.all(Object.entries(changes).map(([id, h]) => Store.saveHome(id, h)))
      .then(() => Store.saveMeta('requests', { done: asked.map(r => r.id) })), names.length ? `Added to your shortlist: ${names.join('; ')}` : '');
  }
  function mergeLatest() {
    const latest = S.scans.latest;
    if (Store.ready() && S.mode !== 'local' && latest && (!latest.ranAt || latest.ranAt === S.meta.scanState?.ranAt)) return addRequested();
    if (!Store.ready() || S.mode === 'local' || !latest?.ranAt || latest.ranAt === S.meta.scanState?.ranAt || latest.ranAt === merging) return;
    merging = latest.ranAt;
    let data; try { data = JSON.parse(latest.json); } catch (e) { return; }
    const m = ScanMerge.mergeScan(S.homes, data, assumptions(), { section8: scan().section8 });
    attempt(Promise.all(Object.entries(m.changes).map(([id, h]) => Store.saveHome(id, h)))
      .then(() => Store.saveMeta('scanState', { ranAt: latest.ranAt, date: data.date, checked: m.checked, added: m.added, cuts: m.cuts, missing: m.missing, vouchers: m.vouchers })),
    m.added || m.cuts || m.missing ? `Scan: ${m.added} new, ${m.cuts} price ${m.cuts === 1 ? 'cut' : 'cuts'}, ${m.missing} no longer active.${m.vouchers ? ` ${m.vouchers} of the new ones could rent through Section 8.` : ''}` : '');
  }
  function scanKeyPanel() {
    if (S.mode !== 'account') return '';
    if (shownKey) return `<h2>Your scan key</h2><p>Copy this now. It won't be shown again. Save it as an environment variable named <b>RENTAL_SCAN_KEY</b> in your Claude project's environment settings.</p><div class="row"><input id="scan-key" readonly value="${esc(shownKey)}" aria-label="Scan key" style="flex:1 1 260px;width:auto"><button class="primary" data-act="copy-key">Copy key</button></div>`;
    const k = S.meta.scanKey;
    return `<h2>Scan key</h2><p>${k ? `Created ${esc(k.created)}. A new key replaces it.` : 'The scan needs a key to read these areas and send back listings. The key can\'t open your homes or offers.'}</p><button data-act="make-key"${k ? '' : ' class="primary"'}>${k ? 'Replace key' : 'Create scan key'}</button>`;
  }
  function scanView() {
    const s = scan(), fresh = homes().filter(h => h.isNew).length, last = S.meta.scanState, when = last?.ranAt ? clock(last.ranAt) : last?.date;
    return `<h1>Scan</h1><p>Claude checks new listings in these areas, runs each one through your model, and adds the ones that clear your target or would with 20% or less off. It also checks the homes you've saved against Zillow: price, whether they're still for sale, and rent and value estimates for the ones close to your target.</p>
      ${S.mode === 'local' ? '<p class="empty">These areas are saved only in this browser, so the scan can\'t read them.</p>' : ''}
      <p class="small">${last ? `Last scan ${esc(when)}: ${last.checked} listings checked, ${last.added} added${last.vouchers ? ` (${last.vouchers} could rent through Section 8)` : ''}, ${last.cuts} price ${last.cuts === 1 ? 'cut' : 'cuts'}${last.missing ? `, ${last.missing} no longer active` : ''}.` : 'No scan has run yet.'}${fresh ? ` <a href="#homes">${fresh} new to review</a>` : ''}</p>
      ${scanNowPanel(s)}
      <h2>Weekly scan</h2><p>Runs by itself every Monday morning with these same settings.</p>
      <h2>Areas to scan</h2><div class="areas">${s.areas.map(a => `<div class="area" data-area="${esc(a.id)}"><input type="checkbox" data-act="area-on"${a.on ? ' checked' : ''} aria-label="Scan ${esc(a.name)}"><input class="fill" data-act="area-name" value="${esc(a.name)}" aria-label="City or neighborhood"><input class="fill z" data-act="area-zip" value="${esc(a.zip || '')}" placeholder="ZIP" inputmode="numeric" aria-label="ZIP for ${esc(a.name)}"><button data-act="area-del" aria-label="Remove ${esc(a.name)}"><span class="long">Remove</span><span class="short" aria-hidden="true">✕</span></button></div>`).join('') || '<p>No areas yet. Add a city, ZIP or neighborhood.</p>'}</div>
      <form id="area-form" class="row"><label>City or neighborhood<input class="fill" id="area-name" required placeholder="Navasota"></label><label>ZIP (optional)<input class="fill" id="area-zip" inputmode="numeric" placeholder="77868"></label><button class="primary" style="align-self:flex-end">Add area</button></form>
      <h2>What to look for</h2><div class="fields"><label>Highest asking price ($)<input class="fill" id="scan-max" type="number" min="0" step="5000" data-act="scan-set" data-key="maxPrice" value="${esc(s.maxPrice)}" placeholder="No limit"></label><label>Fewest bedrooms<input class="fill" id="scan-beds" type="number" min="0" data-act="scan-set" data-key="minBeds" value="${esc(s.minBeds)}" placeholder="Any"></label></div>
      <div class="row">${SCAN_TYPES.map(t => `<label class="row" style="flex:none;min-height:44px;gap:8px"><input type="checkbox" style="margin:0" data-act="scan-type" value="${t}"${s.types.includes(t) ? ' checked' : ''}>${t}</label>`).join('')}</div>
      <h2>Section 8</h2><label class="row" style="min-height:44px;gap:10px;flex-wrap:nowrap"><input type="checkbox" data-act="scan-s8"${s.section8 ? ' checked' : ''}>Also add homes that work as Section 8 rentals</label><p class="small">Same target, loan and costs as your regular model, using the rent a voucher would pay. Homes that need a lot of upkeep are left out.</p>${scanKeyPanel()}`;
  }

  // ---- Portfolio ----
  function balanceNow(h) {
    if (M.has(h.loanBalance)) return Number(h.loanBalance);
    const s = M.settingsFor(h, assumptions()), paid = M.num(h.boughtPrice, M.num(h.offer, M.num(h.price))), loan = paid * (1 - s.downPct / 100);
    const start = h.boughtOn ? new Date(h.boughtOn + 'T12:00') : new Date(), now = new Date();
    const n = Math.max(0, Math.min(s.termYears * 12, (now.getFullYear() - start.getFullYear()) * 12 + now.getMonth() - start.getMonth()));
    const i = s.rate / 1200, p = M.payment(s.rate, s.termYears, loan);
    return Math.max(0, i ? loan * Math.pow(1 + i, n) - p * (Math.pow(1 + i, n) - 1) / i : loan - p * n);
  }
  function portfolioView() {
    const own = homes().filter(h => stageOf(h) === 'Owned'), goal = S.meta.goal || {};
    const rows = own.map(h => {
      const paid = M.num(h.boughtPrice, M.num(h.offer, M.num(h.price))), m = M.canScore({ ...h, price: paid }) ? M.analyze(h, assumptions(), paid).cashFlow : 0;
      const real = M.has(h.actualRent) && M.has(h.actualCosts), value = M.num(h.value, paid), debt = balanceNow(h);
      return { h, paid, real, cf: real ? h.actualRent - h.actualCosts : m, value, debt };
    });
    const sum = k => rows.reduce((t, r) => t + r[k], 0), cf = sum('cf'), g = M.num(goal.monthly), part = g > 0 ? Math.max(0, Math.min(1, cf / g)) : 0;
    const f = (h, k, t, v, type = 'number') => `<label>${t}<input class="fill" type="${type}" data-act="own" data-key="${k}" value="${esc(h[k] ?? '')}" placeholder="${esc(v)}"></label>`;
    return `<h1>${own.length ? `<mark>${signed(cf)}</mark> a month from ${own.length} ${own.length === 1 ? 'home' : 'homes'}` : 'Your portfolio starts with one home'}</h1>
      <label style="max-width:420px;margin-top:18px">Monthly rental income you want in retirement ($)<input class="fill" id="goal" type="number" min="0" step="100" data-act="goal" value="${esc(goal.monthly ?? '')}" placeholder="Set your goal"></label>
      ${g > 0 ? `<div class="meter" role="img" aria-label="${pct(part, 0)} of goal"><div style="width:${part * 100}%"></div></div><p>${pct(part, 0)} of ${money(g)} a month. ${cf < g ? `At your ${money(assumptions().target)} minimum per home, that's ${Math.ceil((g - cf) / Math.max(1, assumptions().target))} more homes while loans are being paid. Paid-off homes earn far more each.` : 'Goal reached.'}</p>` : ''}
      ${own.length ? `<div class="totals"><div><div class="big">${money(sum('value') - sum('debt'))}</div><span class="small">Equity</span></div><div><div class="big">${money(sum('value'))}</div><span class="small">Total value</span></div><div><div class="big">${money(sum('debt'))}</div><span class="small">Left on loans</span></div></div>
      <div class="cards own">${rows.map(({ h, paid, real, cf: c, value, debt }) => `<article class="card" data-id="${esc(h.id)}"><h3><button data-act="open">${esc(h.address)}</button></h3><div class="big">${cash(c)}<span class="small"> /mo ${real ? 'actual' : 'from the model'}</span></div><span class="small">${money(value - debt)} equity</span>
        <div class="fields">${f(h, 'boughtOn', 'Bought on', '', 'date')}${f(h, 'boughtPrice', 'Paid ($)', paid)}${f(h, 'value', 'Worth today ($)', paid)}${f(h, 'loanBalance', 'Loan balance ($)', 'About ' + Math.round(debt))}${f(h, 'actualRent', 'Rent collected per month ($)', 'Fill in both')}${f(h, 'actualCosts', 'All costs per month, with mortgage ($)', 'to use actuals')}</div></article>`).join('')}</div>`
      : '<div class="empty" style="margin-top:28px"><p style="margin:0">Move a home to the Owned stage and it shows up here with its rent, costs, loan balance and equity.</p></div>'}`;
  }

  // ---- Assumptions, storage and backup ----
  function assumptionsView() {
    const a = assumptions(), f = (k, t, hint = '') => `<label>${t}<input class="fill" id="a-${k}" type="number" min="0" step="any" data-act="assume" data-key="${k}" value="${esc(a[k])}">${hint ? `<small>${hint}</small>` : ''}</label>`;
    const where = S.mode === 'shared' ? '<p>Your homes are saved privately with this page in Claude and sync across your devices.</p>'
      : S.mode === 'account' ? `<p>Signed in as <b>${esc(S.user)}</b>. Your homes sync to every device you sign in on, and only this account can read them.</p><div class="row"><button data-act="signout">Sign out</button><button data-act="reset-mine">Change password</button></div>`
      : '<p>Everything is saved in this browser only. Download a backup to keep a copy.</p>';
    return `<h1>Assumptions</h1><p class="sub">These apply to every home unless you change them on that home.</p>
      <h2>Your rule</h2><div class="fields">${f('target', 'Least monthly cash flow ($)')}</div>
      <h2>Loan</h2><div class="fields">${f('downPct', 'Down payment (%)')}${f('rate', 'Interest rate (%)', 'Estimate for investor loans, Dec 2026')}${f('termYears', 'Loan term (years)')}${f('closingPct', 'Closing costs (%)')}${f('pointsPct', 'Loan points (%)')}${f('miPct', 'Mortgage insurance (% a year)')}</div>
      <h2>Running costs</h2><div class="fields">${f('vacancyPct', 'Vacancy (% of rent)')}${f('repairsPct', 'Repairs (% of rent)')}${f('capexPct', 'Big-item reserve (% of rent)')}${f('mgmtPct', 'Property manager (%)', '0 means you manage it')}${f('insPerSqft', 'Insurance per sq ft per year ($)', 'Placeholder until you get quotes')}${f('insMin', 'Lowest insurance per year ($)')}${f('makeReady', 'Repairs before renting ($)')}</div>
      <h2>Property tax rates</h2><div class="fields">${f('taxBryan', 'Bryan (%)', 'Partly estimated. Check BCAD')}${f('taxCollegeStation', 'College Station (%)', '2026 city rates')}${f('taxOther', 'Other Brazos County (%)', 'Estimate. Check the exact parcel')}</div>
      <h2>Section 8</h2><p>The most a voucher covers each month, utilities included. These are <a href="https://www.bvcog.org/programs/housing-choice-voucher-program" target="_blank" rel="noopener noreferrer">BVCOG's 2027 payment standards</a> for Brazos County, the same in every ZIP.</p>
      <div class="fields">${f('s8Limit1', '1 bedroom ($)')}${f('s8Limit2', '2 bedrooms ($)')}${f('s8Limit3', '3 bedrooms ($)')}${f('s8Limit4', '4 or more ($)')}</div>
      <p>Utilities the tenant pays come off that limit. These are BVCOG's June 2026 allowances for an all-electric home where the tenant pays everything. If you'd pay some of them, change the amount on that home.</p>
      <div class="scroll"><table style="max-width:640px"><thead><tr><th>Per month</th>${[1, 2, 3, 4].map(n => `<th class="n">${n} bed${n === 4 ? ' or more' : ''}</th>`).join('')}</tr></thead><tbody>${Object.entries({ house: 'House', duplex: 'Duplex to fourplex', townhome: 'Townhome', apartment: 'Condo', manufactured: 'Manufactured' }).map(([k, t]) => `<tr><td>${t}</td>${[1, 2, 3, 4].map(n => `<td class="n">${money(S8.allowance(k, n))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <div class="fields">${f('s8WaitWeeks', 'Weeks before the first payment', 'Inspection and paperwork. Adds to the cash you need')}${f('s8LowYear', 'Low upkeep means built in or after')}</div>
      <button data-act="reset">Reset to starting values</button>
      ${lookupSetup()}
      <h2>Where your data lives</h2>${where}
      <h2>Backup</h2><div class="row"><button data-act="backup">Download backup</button><button data-act="csv">Download homes as CSV</button><label class="btn" for="restore" tabindex="0">Restore a backup</label><input id="restore" type="file" accept=".json,application/json" style="position:absolute;opacity:0;width:1px;height:1px;min-height:0;padding:0" tabindex="-1"></div>`;
  }

  async function saveFile(name, text) {
    if (window.claude?.use) {
      const d = await window.claude.use('downloads');
      if (!d) return toast("Downloads aren't available in this view.");
      try { await d.save({ filename: name, data: text }); } catch (e) { toast('Download cancelled.'); }
      return;
    }
    const url = URL.createObjectURL(new Blob([text])), a = document.createElement('a');
    a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function csv() {
    const cell = v => { let s = String(v ?? ''); if (/^[=+@\t\r]|^-(?![\d.]+$)/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const head = ['Address', 'City', 'ZIP', 'Type', 'Beds/units', 'Sq ft', 'Year', 'Asking', 'Offer', 'Rent', 'HOA', 'Cash flow at asking', 'Most you can pay', 'Result', 'Section 8', 'Section 8 cash flow', 'Section 8 upkeep', 'Stage', 'Status', 'Notes', 'Link'];
    return [head, ...filteredAll().map(({ h, r, result, v }) => [h.address, h.city, h.zip, h.type, h.beds, h.sqft, h.year, h.price, h.offer, h.rent, h.hoa, r && Math.round(r.cashFlow), r && Math.round(r.walkAway), RESULTS[result][1], S8_RESULTS[v.result]?.[1], v.r && Math.round(v.r.cashFlow), UPKEEP[v.upkeep?.level], stageOf(h), h.status, h.notes, h.link])].map(r => r.map(cell).join(',')).join('\r\n');
  }
  const filteredAll = () => scored().sort((a, b) => (b.r?.cashFlow ?? -1e9) - (a.r?.cashFlow ?? -1e9));

  async function restore(file) {
    let d;
    try { d = JSON.parse(await file.text()); } catch (e) { return toast("That file isn't a backup from this app."); }
    const obj = v => v && typeof v === 'object' && !Array.isArray(v);
    if (!obj(d?.homes) || !Object.values(d.homes).every(obj)) return toast("That file isn't a backup from this app.");
    const ok = id => /^[\w-]{1,100}$/.test(id), jobs = [];
    for (const [id, h] of Object.entries(d.homes)) if (ok(id)) jobs.push(Store.saveHome(id, h));
    for (const [id, m] of Object.entries(obj(d.meta) ? d.meta : {})) if (ok(id) && obj(m)) jobs.push(Store.saveMeta(id, m));
    attempt(Promise.all(jobs), `Restored ${Object.keys(d.homes).length} homes.`);
  }

  const loginView = () => `<form id="login"><h1>Sign in</h1><label>Email<input id="login-email" type="email" required autocomplete="username"></label>
    <label>Password<input id="login-password" type="password" required autocomplete="current-password"></label><p id="login-error" class="neg" role="alert"></p>
    <div class="row"><button class="primary">Sign in</button><button type="button" data-act="forgot">Forgot password</button></div></form>`;

  // ---- drawing ----
  const VIEWS = { homes: homesView, calculator: calculatorView, steps: stepsView, scan: scanView, portfolio: portfolioView, assumptions: assumptionsView };

  // Rows that scroll sideways keep their place when they're rebuilt.
  function keepSideways(redraw) {
    const rows = ['.shortlist', '.stages'], was = rows.map(q => $(q)?.scrollLeft || 0);
    redraw();
    rows.forEach((q, i) => { const el = $(q); if (el && was[i]) el.scrollLeft = was[i]; });
  }
  const drawTools = () => keepSideways(() => { $('#list-tools').innerHTML = listTools(); });
  function draw() { keepSideways(build); }
  function build() {
    const v = $('#view');
    v.innerHTML = VIEWS[ui.view]();
    if (ui.view === 'homes' && $('#homes-list')) { $('#list-tools').innerHTML = listTools(); $('#homes-list').innerHTML = listRows(); plot(); }
    if (ui.view === 'calculator') { results(); watchResults(); }
  }
  function notice() {
    const n = $('#notice');
    n.hidden = !S.error; n.textContent = S.error;
  }
  // New data arrived. Don't rebuild a form someone is typing in.
  function onData() {
    notice(); mergeLatest();
    document.body.classList.toggle('signed-out', S.mode === 'signin');
    if (S.mode === 'signin') { if (!$('#login')) $('#view').innerHTML = loginView(); return; }
    if (S.mode === 'loading' && !Object.keys(S.homes).length) { $('#view').innerHTML = '<p class="empty">Loading your homes…</p>'; return; }
    if (S.mode === 'error' && !Object.keys(S.homes).length && ui.view !== 'assumptions') { $('#view').innerHTML = `<p class="empty">${esc(S.error)}</p>`; return; }
    if (ui.view === 'calculator' && $('#out')) {
      // Homes can load before the sign-in finishes or the service link arrives.
      const box = $('#lookup'), now = S.mode + service();
      if (box.dataset.for !== now) { box.dataset.for = now; box.innerHTML = lookupPanel(); }
      return results();
    }
    const f = document.activeElement, typing = f && f.closest('#view') && /^(INPUT|TEXTAREA)$/.test(f.tagName) && !/checkbox|file/.test(f.type);
    if (typing) {
      if (ui.view === 'homes' && f.id === 'q') $('#homes-list').innerHTML = listRows();
      else f.addEventListener('blur', () => setTimeout(onData), { once: true });
      return;
    }
    const y = scrollY, id = f?.id;
    draw(); scrollTo(0, y); if (id) document.getElementById(id)?.focus({ preventScroll: true });
  }
  function route() {
    const name = location.hash.slice(1), next = VIEWS[name] ? name : 'homes', moved = next !== ui.view;
    ui.view = next;
    document.querySelectorAll('nav a, .settings').forEach(a => a.hash === '#' + next ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
    if (!Store.ready() && !Object.keys(S.homes).length && !(S.mode === 'error' && next === 'assumptions')) { onData(); return; }
    draw(); if (moved) scrollTo(0, 0);
  }
  const go = v => { if (location.hash === '#' + v) route(); else location.hash = v; };

  function open(id) {
    const h = S.homes[id]; if (!h) return;
    ui.draft = { ...h }; ui.draftId = id; ui.dirty = false; ui.touched = {};
    if (h.isNew) patchHome(id, { isNew: false });
    delete ui.draft.isNew; go('calculator');
  }

  function saveDraft() {
    const h = { ...ui.draft };
    if (!h.address?.trim()) { toast('Add an address first.'); $('#d-address').focus(); return; }
    if (h.link && !/^https:\/\//.test(h.link)) { toast('The listing link must start with https://'); $('#d-link').focus(); return; }
    const id = ui.draftId || newId('h');
    if (!ui.draftId) h.added = today();
    // Write only the fields edited here, so a star, a step or a scan update made elsewhere is kept.
    const edited = ui.draftId ? Object.fromEntries(Object.keys(ui.touched).map(k => [k, h[k]])) : h;
    const body = { ...(S.homes[id] || {}), ...edited, isNew: false };
    for (const k in body) if (body[k] === '' || body[k] === undefined) delete body[k];
    attempt(Store.saveHome(id, body).then(() => { ui.draftId = id; ui.draft = { ...S.homes[id], ...body }; ui.dirty = false; ui.touched = {}; if (ui.view === 'calculator') draw(); }), 'Home saved.');
  }

  // Dots are too small for a finger: a tap picks the closest one and shows it below the chart.
  const noHover = matchMedia('(hover: none)');
  function pick(e) {
    const near = [...document.querySelectorAll('#plot circle')].map(c => {
      const b = c.getBoundingClientRect();
      return { c, d: Math.hypot(b.x + b.width / 2 - e.clientX, b.y + b.height / 2 - e.clientY) };
    }).sort((a, b) => a.d - b.d)[0];
    document.querySelectorAll('#plot circle.on').forEach(c => c.classList.remove('on'));
    const h = near && near.d < 32 && S.homes[near.c.dataset.id];
    if (!h) { $('#picked').innerHTML = ''; return; }
    near.c.classList.add('on');
    $('#picked').innerHTML = `<div class="picked" data-id="${esc(near.c.dataset.id)}"><div>${dotText(h)}</div><button data-act="open">Open</button></div>`;
    $('#picked').scrollIntoView({ block: 'nearest' });
  }
  function dotText(h) {
    const { r, off } = M.score(h, assumptions());
    return `<b>${esc(h.address)}</b><br>${money(h.price)} asking, ${money(h.rent)} rent<br>${signed(r.cashFlow)} a month${off > 0 ? `<br>Works at ${money(r.walkAway)}, ${pct(off, 0)} off` : ''}`;
  }

  // ---- events ----
  document.addEventListener('click', e => {
    if (e.target.closest('#scan-now')) {
      navigator.clipboard.writeText(SCAN_REQUEST).then(() => toast('Request copied. Paste it in Claude and send.', null, 9000), () => toast('Copy the request text under the button, then paste it in Claude.', null, 9000));
      attempt(Store.saveMeta('scanNow', { ...S.meta.scanNow, askedAt: Date.now() }));
    }
    const dot = e.target.closest('circle[data-id]');
    if (dot && !noHover.matches) return open(dot.dataset.id);
    if (noHover.matches && e.target.closest('#plot svg')) return pick(e);
    const b = e.target.closest('button[data-act]'); if (!b) return;
    const id = b.closest('[data-id]')?.dataset.id, act = b.dataset.act;
    if (act === 'open') open(id);
    if (act === 'new') {
      const keep = { ...ui }, start = () => { askText = ''; ui.draft = blank(); ui.draftId = null; ui.dirty = false; ui.touched = {}; go('calculator'); $('#d-address')?.focus(); };
      start();
      if (keep.dirty) toast('Unsaved changes cleared.', () => { Object.assign(ui, { draft: keep.draft, draftId: keep.draftId, touched: keep.touched, dirty: true }); go('calculator'); });
    }
    if (act === 'save') saveDraft();
    if (act === 'results') $('#out').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    if (act === 'use-value') { setFields({ price: ui.draft.lookup.value.amount }); draw(); }
    if (act === 'use-rent') { const f = Lookup.fields(ui.draft.lookup); setFields({ rent: f.rent, rentBasis: f.rentBasis }); draw(); }
    if (act === 'delete') {
      const gone = S.homes[ui.draftId], gid = ui.draftId; if (!gone) return;
      attempt(Store.deleteHome(gid).then(() => { ui.draft = blank(); ui.draftId = null; ui.dirty = false; ui.touched = {}; go('homes'); }), 'Home deleted.', () => attempt(Store.saveHome(gid, gone), 'Home restored.'));
    }
    if (act === 'star') { const h = S.homes[id]; patchHome(id, { star: !h.star, ...(!h.star && stageOf(h) === 'Scanned' ? { stage: 'Watching' } : {}) }); }
    if (act === 'filter-stage') { ui.stage = b.dataset.key; ui.shown = 25; drawTools(); $('#homes-list').innerHTML = listRows(); $(`[data-act=filter-stage][data-key="${ui.stage}"]`)?.focus(); }
    if (act === 'show-s8') { ui.s8 = 'works'; ui.stage = ''; ui.result = ''; ui.q = ''; ui.sort = 's8'; ui.shown = 25; $('#list-tools').innerHTML = listTools(); $('#homes-list').innerHTML = listRows(); $('#f-s8').focus(); }
    if (act === 'more') { ui.shown += 25; $('#homes-list').innerHTML = listRows(); }
    if (act === 'area-del') { const s = scan(), a = b.closest('[data-area]').dataset.area; const before = S.meta.scan; attempt(Store.saveMeta('scan', { ...s, areas: s.areas.filter(x => x.id !== a) }), 'Area removed.', () => attempt(Store.saveMeta('scan', before))); }
    if (act === 'reset') { const before = S.meta.assumptions || {}; attempt(Store.saveMeta('assumptions', {}).then(draw), 'Assumptions reset.', () => attempt(Store.saveMeta('assumptions', before).then(draw))); }
    if (act === 'backup') saveFile(`rental-deals-backup-${today()}.json`, JSON.stringify({ homes: S.homes, meta: S.meta }, null, 1));
    if (act === 'csv') saveFile(`rental-homes-${today()}.csv`, csv());
    if (act === 'copy-key') { $('#scan-key').select(); navigator.clipboard.writeText(shownKey).then(() => toast('Key copied.'), () => toast('Press Ctrl+C or Cmd+C to copy.')); }
    if (act === 'make-key') { b.disabled = true; attempt(Store.createScanKey().then(k => { shownKey = k; if (ui.view === 'scan') draw(); }).finally(() => { b.disabled = false; })); }
    if (act === 'signout') Store.signOut();
    if (act === 'reset-mine') attempt(Store.resetPassword(S.user), 'Check your email for a link to set a new password.');
    if (act === 'forgot') {
      const email = $('#login-email');
      if (!email.value.trim() || !email.checkValidity()) { email.focus(); toast('Enter your email first.'); return; }
      attempt(Store.resetPassword(email.value.trim()), 'If that account exists, a reset link is on its way.');
    }
  });

  document.addEventListener('input', e => {
    const t = e.target, k = t.dataset.field;
    if (k) { ui.touched[k] = true; ui.draft[k] = t.type === 'number' ? (t.value === '' ? '' : Number(t.value)) : t.value; ui.dirty = true; results(); }
    if (k === 'link') $('#open-listing').outerHTML = openListing(t.value);
    if (t.id === 'lookup-address') askText = t.value;
    if (t.id === 'q') { ui.q = t.value; ui.shown = 25; $('#homes-list').innerHTML = listRows(); }
  });

  document.addEventListener('change', e => {
    const t = e.target, act = t.dataset.act, id = t.closest('[data-id]')?.dataset.id, key = t.dataset.key;
    const n = t.type === 'number' ? (t.value === '' ? null : Number(t.value)) : t.value;
    if (t.id === 'f-result') { ui.result = t.value; ui.shown = 25; $('#homes-list').innerHTML = listRows(); }
    if (t.id === 'f-s8') { ui.s8 = t.value; ui.shown = 25; $('#homes-list').innerHTML = listRows(); }
    if (t.id === 'f-sort') { ui.sort = t.value; $('#homes-list').innerHTML = listRows(); }
    if (t.id === 'step-home') { ui.stepHome = t.value; draw(); }
    if (t.id === 'restore' && t.files[0]) { restore(t.files[0]); t.value = ''; }
    if (act === 'offer') patchHome(id, { offer: n });
    if (act === 'stage') patchHome(id, { stage: t.value, isNew: false }, `Moved to ${t.value}.`);
    if (act === 'own') patchHome(id, { [key]: n });
    if (act === 'once') attempt(Store.saveMeta('checklist', { ...S.meta.checklist, [key]: t.checked }));
    if (act === 'step') patchHome(ui.stepHome, { steps: { ...S.homes[ui.stepHome].steps, [key]: t.checked } });
    if (act === 'goal') attempt(Store.saveMeta('goal', { monthly: n }));
    if (act === 'assume') {
      if (n === null || (key === 'termYears' && n <= 0)) { t.value = assumptions()[key]; return; }
      attempt(Store.saveMeta('assumptions', { ...S.meta.assumptions, [key]: n }), 'Saved.');
    }
    if (act === 'scan-link') {
      const link = scanLink(t.value);
      if (t.value.trim() && !link) { toast('Paste a link that starts with https://claude.ai/'); return; }
      attempt(Store.saveMeta('scanNow', { ...S.meta.scanNow, link }), link ? 'Link saved.' : 'Link removed.');
    }
    if (act === 'scan-s8') attempt(Store.saveMeta('scan', { ...scan(), section8: t.checked }));
    if (act === 'scan-set') attempt(Store.saveMeta('scan', { ...scan(), [key]: n ?? '' }));
    if (act === 'scan-type') { const s = scan(); attempt(Store.saveMeta('scan', { ...s, types: t.checked ? [...s.types, t.value] : s.types.filter(x => x !== t.value) })); }
    if (/^area-(on|name|zip)$/.test(act || '')) {
      const s = scan(), a = t.closest('[data-area]').dataset.area, f = act.slice(5), v = f === 'on' ? t.checked : t.value.trim();
      if (f === 'name' && !v) { t.value = s.areas.find(x => x.id === a).name; return; }
      attempt(Store.saveMeta('scan', { ...s, areas: s.areas.map(x => x.id === a ? { ...x, [f]: v } : x) }));
    }
  });

  document.addEventListener('submit', async e => {
    e.preventDefault();
    if (e.target.id === 'area-form') {
      const s = scan(), name = $('#area-name').value.trim(), zip = $('#area-zip').value.trim(); if (!name) return;
      document.activeElement.blur();
      attempt(Store.saveMeta('scan', { ...s, areas: [...s.areas, { id: newId('a'), name, zip, on: true }] }), `${name} added.`);
    }
    if (e.target.id === 'lookup-form') runLookup();
    if (e.target.id === 'service-form') {
      const url = Lookup.serviceUrl($('#service-url').value), b = $('button', e.target);
      if (!url) { toast('Paste the link that ends in workers.dev.'); return; }
      document.activeElement.blur(); b.disabled = true;
      try {
        const got = await Lookup.call(url, await Store.token());
        usage = got.usage;
        await Store.saveMeta('lookup', { url });
        toast(got.ready ? 'Address lookup is connected.' : 'Connected, but the RentCast key is missing. Add RENTCAST_API_KEY in Cloudflare.', null, 9000);
        if (ui.view === 'assumptions') draw();
      } catch (err) { toast(err.message, null, 9000); }
      b.disabled = false;
    }
    if (e.target.id === 'login') {
      const b = $('.primary', e.target); b.disabled = true; b.textContent = 'Signing in…';
      try { await Store.signIn($('#login-email').value.trim(), $('#login-password').value); }
      catch (err) { $('#login-error').textContent = err.message; b.disabled = false; b.textContent = 'Sign in'; $('#login-password').select(); }
    }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('label.btn')) $('#restore').click(); });

  document.addEventListener('pointermove', e => {
    const c = e.target.closest?.('circle[data-id]'), tip = $('#tip');
    if (!c || noHover.matches) { tip.hidden = true; return; }
    const h = S.homes[c.dataset.id]; if (!h) return;
    tip.innerHTML = dotText(h);
    tip.hidden = false;
    tip.style.left = Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 14) + 'px'; tip.style.top = Math.max(8, e.clientY - tip.offsetHeight - 12) + 'px';
  });

  addEventListener('hashchange', route);
  addEventListener('beforeunload', e => { if ((ui.dirty || Store.unsaved()) && !window.claude) e.preventDefault(); });
  let width = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; if (ui.view === 'homes') plot(); } });

  const start = d => { if (d?.ui) ui = { ...ui, ...d.ui, view: '' }; route(); Store.start(onData); };
  if (window.claude?.hot?.ready) window.claude.hot.ready(start); else start();
})();
