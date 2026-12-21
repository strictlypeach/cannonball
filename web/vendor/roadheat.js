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
      P[i * 4 + 3] = 255 * 0.8 * (a[4] + (b[4] - a[4]) * t) * Math.min(1, Math.max(0, (v - 0.035) / 0.1)); // the faint tail is cut, so red cores don't wear a yellow halo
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
      c.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:399;transform-origin:0 0'; // drawn at half resolution: 4x less work, and the upscale is the soft edge
      L.DomUtil.addClass(c, 'leaflet-zoom-hide'); m.getContainer().appendChild(c);
      m.on('rotate resize', this._queue, this); m.on('move', this._mv, this); m.on('zoomstart', this._zs, this); m.on('zoomanim', this._za, this); m.on('zoom', this._zm, this); m.on('zoomend', this._ze, this); m.on('moveend', this._wantSnap, this); this._size(); this._wantSnap();
    },
    onRemove(m) { m.getContainer().removeChild(this._c); m.off('rotate resize', this._queue, this); m.off('move', this._mv, this); m.off('zoomstart', this._zs, this); m.off('zoomanim', this._za, this); m.off('zoom', this._zm, this); m.off('zoomend', this._ze, this); m.off('moveend', this._wantSnap, this); this._map = null; },
    // While zooming, the finished picture is scaled and slid with the map instead of being redrawn each frame (no flicker, far less work).
    _mv() { // panning: slide the finished picture with the map, and repaint the newly revealed edge at most every ~90 ms
      const m = this._map; if (!m || this._zooming || !this._dc) return;
      if (m.getBearing && m.getBearing()) return this._queue();
      this._c.style.transition = 'none'; this._c.style.transform = this._xf(this._dz, m.getSize(), m.latLngToContainerPoint(this._dc));
      if (!this._pt) this._pt = setTimeout(() => { this._pt = 0; this._queue(); }, 400);
    },
    _zs() { this._zooming = true; },
    _xf(z, size, a) { // CSS transform that keeps the last drawing pinned to the map at zoom z; a = where the drawn centre point now sits on screen
      const sc = Math.pow(2, z - this._dz); return `translate(${a.x + this._pw - sc * (size.x / 2 + this._pw)}px,${a.y + this._ph - sc * (size.y / 2 + this._ph)}px) scale(${sc})`;
    },
    _za(e) { // animated zoom (buttons, double-tap, wheel): glide to the target with the same easing the map uses
      if (!this._dc || (this._map.getBearing && this._map.getBearing())) return;
      const m = this._map, size = m.getSize(), a = m.project(this._dc, e.zoom).subtract(m.project(e.center, e.zoom)).add(size.divideBy(2));
      this._c.style.transition = 'transform .25s cubic-bezier(0,0,.25,1)'; this._c.style.transform = this._xf(e.zoom, size, a);
    },
    _zm() { // pinch: follow every frame
      if (!this._dc || !this._zooming || this._map._animatingZoom) return;
      const m = this._map; this._c.style.transition = 'none'; this._c.style.transform = this._xf(m.getZoom(), m.getSize(), m.latLngToContainerPoint(this._dc));
    },
    _ze() { this._zooming = false; if (this._map) { this._draw(); this._c.style.transition = ''; this._c.style.transform = ''; } },
    _queue() { if (this._map && !this._zooming && !this._f) this._f = requestAnimationFrame(() => { this._f = 0; if (this._map) this._draw(); }); },
    _size() { // the canvas is 15% bigger on every side, so a pan can slide it without showing empty edges
      this._c.style.willChange = 'transform';
      const s = this._map.getSize(), pw = this._pw = Math.round(s.x * .1), ph = this._ph = Math.round(s.y * .1), tw = s.x + 2 * pw, th = s.y + 2 * ph,
        SC = this._sc = Math.max(0.55, Math.min(1, window.devicePixelRatio || 1, Math.sqrt(1300000 / (tw * th))) * (this._q ||= 1)), w = Math.round(tw * SC), h = Math.round(th * SC);
      if (this._c.width !== w) this._c.width = w; if (this._c.height !== h) this._c.height = h;
      Object.assign(this._c.style, { width: tw + 'px', height: th + 'px', left: -pw + 'px', top: -ph + 'px' });
    },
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
      for (const k in this._lod) if (Math.abs(k - lv) > 1) delete this._lod[k]; // keep only neighbouring detail levels in memory
      return this._lod[lv] = [...g.values()].filter(e => e[2] > 0).map(e => [e[0] / e[2], e[1] / e[2], e[2]]);
    },
    _capsule(l, w, so) { // a road-shaped brush: even along its length, rounded ends, soft across. Overlapping brushes merge into a smooth, unbeaded line.
      so = Math.round(so * 10) / 10; const L = Math.max(2, Math.round(l)), Wd = Math.max(1, Math.round(w * 10) / 10), ck = 'c' + L + '|' + Wd + '|' + so;
      let c = this._sprites.get(ck); if (c) return c; if (this._sprites.size > 24) this._sprites.clear();
      const u = (a, b) => a + (b - a) * so, ST = [[0, 1], [u(.85, .4), u(.9, .7)], [u(.97, .72), u(.25, .16)], [1, 0]];
      const cw = 2 * L + 2, ch = Math.ceil(2 * Wd) + 2; c = document.createElement('canvas'); c.width = cw; c.height = ch;
      const x = c.getContext('2d'), im = x.createImageData(cw, ch), d = im.data;
      for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
        const t = Math.abs(j + .5 - ch / 2) / Wd, e = Math.abs(i + .5 - cw / 2) / L; if (t >= 1 || e >= 1) continue;
        let k = 1; while (k < 3 && ST[k][0] < t) k++; const a0 = ST[k - 1], a1 = ST[k], across = a0[1] + (a1[1] - a0[1]) * (t - a0[0]) / (a1[0] - a0[0] || 1);
        const along = e < .5 ? 1 : .5 * (1 + Math.cos(Math.PI * (e - .5) / .5));
        d[(j * cw + i) * 4 + 3] = 255 * across * along;
      }
      x.putImageData(im, 0, 0); this._sprites.set(ck, c); return c;
    },
    _wantSnap() { // after the map settles, pull points on screen onto the roads it is drawing
      clearTimeout(this._st); const m = this._map; if (!m || !this.options.roads) return;
      this._st = setTimeout(() => {
        if (!this._map || !this.options.look().snap) return;
        const roads = this.options.roads(); if (!roads) { if (this._retry = (this._retry || 0) + 1, this._retry < 6) this._wantSnap(); return; }
        this._retry = 0; const b = m.getBounds().pad(0.2), list = this._points(), job = this._job = {}; // snapping runs in short slices so the map never freezes
        const zb = Math.floor(m.getZoom()); if (zb !== this._snapZ) { this._snaps.clear(); this._snapZ = zb; } // each zoom level draws different roads: snap again
        const out = this._snaps; if (out.size > 250000) out.clear(); let lastQ = performance.now();
        let i = 0;
        const step = () => {
          if (this._job !== job || !this._map) return;
          const t0 = performance.now();
          while (i < list.length && performance.now() - t0 < 6) {
            const p = list[i++]; if (!b.contains([p[0], p[1]])) continue; const k = keyOf(p[0], p[1]); if (out.has(k)) continue;
            const s = this.options.snap(roads, p[0], p[1]);
            out.set(k, s ? { la: s.ll[0], ln: s.ll[1], b: Math.min(NB - 1, Math.floor(((Math.atan2(s.dn, s.de) + Math.PI * 2) % Math.PI) / (Math.PI / NB))) } : null);
          }
          if (performance.now() - lastQ > 150) { lastQ = performance.now(); this._queue(); } // show progress as it goes, never a stale picture
          if (i < list.length) setTimeout(step, 0); else this._queue();
        };
        step();
      }, 250);
    },
    // On-road mode: every point is tied to a road line and a distance along it. The heat is drawn as that road's own
    // centre line, its strength smoothed along the road only, so it follows every curve and never spills sideways. Points with no road nearby are not drawn.
    _drawRoads(x, lk, SC, k, roads) {
      if (this._resFor !== roads) { this._resFor = roads; this._res = new Map(); } // where each snapped point sits on the road lines drawn right now
      const m = this._map, z = m.getZoom(), cen = m.getCenter(), bb = m.getBounds().pad(0.15);
      const mpp = 156543 * Math.cos(cen.lat * Math.PI / 180) / Math.pow(2, z), H = Math.max(30, lk.l * mpp), step = Math.max(8, 3 * mpp); // smoothing reach along the road (metres), sample spacing
      const per = new Map();
      for (const p of this._points()) {
        if (!bb.contains([p[0], p[1]])) continue;
        const key = keyOf(p[0], p[1]), sp = this._snaps.get(key); if (!sp) continue;
        let sn = this._res.get(key); if (sn === undefined) { const r = this.options.snap(roads, sp.la, sp.ln, 40); sn = r && r.id != null ? { id: r.id, s: r.s } : null; this._res.set(key, sn); }
        if (!sn) continue;
        (per.get(sn.id) || per.set(sn.id, []).get(sn.id)).push([sn.s, p[2] * k]);
      }
      const LV = 48, paths = Array.from({ length: LV }, () => new Path2D()), pw = this._pw, ph = this._ph, g = lk.gamma || 1;
      const proj = ll => { const q = m.latLngToContainerPoint(ll); return [(q.x + pw) * SC, (q.y + ph) * SC]; };
      for (const [id, list] of per) {
        const ln = roads.lines[id]; if (!ln) continue;
        list.sort((a, b) => a[0] - b[0]);
        const lo = Math.max(0, list[0][0] - H), hi = Math.min(ln.cum[ln.cum.length - 1], list[list.length - 1][0] + H);
        const at = s => { let i = 1; while (i < ln.cum.length - 1 && ln.cum[i] < s) i++; const a = ln.pts[i - 1], b = ln.pts[i], L0 = ln.cum[i - 1], f = (s - L0) / ((ln.cum[i] - L0) || 1); return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
        const heatAt = s => { let v = 0; for (const [ps, w] of list) { const d = Math.abs(ps - s); if (d < H) v += 1.5 * w * (1 - d / H); } return v ? Math.pow(1 - Math.exp(-v), g) : 0; };
        const stops = []; for (let s = lo; s < hi; s += step) stops.push(s); stops.push(hi);
        for (let i = 0; i < ln.cum.length; i++) if (ln.cum[i] > lo && ln.cum[i] < hi) stops.push(ln.cum[i]); // keep every bend of the road
        stops.sort((a, b) => a - b);
        let prev = proj(at(stops[0])), lvPrev = -1;
        for (let i = 1; i < stops.length; i++) {
          const s0 = stops[i - 1], s1 = stops[i]; if (s1 - s0 < 0.5) continue;
          const cur = proj(at(s1)), lv = Math.min(LV - 1, Math.round(heatAt((s0 + s1) / 2) * (LV - 1)));
          if (lv > 0) { if (lv !== lvPrev) paths[lv].moveTo(prev[0], prev[1]); paths[lv].lineTo(cur[0], cur[1]); }
          lvPrev = lv; prev = cur;
        }
      }
      x.setTransform(1, 0, 0, 1, 0, 0); x.strokeStyle = '#000'; x.lineCap = 'round'; x.lineJoin = 'round'; x.lineWidth = Math.max(1.2, lk.w * SC);
      for (let lv = 1; lv < LV; lv++) { x.globalAlpha = lv / (LV - 1); x.stroke(paths[lv]); }
    },
    _draw() {
      const m = this._map, o = this.options, c = this._c, x = this._x ||= c.getContext('2d', { willReadFrequently: true }), t_start = performance.now(); this._size();
      const SC = this._sc, W = c.width, H = c.height; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, H); if (document.hidden) return;
      if (!this._pts.length) return;
      if (o.opacity) c.style.opacity = o.opacity();
      const lk = o.look(), r = lk.l * SC, wd = lk.w * SC, k = lk.k, bs = Math.max(1.2, wd * 1.1), pad = r * 1.5, snapOn = !!lk.snap;
      const roadsNow = snapOn && o.roads && o.roads();
      if (roadsNow) this._drawRoads(x, lk, SC, k, roadsNow); else {
      const bins = new Map(), bb = m.getBounds().pad(0.25), s0 = bb.getSouth(), n0 = bb.getNorth(), w0 = bb.getWest(), e0 = bb.getEast();
      for (const p of this._points()) {
        if (p[0] < s0 || p[0] > n0 || p[1] < w0 || p[1] > e0) continue; // off screen: skip before the costly projection
        let la = p[0], ln = p[1], b = NB;
        if (snapOn) { const s = this._snaps.get(keyOf(la, ln)); if (s) { la = s.la; ln = s.ln; b = s.b; } }
        const q0 = m.latLngToContainerPoint([la, ln]), q = { x: (q0.x + this._pw) * SC, y: (q0.y + this._ph) * SC }; if (q.x < -pad || q.y < -pad || q.x > W + pad || q.y > H + pad) continue;
        const key = (Math.floor(q.x / bs) * 4096 + Math.floor(q.y / bs)) * 16 + b, w = p[2] * k, e = bins.get(key);
        if (e) { e.w += w; e.x += q.x * w; e.y += q.y * w; } else bins.set(key, { w, x: q.x * w, y: q.y * w, b });
      }
      const sp = this._sprite(r, lk.soft), S = sp.width, ang = [], cen = m.getCenter();
      for (let i = 0; i < NB; i++) { // screen angle of each road direction (follows map rotation)
        const f = (i + .5) * Math.PI / NB, d = 60 * 360 / (256 * Math.pow(2, m.getZoom())), p0 = m.latLngToContainerPoint(cen), p1 = m.latLngToContainerPoint([cen.lat + Math.sin(f) * d, cen.lng + Math.cos(f) * d / Math.cos(cen.lat * Math.PI / 180)]);
        ang.push(Math.atan2(p1.y - p0.y, p1.x - p0.x));
      }
      const sy = wd / r, iso = 1.6 * sy, cap = this._capsule(r, wd, lk.soft); // sprite is as long as the strip; its width is the thin cross-section
      for (const e of bins.values()) {
        const px = e.x / e.w, py = e.y / e.w, a = Math.pow(1 - Math.exp(-e.w), lk.gamma || 1); if (a < 0.008) continue; // too faint to see: don't pay to draw it
        if (e.b === NB) { x.setTransform(iso, 0, 0, iso, px, py); x.globalAlpha = a * (snapOn ? .45 : 1); x.drawImage(sp, -S / 2, -S / 2); continue; }
         // faint spill beside the road
        const cs = Math.cos(ang[e.b]), sn = Math.sin(ang[e.b]);
        x.setTransform(cs, sn, -sn, cs, px, py); x.globalAlpha = a * .95; x.drawImage(cap, -cap.width / 2, -cap.height / 2); // the brush, laid along the road
      } }
      x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1;
      const PAL = o.light && o.light() ? PAL_L : PAL_D, im = x.getImageData(0, 0, W, H), d = im.data;
      const lo = 0.25 * Math.max(0, 0.4 - (lk.soft ?? .35)), R = new Float32Array(256); // crisp zooms also cut the faint fringe, so dense lines don't swell into soft blobs
      for (let i = 0; i < 256; i++) R[i] = lo ? Math.min(1, Math.max(0, (i / 255 - lo) / 0.06)) : 1;
      for (let i = 3; i < d.length; i += 4) { const v = d[i]; if (v) { const j = v * 4; d[i - 3] = PAL[j]; d[i - 2] = PAL[j + 1]; d[i - 1] = PAL[j + 2]; d[i] = PAL[j + 3] * R[v]; } }
      x.putImageData(im, 0, 0); { const ms = performance.now() - t_start; this._ms = this._ms ? this._ms * .7 + ms * .3 : ms; // slow machine? quietly use fewer pixels; fast again? restore
        if (this._ms > 40 && this._q > .6) { this._q = Math.max(.6, this._q * .85); this._ms = 0; } else if (this._ms && this._ms < 12 && this._q < 1) this._q = Math.min(1, this._q * 1.1); }
      this._dc = m.getCenter(); this._dz = m.getZoom(); c.style.transform = '';
    }
  });
  L.roadHeat = (p, o) => new L.RoadHeat(p, o);
})();
