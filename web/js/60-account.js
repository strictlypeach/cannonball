'use strict';
/* Cannonball, part 7 of 10: Scout badges and the anonymous account.
 * Scripts load in this order (see index.html) and share one global scope, so later files can use earlier ones. */
// ---------- Scout badges + anonymous account (a random code; no email or phone) ----------
let acct = store.get('acct', null);
setTimeout(refreshWarn, 0);
const UNLOCK = 3; // unlocked by helping other drivers, never by speed
const scoutUnlocked = () => !!acct || store.get('hadAcct', false) || mine.length >= UNLOCK;
const LOCAL_BADGES = [['First report', n => n >= 1], ['Spotter', n => n >= 10], ['Regular', n => n >= 50]];
const badgeHtml = list => list.map(b => `<span class="badge${b.earned ? ' on' : ''}" title="${esc(b.hint || '')}">${b.earned ? ' ' : ''}${esc(b.name)}</span>`).join('');
async function copyCode(code) { try { await navigator.clipboard.writeText(`Cannonball\nAccount code login\n${code}`); return true; } catch { return false; } }
const SER = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newSerial = () => { let s = ''; for (const x of crypto.getRandomValues(new Uint8Array(8))) s += SER[x % SER.length]; return `TR-${s.slice(0, 4)}-${s.slice(4)}`; };
const ADJ = ['Sneaky', 'Sunny', 'Zesty', 'Mellow', 'Spicy', 'Lucky', 'Breezy', 'Cosmic', 'Jolly', 'Swift', 'Quiet', 'Peachy', 'Bold', 'Chill', 'Witty', 'Groovy', 'Fuzzy', 'Brave', 'Dusty', 'Golden'];
const FRUIT = ['Mango', 'Peach', 'Kiwi', 'Papaya', 'Lime', 'Plum', 'Guava', 'Cherry', 'Melon', 'Fig', 'Lychee', 'Apricot', 'Pear', 'Banana', 'Coconut', 'Grape', 'Pomelo', 'Berry', 'Lemon', 'Tangerine'];
const randomName = () => ADJ[Math.random() * ADJ.length | 0] + FRUIT[Math.random() * FRUIT.length | 0];
async function renderScout() {
  $('scoutSec').hidden = !scoutUnlocked();
  if ($('scoutSec').hidden) return;
  $('acctIn').hidden = !acct; $('acctOut').hidden = !!acct;
  $('loginRow').hidden = !store.get('hadAcct', false);
  $('acctBtn').textContent = store.get('hadAcct', false) ? 'Create new account' : 'Create account';
  if (!acct) { $('badgeListLocal').innerHTML = badgeHtml(LOCAL_BADGES.map(([name, f]) => ({ name, earned: f(mine.length) }))); return; }
  $('acctCode').textContent = acct.serial;
  $('acctLine').textContent = acct.nickname;
  $('badgeList').innerHTML = badgeHtml(LOCAL_BADGES.map(([name, f]) => ({ name, earned: f(mine.length) })));
  if (opt.server) try {
    const r = await api('/me', { headers: { 'X-Account': acct.serial } });
    if (r.ok) { const me = await r.json(); $('badgeList').innerHTML = badgeHtml(me.badges);
      $('acctLine').textContent = `${me.nickname} · ${me.stats.confirmed} confirmed · ${me.stats.reports} reports${me.rankInTopTown ? ` · #${me.rankInTopTown} in ${me.stats.topTown} this week` : ''}`; }
  } catch {}
}
const post = (path, body, serial) => api(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(serial ? { 'X-Account': serial } : {}) }, body: JSON.stringify(body) });
$('acctBtn').onclick = async () => {
  if (!opt.server) return toast('Add a report server first');
  try {
    const a = await (await post('/account', { nickname: randomName() })).json();
    if (!a.serial) throw new Error();
    acct = a; store.set('acct', acct); store.set('hadAcct', true);
    $('codeBig').textContent = acct.serial;
    $('codeCopied').textContent = 'Copying is optional. The same code is always in Settings.';
    $('nameShow').textContent = acct.nickname; $('namePers').hidden = true; $('namePersBtn').hidden = false; $('nameErr').hidden = true;
    $('codeDlg').showModal(); renderScout();
  } catch { toast('Could not reach the report server'); }
};
// community names: keep them fun, never a real person, never about speed
const FIRST = 'james john robert michael william david richard joseph thomas charles chris christopher daniel matthew anthony mark donald steven paul andrew joshua kenneth kevin brian george timothy ronald jason edward jeffrey ryan jacob gary nicholas eric jonathan stephen larry justin scott brandon benjamin samuel gregory alexander frank patrick raymond jack dennis jerry tyler aaron jose adam nathan henry zachary douglas peter kyle noah ethan jeremy walter christian keith roger terry austin sean gerald carl harold dylan arthur lawrence jordan jesse bryan billy bruce gabriel joe logan albert willie alan eugene russell vincent philip bobby johnny bradley juan carlos luis miguel jorge diego marco mateo santiago mary patricia jennifer linda elizabeth barbara susan jessica sarah karen lisa nancy betty margaret sandra ashley kimberly emily donna michelle carol amanda dorothy melissa deborah stephanie rebecca sharon laura cynthia kathleen amy angela shirley anna brenda pamela emma nicole helen samantha katherine christine debra rachel carolyn janet catherine maria heather diane olivia julie joyce victoria kelly christina lauren joan evelyn judith megan cheryl andrea hannah martha jacqueline frances gloria ann teresa kathryn sara janice jean alice madison doris abigail julia judy grace denise amber marilyn beverly danielle theresa sophia marie diana brittany natalie isabella charlotte rose alexis kayla rosa carla denis marcos jaylen tyson'.split(' ');
const LAST = 'smith johnson williams brown jones garcia miller davis rodriguez martinez hernandez lopez gonzalez wilson anderson thomas taylor moore jackson martin lee perez thompson white harris sanchez clark ramirez lewis robinson walker young allen king wright scott torres nguyen hill flores green adams nelson baker hall rivera campbell mitchell carter roberts gomez phillips evans turner diaz parker cruz edwards collins reyes stewart morris morales murphy cook rogers gutierrez ortiz morgan cooper peterson bailey reed kelly howard ramos kim cox ward richardson watson brooks chavez wood james bennett gray mendoza ruiz hughes price alvarez castillo sanders patel myers long ross foster jimenez'.split(' ');
function nameProblem(raw) {
  const n = raw.trim(); if (n.length < 3) return 'Pick something a little longer.';
  const low = n.toLowerCase(), words = low.split(/[^a-z]+/).filter(Boolean);
  if (/(mph|km\/?h|kph|speed|speeding|racer|\b\d{2,3}\s*(over|in a))/i.test(low)) return 'Names about speed are not allowed. Choose something fun.';
  if (/@|https?:|www\.|\.com|\d{5,}/.test(low)) return 'No emails, links or phone numbers. Choose something fun.';
  const hit = words.filter(w => FIRST.includes(w) || LAST.includes(w)).length;
  const twoCaps = /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(n);
  if ((words.some(w => FIRST.includes(w)) && words.length >= 2 && hit >= 2) || (words.length === 1 && FIRST.includes(words[0])) || (twoCaps && hit >= 1) || (words.length >= 2 && words.some(w => FIRST.includes(w)) && words.some(w => LAST.includes(w))))
    return 'This looks too much like a real name. Choose something fun.';
  return '';
}
$('namePersBtn').onclick = () => { $('namePers').hidden = false; $('namePersBtn').hidden = true; $('nameInput').value = ''; $('nameInput').placeholder = randomName(); $('nameInput').focus(); };
$('nameDiceBtn').onclick = () => { $('nameInput').value = ''; $('nameInput').placeholder = randomName(); $('nameErr').hidden = true; };
$('nameSaveBtn').onclick = async () => {
  const nickname = $('nameInput').value.trim() || $('nameInput').placeholder, bad = nameProblem(nickname);
  $('nameErr').hidden = !bad; $('nameErr').textContent = bad; if (bad) return;
  try { const r = await (await post('/account', { nickname }, acct.serial)).json(); if (r.nickname) { acct.nickname = r.nickname; store.set('acct', acct); } } catch {}
  $('nameShow').textContent = acct.nickname; $('namePers').hidden = true; $('namePersBtn').hidden = false; renderScout();
};
$('codeNextBtn').onclick = () => { $('codeDlg').close(); toast(`Welcome to the community, ${acct.nickname}`); };
$('codeCopyBtn').onclick = async () => toast(await copyCode($('codeBig').textContent) ? 'Code copied' : 'Select the code and copy it');
$('acctCode').onclick = async () => toast(await copyCode(acct.serial) ? 'Code copied' : acct.serial);
$('acctLogoffBtn').onclick = () => {
  if (!confirm(`Log off? You'll need your code (${acct.serial}) to log back in.`)) return;
  acct = null; store.set('acct', null); setW(null); renderScout(); toast('Logged off');
};
$('acctLoginBtn').onclick = async () => {
  const code = $('acctLoginCode').value.trim().toUpperCase().replace(/\s+/g, '');
  if (!/^TR-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) return toast('Codes look like TR-XXXX-XXXX');
  if (!opt.server) return toast('Add a report server first');
  try {
    const r = await api('/me', { headers: { 'X-Account': code } });
    if (!r.ok) return toast('No account with that code');
    const me = await r.json(); acct = { serial: me.serial, nickname: me.nickname }; store.set('acct', acct); refreshWarn();
    $('acctLoginCode').value = ''; renderScout(); toast(`Welcome back, ${me.nickname}`);
  } catch { toast('Could not reach the report server'); }
};
$('acctDelBtn').onclick = async () => {
  if (!confirm('Delete your account and badges? Your past reports stay, with no link to you.')) return;
  try { await post('/account', { delete: true }, acct.serial); } catch {}
  acct = null; store.set('acct', null); store.set('hadAcct', false); setW(null); renderScout(); toast('Account deleted');
};
