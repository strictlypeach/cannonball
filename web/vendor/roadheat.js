/* RoadHeat: a density heat layer that bleeds along roads.
   Points are [lat, lng, stops]. Colour comes from stops per area (same density = same colour at every zoom);
   points that snap to a road are stretched along it, so a junction becomes a cross, not a circle. */
(function () {
  const STOPS = [[0, 255, 240, 160, 0], [.03, 255, 240, 160, .15], [.1, 255, 236, 140, .55], [.2, 255, 176, 46, .72], [.4, 232, 89, 12, .82],
    [.62, 224, 49, 49, .88], [.82, 142, 10, 10, .93], [.95, 106, 27, 154, .95], [1, 106, 27, 154, .96]];
  const PAL = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const v = i / 255; let j = 1; while (j < STOPS.length - 1 && STOPS[j][0] < v) j++;
    const a = STOPS[j - 1], b = STOPS[j], t = Math.min(1, Math.max(0, (v - a[0]) / (b[0] - a[0] || 1)));
    for (let c = 0; c < 3; c++) PAL[i * 4 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * t;
    PAL[i * 4 + 3] = 255 * (a[4] + (b[4] - a[4]) * t);
  }
  const NB = 12, keyOf = (la, ln) => la.toFixed(5) + ',' + ln.toFixed(5);
  L.RoadHeat = L.Layer.extend({
    initialize(pts, o) { this._pts = pts || []; this._snaps = new Map(); this._sprites = new Map(); L.setOptions(this, o); },
    setLatLngs(p) { this._pts = p; this._queue(); this._wantSnap(); return this; },
    setOptions(o) { L.setOptions(this, o); this._queue(); return this; },
    redraw() { this._queue(); return this; },
    addTo(m) { m.addLayer(this); return this; },
    onAdd(m) {
      this._map = m;
      const c = this._c = L.DomUtil.create('canvas', 'leaflet-heatmap-layer leaflet-layer');
      c.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:399;filter:blur(1.2px)';
      L.DomUtil.addClass(c, 'leaflet-zoom-hide'); m.getContainer().appendChild(c);
      m.on('move rotate zoom resize', this._queue, this); m.on('moveend', this._wantSnap, this); this._size(); this._wantSnap();
    },
    onRemove(m) { m.getContainer().removeChild(this._c); m.off('move rotate zoom resize', this._queue, this); m.off('moveend', this._wantSnap, this); this._map = null; },
    _queue() { if (this._map && !this._f) this._f = requestAnimationFrame(() => { this._f = 0; if (this._map) this._draw(); }); },
    _size() { const s = this._map.getSize(); if (this._c.width !== s.x) this._c.width = s.x; if (this._c.height !== s.y) this._c.height = s.y; },
    _sprite(r) { // soft round blob in black; alpha is all that matters
      const k = Math.round(r * 2) / 2; let s = this._sprites.get(k); if (s) return s;
      s = document.createElement('canvas'); s.width = s.height = Math.ceil(k * 2) + 2;
      const x = s.getContext('2d'), g = x.createRadialGradient(s.width / 2, s.width / 2, 0, s.width / 2, s.width / 2, k);
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(.35, 'rgba(0,0,0,.62)'); g.addColorStop(.7, 'rgba(0,0,0,.16)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = g; x.fillRect(0, 0, s.width, s.width); this._sprites.set(k, s); return s;
    },
    _wantSnap() { // after the map settles, pull points on screen onto the roads it is drawing
      clearTimeout(this._st); const m = this._map; if (!m || !this.options.roads) return;
      this._st = setTimeout(() => {
        if (!this._map || !this.options.look().rho || this.options.look().rho < 1.05) return;
        const roads = this.options.roads(); if (!roads) { if (this._retry = (this._retry || 0) + 1, this._retry < 6) this._wantSnap(); return; }
        this._retry = 0; const b = m.getBounds().pad(0.15);
        if (this._snaps.size > 250000) this._snaps.clear();
        for (const p of this._pts) {
          if (!b.contains([p[0], p[1]])) continue; const k = keyOf(p[0], p[1]); if (this._snaps.has(k)) continue;
          const s = this.options.snap(roads, p[0], p[1]);
          this._snaps.set(k, s ? { la: s.ll[0], ln: s.ll[1], b: Math.min(NB - 1, Math.floor(((Math.atan2(s.dn, s.de) + Math.PI * 2) % Math.PI) / (Math.PI / NB))) } : null);
        }
        this._queue();
      }, 120);
    },
    _draw() {
      const m = this._map, o = this.options, c = this._c, x = c.getContext('2d'); this._size();
      const W = c.width, H = c.height; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, H);
      if (!this._pts.length) return;
      if (o.opacity) c.style.opacity = o.opacity();
      const lk = o.look(), r = lk.r, k = lk.k, rho = lk.rho || 1, bs = Math.max(2, r / 6), pad = r * 1.5, snapOn = rho > 1.05;
      const bins = new Map();
      for (const p of this._pts) {
        let la = p[0], ln = p[1], b = NB;
        if (snapOn) { const s = this._snaps.get(keyOf(la, ln)); if (s) { la = s.la; ln = s.ln; b = s.b; } }
        const q = m.latLngToContainerPoint([la, ln]); if (q.x < -pad || q.y < -pad || q.x > W + pad || q.y > H + pad) continue;
        const key = (Math.floor(q.x / bs) * 4096 + Math.floor(q.y / bs)) * 16 + b, w = p[2] * k, e = bins.get(key);
        if (e) { e.w += w; e.x += q.x * w; e.y += q.y * w; } else bins.set(key, { w, x: q.x * w, y: q.y * w, b });
      }
      const sp = this._sprite(r), S = sp.width, ang = [], cen = m.getCenter();
      for (let i = 0; i < NB; i++) { // screen angle of each road direction (follows map rotation)
        const f = (i + .5) * Math.PI / NB, d = 0.001, p0 = m.latLngToContainerPoint(cen), p1 = m.latLngToContainerPoint([cen.lat + Math.sin(f) * d, cen.lng + Math.cos(f) * d / Math.cos(cen.lat * Math.PI / 180)]);
        ang.push(Math.atan2(p1.y - p0.y, p1.x - p0.x));
      }
      const zz = m.getZoom(); c.style.filter = 'blur(' + (zz > 13 ? 2.2 : 1.2) + 'px)';
      const cellPx = 100 / (156543 * Math.cos(cen.lat * Math.PI / 180) / Math.pow(2, m.getZoom())), reach = 2.6 + 2.4 * Math.min(1, Math.max(0, (m.getZoom() - 12) / 1.5)), sx = Math.max(Math.sqrt(rho), reach * cellPx / r), sy = 1 / Math.sqrt(rho); // along-road reach at least ~2.6 cells, so strips run unbroken
      for (const e of bins.values()) {
        const px = e.x / e.w, py = e.y / e.w, a = 1 - Math.exp(-e.w);
        if (e.b === NB) { x.setTransform(1, 0, 0, 1, px, py); x.globalAlpha = a; x.drawImage(sp, -S / 2, -S / 2); continue; }
        x.setTransform(1.3, 0, 0, 1.3, px, py); x.globalAlpha = a * .22; x.drawImage(sp, -S / 2, -S / 2); // faint spill beside the road
        const cs = Math.cos(ang[e.b]), sn = Math.sin(ang[e.b]);
        x.setTransform(cs * sx, sn * sx, -sn * sy, cs * sy, px, py); x.globalAlpha = a * .85 / Math.max(1, sx / Math.sqrt(rho)); x.drawImage(sp, -S / 2, -S / 2); // the stretched core, along the road
      }
      x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1;
      const im = x.getImageData(0, 0, W, H), d = im.data;
      for (let i = 3; i < d.length; i += 4) { const v = d[i]; if (v) { const j = v * 4; d[i - 3] = PAL[j]; d[i - 2] = PAL[j + 1]; d[i - 1] = PAL[j + 2]; d[i] = PAL[j + 3]; } }
      x.putImageData(im, 0, 0);
    }
  });
  L.roadHeat = (p, o) => new L.RoadHeat(p, o);
})();
