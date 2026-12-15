// Hourly reminder sender. The app keeps the list of reminders at h/alerts.
// Each run sends what became due since the previous run. Reminders that fall
// on Shabbat or a holiday are moved: on the eve (after candle lighting) they go
// out about two hours before candle lighting, on the day itself they go out after havdalah.
const TZ = 'Asia/Jerusalem';
const H = 3600e3, D = 24 * H;
const EMAIL = { elad: 'elad1991halili@gmail.com', maayan: 'maayanmilner9@gmail.com' };

const fmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
function offsetMin(d) {
  const p = Object.fromEntries(fmt.formatToParts(d).map(x => [x.type, x.value]));
  return Math.round((Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute) - d.getTime()) / 60000);
}
export const ymdIL = d => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
export function atIL(ymd, h) { // Israel wall clock -> instant
  const g = Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10), h, 0);
  const t = g - offsetMin(new Date(g)) * 60000;
  return new Date(g - offsetMin(new Date(t)) * 60000);
}
const addDays = (ymd, n) => new Date(Date.parse(ymd + 'T12:00:00Z') + n * D).toISOString().slice(0, 10);
const dow = ymd => new Date(ymd + 'T12:00:00Z').getUTCDay();

const hoursOf = r => (r.hs && r.hs.length ? r.hs : [+r.h]).map(Number).sort((a, b) => a - b);
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / D);
export function repOn(r, y) {
  if (r.u && y > r.u) return false;
  if (r.ev) return !!r.s && y >= r.s && daysBetween(r.s, y) % r.ev === 0;
  return (r.days || []).includes(dow(y));
}
// occurrences: [{at: Date, day: 'YYYY-MM-DD', i: index of the hour within that day}]
export function occurrences(r, from, to) {
  const hs = hoursOf(r), out = [];
  if (r.ty === 'once') { if (r.d) hs.forEach((h, i) => out.push({ at: atIL(r.d, h), day: r.d, i })); return out; }
  for (let y = addDays(ymdIL(from), -1); y <= addDays(ymdIL(to), 1); y = addDays(y, 1)) {
    if (repOn(r, y)) hs.forEach((h, i) => out.push({ at: atIL(y, h), day: y, i }));
  }
  return out;
}

export function effective(t, windows) {
  for (const w of windows) {
    if (t >= w.s && t < w.e) return ymdIL(t) === ymdIL(w.s) ? new Date(w.s.getTime() - 2 * H) : w.e;
  }
  return t;
}

// returns [{id, to, t, at}] for reminders due in (last, now]
export function due(alerts, windows, last, now, sent = {}) {
  const out = [];
  for (const r of alerts) {
    for (const o of occurrences(r, new Date(now - 3 * D), new Date(now + 3 * D))) {
      if (r.dd && r.dd.d === o.day && o.i < r.dd.c) continue; // already done today
      const e = effective(o.at, windows).getTime();
      const key = r.id.replace(/[.#$\[\]\/]/g, ',');
      if (e > last && e <= now && !(sent[key] >= e)) out.push({ id: r.id, key, to: r.to || 'both', t: r.t, at: e });
    }
  }
  return out;
}

export async function shabbatWindows(now) {
  const { HebrewCalendar, Location } = await import('@hebcal/core');
  const ev = HebrewCalendar.calendar({ start: new Date(now - 5 * D), end: new Date(now + 5 * D), candlelighting: true, location: Location.lookup('Tel Aviv'), il: true });
  const w = []; let open = null;
  for (const e of ev) {
    const d = e.getDesc(), t = e.eventTime;
    if (!t) continue;
    if (d === 'Candle lighting' && !open) open = { s: t };
    else if (d === 'Havdalah' && open) { open.e = t; w.push(open); open = null; }
  }
  return w;
}

async function main() {
  const { default: admin } = await import('firebase-admin');
  admin.initializeApp({
    credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SA)),
    databaseURL: 'https://pitzkit-af8e2-default-rtdb.europe-west1.firebasedatabase.app',
  });
  const db = admin.database(), now = Date.now();
  const [a, p, l, s] = await Promise.all(['h/alerts', 'h/push', 'h/meta/lastRun', 'h/sent'].map(x => db.ref(x).get()));
  const last = Math.max(+l.val() || now - 65 * 60e3, now - 6 * H);
  const list = due(JSON.parse(a.val() || '[]'), await shabbatWindows(now), last, now, s.val() || {});
  const push = p.val() || {}, ids = Object.keys(push);
  console.log(`${list.length} due, ${ids.length} phones`);
  const msgs = [], owners = [];
  for (const id of ids) {
    const mail = push[id].e;
    const lines = list.filter(x => x.to === 'both' || EMAIL[x.to] === mail).map(x => x.t);
    if (!lines.length) continue;
    msgs.push({ token: push[id].t, data: { title: 'פיצקית · תזכורת', body: lines.join('\n'), tag: 'pz' + now }, webpush: { headers: { TTL: '21600', Urgency: 'high' } } });
    owners.push(id);
  }
  if (msgs.length) {
    const res = await admin.messaging().sendEach(msgs);
    console.log(`sent ${res.successCount}, failed ${res.failureCount}`);
    await Promise.all(res.responses.map((r, i) =>
      !r.success && /not-registered|invalid-registration/.test(r.error?.code || '') ? db.ref('h/push/' + owners[i]).remove() : null));
  }
  const upd = { 'meta/lastRun': now };
  for (const x of list) upd['sent/' + x.key] = x.at;
  await db.ref('h').update(upd);
  await admin.app().delete();
}

if (process.env.FIREBASE_SA) main().catch(e => { console.error(e.message); process.exit(1); });
