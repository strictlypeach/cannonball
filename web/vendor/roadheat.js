/* RoadHeat: a density heat layer that bleeds along roads.
   Points are [lat, lng, stops]. Colour comes from stops per area (same density = same colour at every zoom);
   points that snap to a road are stretched along it, so a junction becomes a cross, not a circle. */
(function () {
  const STOPS = [[0, 255, 240, 160, 0], [.03, 255, 240, 160, .15], [.1, 255, 236, 140, .55], [.2, 255, 176, 46, .72], [.4, 232, 89, 12, .82],
    [.62, 224, 49, 49, .88], [.82, 142, 10, 10, .93], [.95, 106, 27, 154, .95], [1, 106, 27, 154, .96]];
  const LIGHT = [[0, 255, 190, 70, 0], [.03, 255, 190, 70, .25], [.1, 255, 170, 50, .6], [.2, 247, 130, 30, .75], [.4, 224, 80, 10, .85],
    [.62, 205, 40, 40, .9], [.82, 140, 10, 20, .94], [.95, 100, 25, 150, .96], [1, 100, 25, 150, .97]]; // darker, more saturated: yellow vanishes on a pale map
  const mkPal = ST => { const P = new Uint8ClampedArray(256 * 4);
    for (let i = 0; i < 256; i++) {
      const v = i / 255; let j = 1; while (j < ST.length - 1 && ST[j][0] < v) j++;
      const a = ST[j - 1], b = ST[j], t = Math.min(1, Math.max(0, (v - a[0]) / (b[0] - a[0] || 1)));
      for (let c = 0; c < 3; c++) P[i * 4 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * t;
      P[i * 4 + 3] = 255 * (a[4] + (b[4] - a[4]) * t) * Math.min(1, Math.max(0, (v - 0.035) / 0.1)); // the faint tail is cut, so red cores don't wear a yellow halo
    } return P; };
  const PAL_D = mkPal(STOPS), PAL_L = mkPal(LIGHT);
  const NB = 12, keyOf = (la, ln) => Math.round(la * 1e5) * 4e7 + Math.round(ln * 1e5);
  L.RoadHeat = L.Layer.extend({
    initialize(pts, o) { this._pts = pts || []; this._snaps = new Map(); this._sprites = new Map(); L.setOptions(this, o); },
    setLatLngs(p) { this._pts = p; this._lod = {}; this._queue(); this._wantSnap(); return this; },
    setOptions(o) { L.setOptions(this, o); this._queue(); return this; },
    redraw() { this._queue(); return this; },
    addTo(m) { m.addLayer(this); return this; },
    onAdd(m) {
      this._map = m;
      const c = this._c = L.DomUtil.create('canvas', 'leaflet-heatmap-layer leaflet-layer');
      c.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:399'; // drawn at half resolution: 4x less work, and the upscale is the soft edge
      L.DomUtil.addClass(c, 'leaflet-zoom-hide'); m.getContainer().appendChild(c);
      m.on('move rotate zoom resize', this._queue, this); m.on('moveend', this._wantSnap, this); this._size(); this._wantSnap();
    },
    onRemove(m) { m.getContainer().removeChild(this._c); m.off('move rotate zoom resize', this._queue, this); m.off('moveend', this._wantSnap, this); this._map = null; },
    _queue() { if (this._map && !this._f) this._f = requestAnimationFrame(() => { this._f = 0; if (this._map) this._draw(); }); },
    _size() { const s = this._map.getSize(), SC = this._sc = Math.max(0.5, Math.min(1, Math.sqrt(700000 / (s.x * s.y)))), w = Math.round(s.x * SC), h = Math.round(s.y * SC); if (this._c.width !== w) this._c.width = w; if (this._c.height !== h) this._c.height = h; this._c.style.width = s.x + 'px'; this._c.style.height = s.y + 'px'; },
    _sprite(r, so = .35) { // soft round blob in black; alpha is all that matters
      so = Math.round(so * 10) / 10; const k = Math.max(1, Math.round(r)), ck = k + '|' + so; let s = this._sprites.get(ck); if (s) return s; if (this._sprites.size > 24) this._sprites.clear(); // few sizes cached: no memory growth while zooming
      s = document.createElement('canvas'); s.width = s.height = Math.ceil(k * 2) + 2;
      const x = s.getContext('2d'), g = x.createRadialGradient(s.width / 2, s.width / 2, 0, s.width / 2, s.width / 2, k);
      const u = (a, b) => a + (b - a) * so; // softness 0 = hard-edged line, 1 = misty glow
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(u(.85, .4), 'rgba(0,0,0,' + u(.9, .7) + ')'); g.addColorStop(u(.97, .72), 'rgba(0,0,0,' + u(.25, .16) + ')'); g.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = g; x.fillRect(0, 0, s.width, s.width); this._sprites.set(ck, s); return s;
    },
    _points() { // zoomed out, merge neighbouring points once and reuse: 100k cells never need 100k projections per frame
      const z = this._map.getZoom(), bd = 3 / (256 * Math.pow(2, z) / 360);
      if (bd < 0.004) return this._pts;
      const lv = Math.max(1, Math.round(Math.log2(bd / 0.004))); if (this._lod[lv]) return this._lod[lv];
      const B = 0.004 * Math.pow(2, lv), g = new Map();
      for (const p of this._pts) { const k = Math.floor(p[0] / B) * 100003 + Math.floor(p[1] / B), e = g.get(k); if (e) { e[0] += p[0] * p[2]; e[1] += p[1] * p[2]; e[2] += p[2]; } else g.set(k, [p[0] * p[2], p[1] * p[2], p[2]]); }
      return this._lod[lv] = [...g.values()].filter(e => e[2] > 0).map(e => [e[0] / e[2], e[1] / e[2], e[2]]);
    },
    _wantSnap() { // after the map settles, pull points on screen onto the roads it is drawing
      clearTimeout(this._st); const m = this._map; if (!m || !this.options.roads) return;
      this._st = setTimeout(() => {
        if (!this._map || !this.options.look().rho || this.options.look().rho < 1.05) return;
        const roads = this.options.roads(); if (!roads) { if (this._retry = (this._retry || 0) + 1, this._retry < 6) this._wantSnap(); return; }
        this._retry = 0; const b = m.getBounds().pad(0.15);
        if (this._snaps.size > 250000) this._snaps.clear();
        for (const p of this._points()) {
          if (!b.contains([p[0], p[1]])) continue; const k = keyOf(p[0], p[1]); if (this._snaps.has(k)) continue;
          const s = this.options.snap(roads, p[0], p[1]);
          this._snaps.set(k, s ? { la: s.ll[0], ln: s.ll[1], b: Math.min(NB - 1, Math.floor(((Math.atan2(s.dn, s.de) + Math.PI * 2) % Math.PI) / (Math.PI / NB))) } : null);
        }
        this._queue();
      }, 120);
    },
    _draw() {
      const m = this._map, o = this.options, c = this._c, x = c.getContext('2d'); this._size();
      const SC = this._sc, W = c.width, H = c.height; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, H); if (document.hidden) return;
      if (!this._pts.length) return;
      if (o.opacity) c.style.opacity = o.opacity();
      const lk = o.look(), r = lk.r * SC, k = lk.k, rho = lk.rho || 1, bs = Math.max(3, r / 3), pad = r * 1.5, snapOn = rho > 1.05;
      const bins = new Map(), bb = m.getBounds().pad(0.25), s0 = bb.getSouth(), n0 = bb.getNorth(), w0 = bb.getWest(), e0 = bb.getEast();
      for (const p of this._points()) {
        if (p[0] < s0 || p[0] > n0 || p[1] < w0 || p[1] > e0) continue; // off screen: skip before the costly projection
        let la = p[0], ln = p[1], b = NB;
        if (snapOn) { const s = this._snaps.get(keyOf(la, ln)); if (s) { la = s.la; ln = s.ln; b = s.b; } }
        const q0 = m.latLngToContainerPoint([la, ln]), q = { x: q0.x * SC, y: q0.y * SC }; if (q.x < -pad || q.y < -pad || q.x > W + pad || q.y > H + pad) continue;
        const key = (Math.floor(q.x / bs) * 4096 + Math.floor(q.y / bs)) * 16 + b, w = p[2] * k, e = bins.get(key);
        if (e) { e.w += w; e.x += q.x * w; e.y += q.y * w; } else bins.set(key, { w, x: q.x * w, y: q.y * w, b });
      }
      const sp = this._sprite(r, lk.soft), S = sp.width, ang = [], cen = m.getCenter();
      for (let i = 0; i < NB; i++) { // screen angle of each road direction (follows map rotation)
        const f = (i + .5) * Math.PI / NB, d = 0.001, p0 = m.latLngToContainerPoint(cen), p1 = m.latLngToContainerPoint([cen.lat + Math.sin(f) * d, cen.lng + Math.cos(f) * d / Math.cos(cen.lat * Math.PI / 180)]);
        ang.push(Math.atan2(p1.y - p0.y, p1.x - p0.x));
      }
      const zz = m.getZoom(); c.style.filter = 'blur(' + (zz > 13 ? 2.2 : 1.2) + 'px)';
      const cellPx = SC * 100 / (156543 * Math.cos(cen.lat * Math.PI / 180) / Math.pow(2, m.getZoom())), reach = 2.6 + 2.4 * Math.min(1, Math.max(0, (m.getZoom() - 12) / 1.5)), sx = Math.max(Math.sqrt(rho), reach * cellPx / r), sy = Math.max(1 / Math.sqrt(rho), 1.5 / r); // along-road reach at least ~2.6 cells, so strips run unbroken
      for (const e of bins.values()) {
        const px = e.x / e.w, py = e.y / e.w, a = Math.pow(1 - Math.exp(-e.w), lk.gamma || 1); if (a < 0.008) continue; // too faint to see: don't pay to draw it
        if (e.b === NB) { x.setTransform(1, 0, 0, 1, px, py); x.globalAlpha = a; x.drawImage(sp, -S / 2, -S / 2); continue; }
         // faint spill beside the road
        const cs = Math.cos(ang[e.b]), sn = Math.sin(ang[e.b]);
        x.setTransform(cs * sx, sn * sx, -sn * sy, cs * sy, px, py); x.globalAlpha = a * .85 / Math.max(1, sx / Math.sqrt(rho)); x.drawImage(sp, -S / 2, -S / 2); // the stretched core, along the road
      }
      x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1;
      const PAL = o.light && o.light() ? PAL_L : PAL_D, im = x.getImageData(0, 0, W, H), d = im.data;
      const lo = 0.25 * Math.max(0, 0.4 - (lk.soft ?? .35)), R = new Float32Array(256); // crisp zooms also cut the faint fringe, so dense lines don't swell into soft blobs
      for (let i = 0; i < 256; i++) R[i] = lo ? Math.min(1, Math.max(0, (i / 255 - lo) / 0.06)) : 1;
      for (let i = 3; i < d.length; i += 4) { const v = d[i]; if (v) { const j = v * 4; d[i - 3] = PAL[j]; d[i - 2] = PAL[j + 1]; d[i - 1] = PAL[j + 2]; d[i] = PAL[j + 3] * R[v]; } }
      x.putImageData(im, 0, 0);
    }
  });
  L.roadHeat = (p, o) => new L.RoadHeat(p, o);
})();
