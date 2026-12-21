# Map timeline (same spot, zoom 10, dark mode)

1. `01-4785070.png` — 2026-12-20 Cannonball: first public version
2. `02-4a684e5.png` — 2026-12-20 Browse mode: no sheet, two map buttons, smoother panning; default report server
3. `03-2baacd8.png` — 2026-12-20 Five-step cop color ramp, softer zone edges, duplicate-name check
4. `04-398981b.png` — 2026-12-20 Weather-map look: blur when zoomed out, zones sharpen as you zoom in
5. `05-437d57f.png` — 2026-12-20 Heat blur halfway between old and new look
6. `06-54edbea.png` — 2026-12-20 Zoom tiers: max blur, previous, middle, then individual circles
7. `07-dfb1acc.png` — 2026-12-20 Max zoom 21 like Google Maps; zoom tiers rescaled
8. `08-c710b18.png` — 2026-12-20 Sample data: add town streets and farm roads
9. `09-bb43d3c.png` — 2026-12-21 Load real Texas stop data (Stanford Open Policing); density-aware heat
10. `10-f8ad579.png` — 2026-12-21 Close-up heat from 100 m street-level tiles loaded on demand
11. `11-01e03fa.png` — 2026-12-21 Fine street-level heat in drive and route views; heat layer now follows map rotation
12. `12-51b8916.png` — 2026-12-21 Purple top tier for the worst spots; balance fine-data heat by zoom
13. `13-46fd25d.png` — 2026-12-21 Zoomed-out heat: tighter blur, no base glow, steeper range
14. `14-f5b650e.png` — 2026-12-21 Heat: one smooth curve across all zooms (radius, ceiling, fine data), joined cells close in
15. `15-45fa2c0.png` — 2026-12-21 Close-up: small dots snapped onto the road at zoom 16-21 replace big zone circles (no grid at any zoom)
16. `16-6aeb17c.png` — 2026-12-21 Zoom readout on the right edge; snap dots to real roads only (not parking aisles); analysis pass 1 script
17. `17-e8e7ae8.png` — 2026-12-21 Data analysis pass: true-centroid street tiles, per-place weekday + ticket profiles, popups with patterns, charts
18. `18-3852828.png` — 2026-12-21 Stop categories + filter menu, scale bar, zoom readout stack, road-following strips joining dots, Data lab (promo-gated), data through 2020 (Houston, San Antonio)
19. `19-4443a7c.png` — 2026-12-21 Heat by real density (stops per km²) so colour is continuous across zooms; road-following 'capillary' heat with crosses at junctions
20. `20-29af9a1.png` — 2026-12-21 Smoother heat: continuous road ribbons, finer bins, soft blur; intensity slider in filter menu
21. `21-565ace2.png` — 2026-12-21 Calmer heat: lower intensity, heat recedes 12->16 as road dots/strips take over from 14; smoother ribbons
22. `22-ca99fd6.png` — 2026-12-21 Lights-from-space heat: half-res canvas (cheaper), tighter glow, light-mode palette + muted base, bounded caches; time-aware 'right now' lift, peak-window pill and emphasised strips
23. `23-1b5df14.png` — 2026-12-21 Thin road lines at zoom 6-11 like 12-13; zoomed-out heat merged once (LOD) and culled, faint bins skipped: ~2-3x faster draws
24. `24-790ea3b.png` — 2026-12-21 Crisper heat: steeper edge, faint tail cut (no yellow halo on red), lines thinner as you zoom in
