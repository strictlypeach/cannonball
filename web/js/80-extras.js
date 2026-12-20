'use strict';
/* Cannonball, part 9 of 10: Google My Maps export, share card and loading your own data.
 * Scripts load in this order (see index.html) and share one global scope, so later files can use earlier ones. */
// ---------- export for Google My Maps (shows inside the Google Maps app) ----------
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
$('kmlBtn').onclick = () => {
  if (!route) return;
  const x = s => String(s).replace(/[<&>]/g, c => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;' }[c]));
  const pm = route.zones.map(rz => { const z = rz.z; return `<Placemark><name>${x('Cop zone ' + zoneLabel(rz))}</name><description>${z.n} stops on record, ${z.spd}% speeding</description><styleUrl>#zone</styleUrl><Point><coordinates>${z.lng},${z.lat}</coordinates></Point></Placemark>`; });
  const dp = (route.drops || []).map(d => `<Placemark><name>Limit drops ${d.from} to ${d.to}</name><styleUrl>#drop</styleUrl><Point><coordinates>${d.p[1]},${d.p[0]}</coordinates></Point></Placemark>`);
  const line = route.coords.filter((_, i, a) => i % Math.ceil(a.length / 2000) === 0 || i === a.length - 1).map(p => `${p[1].toFixed(5)},${p[0].toFixed(5)}`).join(' ');
  const kml = `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${x(`Cannonball: ${route.A.label} to ${route.B.label}`)}</name>
<Style id="zone"><IconStyle><color>ff9b8af0</color></IconStyle></Style><Style id="drop"><IconStyle><color>ffc9637d</color></IconStyle></Style>
<Placemark><name>Route</name><LineString><coordinates>${line}</coordinates></LineString></Placemark>${pm.join('')}${dp.join('')}</Document></kml>`;
  download('trap-radar-route.kml', kml, 'application/vnd.google-earth.kml+xml');
  toast('Saved. Import it at mymaps.google.com, then open it in Google Maps > Saved > Maps');
};

// ---------- share card (secondary feature: small icon in the route header) ----------
$('shareBtn').onclick = async () => {
  if (!route) return;
  const W = 1080, H = 1350, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), F = '-apple-system,BlinkMacSystemFont,Roboto,"Segoe UI",sans-serif';
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#1c1c1e'; g.font = `700 44px ${F}`; g.fillText(`${route.A.label}  →  ${route.B.label}`.slice(0, 40), 70, 110);
  const n = route.zones.length, hot = route.zones.filter(({ z }) => z.level > HOT).length;
  g.font = `800 120px ${F}`; g.fillStyle = '#ff2d55'; g.fillText(String(n), 70, 260);
  const nw = g.measureText(String(n)).width;
  g.fillStyle = '#1c1c1e'; g.font = `700 52px ${F}`; g.fillText(`cop spot${n === 1 ? '' : 's'} on this drive`, 90 + nw, 245);
  g.fillStyle = '#6e6e73'; g.font = `400 36px ${F}`; g.fillText(`${hot} hot · ${(route.len / M_PER_MI).toFixed(0)} miles`, 70, 320);
  // route drawing
  const bx = 70, by = 370, bw = W - 140, bh = 560;
  g.fillStyle = '#f2f2f7'; g.beginPath(); g.roundRect(bx, by, bw, bh, 36); g.fill();
  const lats = route.coords.map(p => p[0]), lngs = route.coords.map(p => p[1]);
  const [a0, a1, o0, o1] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const k = Math.cos(rad((a0 + a1) / 2)), sx = (bw - 120) / Math.max(1e-6, (o1 - o0) * k), sy = (bh - 120) / Math.max(1e-6, a1 - a0), sc = Math.min(sx, sy);
  const ox = bx + (bw - (o1 - o0) * k * sc) / 2, oy = by + (bh - (a1 - a0) * sc) / 2;
  const P = p => [ox + (p[1] - o0) * k * sc, oy + (a1 - p[0]) * sc];
  g.lineCap = g.lineJoin = 'round';
  g.strokeStyle = '#fff'; g.lineWidth = 26; g.beginPath(); route.coords.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...P(p))); g.stroke();
  const N = route.chunks.length;
  for (let i = 0; i < N; i++) {
    const seg = route.samples.filter(x => x.d >= route.len * i / N && x.d <= route.len * (i + 1) / N + 250);
    if (seg.length < 2) continue;
    g.strokeStyle = route.chunks[i] / maxStops > 0.04 ? chunkColor(route.chunks[i]) : COLORS.lav; g.lineWidth = 16;
    g.beginPath(); seg.forEach((x, j) => g[j ? 'lineTo' : 'moveTo'](...P(x.p))); g.stroke();
  }
  for (const { z } of route.zones.filter(({ z }) => z.level > HOT)) { const [x, y] = P([z.lat, z.lng]); g.fillStyle = '#ff2d55'; g.strokeStyle = '#fff'; g.lineWidth = 6; g.beginPath(); g.arc(x, y, 16, 0, 7); g.fill(); g.stroke(); }
  // top zones
  g.font = `600 34px ${F}`;
  [...route.zones].sort((a, b) => b.z.n - a.z.n).slice(0, 3).forEach((rz, i) => {
    const y = 1010 + i * 72;
    g.fillStyle = levelColor(rz.z.level); g.beginPath(); g.arc(92, y - 12, 22, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.font = `700 26px ${F}`; g.fillText(i + 1, 84, y - 3);
    g.fillStyle = '#1c1c1e'; g.font = `600 34px ${F}`; let t = zoneLabel(rz); while (g.measureText(t).width > W - 400 && t.length > 4) t = t.slice(0, -2); if (t !== zoneLabel(rz)) t = t.trimEnd() + '…'; g.fillText(t, 130, y);
    g.fillStyle = '#6e6e73'; g.font = `400 30px ${F}`; g.fillText(`mile ${(rz.d / M_PER_MI).toFixed(0)}`, W - 230, y);
  });
  g.fillStyle = '#2f7cf6'; g.font = `700 34px ${F}`; g.fillText('Cannonball', 70, H - 70);
  g.fillStyle = '#6e6e73'; g.font = `400 26px ${F}`; g.fillText(meta.sample ? 'Demo data' : 'Based on recorded traffic stops', W - 470, H - 70);
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  const file = new File([blob], 'trap-radar-route.png', { type: 'image/png' });
  try {
    if (navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file], title: 'Cannonball' });
  } catch (e) { if (e.name === 'AbortError') return; }
  const u = URL.createObjectURL(blob), el = document.createElement('a'); el.href = u; el.download = file.name; document.body.append(el); el.click(); el.remove();
  setTimeout(() => URL.revokeObjectURL(u), 5000);
};

// ---------- load your own data file ----------
$('optFile').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  const text = await f.text();
  try {
    if (f.name.endsWith('.json')) setData(JSON.parse(text), f.name);
    else { // CSV with lat/lng columns: each row = one stop
      const rows = text.trim().split(/\r?\n/), h = rows.shift().split(',').map(s => s.trim().toLowerCase().replace(/"/g, ''));
      const li = h.findIndex(c => /^(lat|latitude|y)$/.test(c)), gi = h.findIndex(c => /^(lng|lon|long|longitude|x)$/.test(c));
      if (li < 0 || gi < 0) throw new Error('CSV needs lat and lng columns');
      const g = new Map();
      for (const r of rows) {
        const c = r.split(','), la = +c[li], lo = +c[gi]; if (!la || !lo) continue;
        const k = Math.round(la * 100) + ':' + Math.round(lo * 100);
        g.set(k, (g.get(k) || 0) + 1);
      }
      const cellsIn = [...g].map(([k, n]) => { const [y, x] = k.split(':'); return [y / 100, x / 100, n, 0, null]; });
      setData({ meta: { sample: false, source: f.name }, cells: cellsIn }, f.name);
    }
    toast(`Loaded ${f.name}`);
  } catch (err) { toast(err.message); }
};
