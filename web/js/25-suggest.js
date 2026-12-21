'use strict';
/* Cannonball: search-as-you-type for the From / To boxes, in the style people know from Google Maps.
 * Sources, in order: My location, recent places, Texas cities we ship with, then a live address lookup (Photon, built on OpenStreetMap).
 * Picking a suggestion keeps its exact coordinates, so the route never re-guesses what you meant. */
(() => {
  const box = Object.assign(document.createElement('div'), { id: 'sug', hidden: true, role: 'listbox' });
  $('routeForm').appendChild(box);
  const ICON = { me: '<path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm8.94 3A9 9 0 0 0 13 3.06V1h-2v2.06A9 9 0 0 0 3.06 11H1v2h2.06A9 9 0 0 0 11 20.94V23h2v-2.06A9 9 0 0 0 20.94 13H23v-2h-2.06ZM12 19a7 7 0 1 1 0-14 7 7 0 0 1 0 14Z"/>',
    recent: '<path d="M13 3a9 9 0 0 0-9 9H1l3.89 3.89.07.14L9 12H6a7 7 0 1 1 2.05 4.95l-1.42 1.42A9 9 0 1 0 13 3Zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12Z"/>',
    pin: '<path d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7Zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5Z"/>' };
  const recents = () => { try { return JSON.parse(localStorage.getItem('trtx.recent') || '[]'); } catch { return []; } };
  window.saveRecent = s => { const r = recents().filter(x => x.label !== s.label); r.unshift({ label: s.label, p: s.p }); localStorage.setItem('trtx.recent', JSON.stringify(r.slice(0, 8))); };
  let input = null, items = [], cur = -1, seq = 0, timer = 0, remoteCache = new Map();
  const norm = s => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
  const local = (q, isFrom) => {
    const n = norm(q), out = [];
    if (isFrom && (!n || 'my location'.startsWith(n) || 'your location'.startsWith(n))) out.push({ t: 'me', title: 'My location', sub: 'Use GPS', label: 'My location', p: null });
    for (const r of recents()) if (!n || norm(r.label).includes(n)) out.push({ t: 'recent', title: r.label.split(',')[0], sub: r.label.split(',').slice(1).join(',').trim() || 'Recent', label: r.label, p: r.p });
    if (n) for (const k of Object.keys(PLACES)) if (norm(k).startsWith(n) && !out.some(o => o.label === k)) out.push({ t: 'pin', title: k, sub: 'Texas', label: k, p: PLACES[k] });
    return out.slice(0, 6);
  };
  async function remote(q) { // Photon: free, OpenStreetMap-based, made for search-as-you-type. Texas-biased.
    if (remoteCache.has(q)) return remoteCache.get(q);
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 4500);
    try {
      const j = await (await fetch(`https://photon.komoot.io/api/?lang=en&limit=6&lat=31.0&lon=-99.3&bbox=-106.7,25.8,-93.5,36.6&q=${encodeURIComponent(q)}`, { signal: ctl.signal })).json();
      const out = (j.features || []).filter(f => (f.properties.countrycode || 'US') === 'US').map(f => {
        const p = f.properties, line1 = p.name || [p.housenumber, p.street].filter(Boolean).join(' ') || p.city, tail = [p.name && p.street ? [p.housenumber, p.street].filter(Boolean).join(' ') : '', p.city || p.county, p.state].filter(Boolean).join(', ');
        return { t: 'pin', title: line1, sub: tail, label: [line1, p.city || p.county, p.state === 'Texas' ? 'TX' : p.state].filter(Boolean).join(', '), p: [f.geometry.coordinates[1], f.geometry.coordinates[0]] };
      });
      remoteCache.set(q, out); return out;
    } catch { return []; } finally { clearTimeout(t); }
  }
  function show() {
    box.hidden = !items.length;
    box.innerHTML = items.map((s, i) => `<button type="button" role="option" data-i="${i}" class="${i === cur ? 'on' : ''}"><svg viewBox="0 0 24 24">${ICON[s.t]}</svg><span><b>${esc(s.title)}</b>${s.sub ? `<small>${esc(s.sub)}</small>` : ''}</span></button>`).join('');
  }
  function update() {
    if (!input) return;
    const q = input.value, my = ++seq, isFrom = input.id === 'from';
    items = local(q, isFrom); cur = -1; show();
    clearTimeout(timer);
    if (q.trim().length >= 3 && !/^-?\d+(\.\d+)?\s*,/.test(q)) timer = setTimeout(async () => {
      const r = await remote(q.trim()); if (my !== seq || !r.length) return;
      const seen = new Set(items.map(i => norm(i.title)));
      items = [...items, ...r.filter(x => !seen.has(norm(x.title)))].slice(0, 8); show();
    }, 320);
  }
  function pick(s) {
    box.hidden = true; items = [];
    if (s.p) pickedPlaces.set(s.label, { p: s.p, label: s.label });
    input.value = s.label;
    const wasTo = input.id === 'to'; input.blur();
    if (wasTo) $('routeForm').requestSubmit(); // choosing a destination goes straight to routes, like Google Maps
  }
  for (const id of ['from', 'to']) {
    const el = $(id); el.removeAttribute('list'); el.autocomplete = 'off'; el.setAttribute('autocapitalize', 'words');
    el.addEventListener('focus', () => { input = el; update(); });
    el.addEventListener('input', () => { input = el; update(); });
    el.addEventListener('keydown', e => {
      if (box.hidden || !items.length) return;
      if (e.key === 'ArrowDown') { cur = (cur + 1) % items.length; show(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { cur = (cur - 1 + items.length) % items.length; show(); e.preventDefault(); }
      else if (e.key === 'Enter' && cur >= 0) { e.preventDefault(); pick(items[cur]); }
      else if (e.key === 'Escape') { box.hidden = true; }
    });
  }
  box.addEventListener('pointerdown', e => { const b = e.target.closest('button'); if (b) { e.preventDefault(); pick(items[+b.dataset.i]); } });
  document.addEventListener('pointerdown', e => { if (!$('routeForm').contains(e.target)) box.hidden = true; });
})();
