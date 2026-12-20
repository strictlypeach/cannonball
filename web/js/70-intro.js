'use strict';
/* Cannonball, part 8 of 10: First launch: terms and state rules, voice and permissions, account.
 * Scripts load in this order (see index.html) and share one global scope, so later files can use earlier ones. */
// ---------- first launch: swipe cards (terms and state rules, voice and permissions, account) ----------
const STATE_RULES = {
  Texas: ['Texting while driving is prohibited (Transp. Code 545.4251).', 'Drivers under 18 may not use a wireless device while driving, including hands-free (545.424).', 'Move over or slow down 20 mph below the limit for stopped emergency vehicles (545.157).', 'Use Cannonball by voice only while the vehicle is moving.'],
};
const GENERIC_RULES = ['Phone, hands-free and move-over laws differ by state. Follow the laws of the state you are in.', 'Use Cannonball by voice only while the vehicle is moving.', 'State-specific rules for your state are coming. Cannonball currently covers Texas.'];
async function detectState() {
  let state = 'Texas', line = 'GPS position not available. Showing Texas rules.';
  try {
    const p = await new Promise((ok, no) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(ok, no, { timeout: 9000, maximumAge: 600000 }) : no());
    const j = await (await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&lat=${p.coords.latitude}&lon=${p.coords.longitude}`)).json();
    const a = j.address || {}, city = a.city || a.town || a.village || a.county || '';
    state = a.state || 'Texas'; line = `GPS position located: ${city ? city + ', ' : ''}${state}`;
  } catch {}
  $('locLine').textContent = line;
  const rules = STATE_RULES[state] || GENERIC_RULES;
  $('stateRules').innerHTML = `<p><b>${esc(state)}</b></p><ul>${rules.map(r => `<li>${esc(r)}</li>`).join('')}</ul>`;
  opt.state = state;
}
function intro() {
  const root = $('intro'), card = $('introCard'), secs = [...card.querySelectorAll('.icard')], ok = root.querySelector('.stamp.ok'), no = root.querySelector('.stamp.no');
  let i = 0, read = false; // card 0 = terms, card 1 = voice and permissions
  const show = () => { const last = i === secs.length - 1; ok.textContent = last ? 'Skipped' : 'Accepted'; no.textContent = last ? 'Creating' : 'Declined'; secs.forEach((c, k) => c.hidden = k !== i); $('introDots').innerHTML = secs.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join(''); };
  const termsEl = $('termsScroll');
  const scrolled = () => { if (read) return; if (termsEl.scrollTop + termsEl.clientHeight >= termsEl.scrollHeight - 8) { read = true; termsEl.classList.add('done'); $('fadeCue').classList.add('gone'); $('termsAccept').disabled = false; $('termsAccept').classList.add('ready'); $('termsHint').textContent = ''; } };
  termsEl.addEventListener('scroll', scrolled);
  // account card: the code and a random name are shown up front; nothing is created until Create account
  const pend = { serial: newSerial(), nickname: randomName() };
  $('icCode').textContent = pend.serial; $('icName').value = pend.nickname;
  $('icName').addEventListener('focus', () => $('icName').select());
  $('icName').addEventListener('input', () => { $('icRule').hidden = false; const bad = nameProblem($('icName').value); $('icErr').hidden = !bad; $('icErr').textContent = bad; });
  $('icName').addEventListener('blur', () => { // saved as soon as the keyboard closes
    if (!$('icName').value.trim()) { $('icName').value = pend.nickname; $('icRule').hidden = true; $('icErr').hidden = true; return; }
    const bad = nameProblem($('icName').value); $('icErr').hidden = !bad; $('icErr').textContent = bad; if (!bad) pend.nickname = $('icName').value.trim();
  });
  const createAcct = async () => {
    const nm = $('icName').value.trim() || pend.nickname, bad = nameProblem(nm);
    if (bad) { $('icErr').hidden = false; $('icErr').textContent = bad; bounce(); return; }
    if (!opt.server) { toast('Add a report server first'); bounce(); return; }
    try {
      const r = await (await post('/account', { nickname: nm, serial: pend.serial })).json();
      if (!r.serial) throw new Error();
      acct = r; store.set('acct', acct); store.set('hadAcct', true); renderScout();
      toast(`Welcome to the community, ${acct.nickname}`); finish();
    } catch { toast('Could not reach the report server'); bounce(); }
  };
  const finish = () => {
    opt.gps = true; opt.share = true; opt.speedometer = $('tgSpeed').checked; opt.notify = $('tgNotify').checked;
    opt.mic = $('tgMic').checked && !!SR; opt.voice = $('tgVoice').checked; opt.motion = $('tgMotion').checked ? 'full' : 'reduced'; opt.fx = $('tgFx').checked ? 'enhanced' : 'standard';
    opt.onboarded = 1; store.set('opt', opt);
    for (const [id, k] of Object.entries(optMap)) $(id).checked = !!opt[k];
    applyLook(); root.remove(); window.dispatchEvent(new Event('trtx-onboarded'));
  };
  const fly = dir => { card.classList.add('fly'); card.style.transform = `translateX(${dir * 520}px) rotate(${dir * 18}deg)`; card.style.opacity = 0;
    setTimeout(() => { card.classList.remove('fly'); card.style.transition = 'none'; card.style.transform = ''; card.style.opacity = ''; ok.style.opacity = no.style.opacity = 0; void card.offsetWidth; card.style.transition = ''; i++; if (i >= secs.length) return finish(); show(); }, 260); };
  const bounce = () => { card.classList.add('back'); card.style.transform = ''; ok.style.opacity = no.style.opacity = 0; setTimeout(() => card.classList.remove('back'), 220); };
  const decide = dir => { // dir: 1 = right (accept), -1 = left (decline)
    if (i === 0) { if (!read) { $('termsHint').textContent = 'Scroll to the end of the terms first'; return bounce(); } if (dir < 0) { $('termsHint').textContent = 'Cannonball cannot run without accepting the terms'; return bounce(); } }
    if (i === secs.length - 1) { dir < 0 ? createAcct() : finish(); return; } // last card: left = create account, right = skip
    fly(dir);
  };
  root.querySelectorAll('[data-act]').forEach(b => b.onclick = () => { const a = b.dataset.act; if (a === 'decline') decide(-1); else if (a === 'finish') finish(); else if (a === 'account') createAcct(); else decide(1); });
  let x0 = null, y0 = 0, dx = 0, drag = false;
  card.addEventListener('pointerdown', e => { if (e.target.closest('button,label,input')) return; x0 = e.clientX; y0 = e.clientY; dx = 0; drag = false; });
  card.addEventListener('pointermove', e => {
    if (x0 == null) return; dx = e.clientX - x0; const dy = e.clientY - y0;
    if (!drag && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) { drag = true; card.setPointerCapture(e.pointerId); }
    if (!drag) return;
    card.style.transform = `translateX(${dx}px) rotate(${dx / 25}deg)`;
    ok.style.opacity = Math.min(1, Math.max(0, dx / 90)); no.style.opacity = Math.min(1, Math.max(0, -dx / 90));
  });
  const up = () => { if (x0 == null) return; const was = drag; x0 = null; drag = false; if (was && Math.abs(dx) > 90) decide(dx > 0 ? 1 : -1); else bounce(); };
  card.addEventListener('pointerup', up); card.addEventListener('pointercancel', up);
  root.hidden = false; show(); detectState();
}
function applyLook() {
  $('optMotion').value = opt.motion; $('optFx').value = opt.fx; $('optTheme').value = opt.theme;
  document.documentElement.dataset.pal = opt.pal;
  if (opt.theme === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = opt.theme;
  document.querySelectorAll('#palSwatches button').forEach(b => b.classList.toggle('on', b.dataset.pal === opt.pal));
  document.body.classList.toggle('calm', opt.motion === 'reduced');
  document.body.classList.toggle('nospeed', !opt.speedometer);
}
$('palSwatches').onclick = e => { const b = e.target.closest('button'); if (!b) return; opt.pal = b.dataset.pal; store.set('opt', opt); applyLook(); };
$('optTheme').onchange = e => { opt.theme = e.target.value; store.set('opt', opt); applyLook(); };
$('optMotion').onchange = e => { opt.motion = e.target.value; store.set('opt', opt); applyLook(); };
$('optFx').onchange = e => {
  if (e.target.value === 'enhanced' && !confirm('Enhanced adds smoke and flame graphics. Decoration only, not a safe or allowed speed. OK?')) { e.target.value = opt.fx; return; }
  opt.fx = e.target.value; store.set('opt', opt);
};
applyLook();
setTimeout(() => {
  $('splash').classList.add('out'); setTimeout(() => $('splash').remove(), 500);
  if (!opt.onboarded && !new URLSearchParams(location.search).has('drive')) intro();
  else if (store.get('tripLog', null)?.reports?.length) setTimeout(() => showReview(store.get('tripLog', null)), 600);
}, 1100);

// voice: say "cop", "cop here" or "police" to report hands-free
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, listening = false;
if (!SR) { $('micBtn').hidden = true; $('optMic').closest('label').hidden = true; $('tgMic').closest('label').hidden = true; }
// Keyword spotting only: each phrase is checked against a few keywords and then dropped. Nothing is stored or sent by this app.
let restartT = null;
function startListening(quiet) {
  if (!SR || listening) return;
  listening = true; $('micBtn').classList.add('on');
  const run = () => {
    if (!listening) return;
    rec = new SR(); rec.continuous = true; rec.interimResults = false; rec.lang = 'en-US';
    if ('processLocally' in rec) rec.processLocally = true; // on-device recognition where the browser offers it
    rec.onresult = e => {
      const t = e.results[e.results.length - 1][0].transcript.toLowerCase();
      if (/\b(undo|cancel|take it back|never ?mind)\b/.test(t)) undoReport(true);
      else if (/\b(accident|crash|wreck|collision)\b/.test(t)) reportCop('crash', true);
      else if (/\b(i|i've|we) (got|was|were|just got) (pulled over|stopped)|\bticket/.test(t)) reportCop('stop', true);
      else if (/pulled (someone|somebody|a car|a guy|a truck|them|him|her)? ?over|pulled over|traffic stop|someone stopped/.test(t)) reportCop('roadside', true);
      else if (/\b(cop|cops|police|trooper|sheriff)\b/.test(t)) reportCop('seen', true);
    };
    // the mic drops out during calls, Siri / Assistant / Bixby or other apps: keep retrying quietly until it's free
    rec.onerror = e => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { stopListening(); toast('Microphone permission denied'); } };
    rec.onend = () => { if (listening) { clearTimeout(restartT); restartT = setTimeout(run, document.hidden ? 5000 : 1200); } };
    try { rec.start(); } catch { rec.onend(); }
  };
  run();
  if (!quiet) toast('Listening');
}
function stopListening() { listening = false; clearTimeout(restartT); try { rec?.stop(); } catch {} $('micBtn').classList.remove('on'); }
document.addEventListener('visibilitychange', () => { if (!document.hidden && listening) { clearTimeout(restartT); try { rec?.abort(); } catch {} } }); // back from a call: restart now
$('micBtn').onclick = () => listening ? stopListening() : startListening();
$('exportMineBtn').onclick = () => download('my-cop-reports.csv', 'lat,lng,time,type\n' + mine.map(m => `${m.lat},${m.lng},${new Date(m.t).toISOString()},${m.type}`).join('\n'), 'text/csv');
$('clearMineBtn').onclick = () => { mine = []; store.set('mine', mine); drawMine(); };
for (const id of ['optServer', 'optToken']) { $(id).value = opt[id === 'optServer' ? 'server' : 'token']; $(id).onchange = e => { opt[id === 'optServer' ? 'server' : 'token'] = e.target.value.trim(); store.set('opt', opt); syncReports(); }; }
