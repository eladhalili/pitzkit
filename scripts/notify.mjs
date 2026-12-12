// Daily reminder: reads the alerts list the app keeps in the database and
// sends one morning notification to every phone that turned reminders on.
const TZ = 'Asia/Jerusalem';
const ymd = d => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const diff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);

export function buildLines(alerts, now = new Date()) {
  const today = ymd(now);
  const friday = new Date(today + 'T12:00:00Z').getUTCDay() === 5;
  const now0 = [], next = [], coupons = [];
  for (const a of alerts) {
    const left = diff(a.d, today);
    if (a.k === 'task') {
      if (left === 0) now0.push('היום: ' + a.t);
      else if (left === 1) next.push((friday ? 'מחר, שבת: ' : 'מחר: ') + a.t);
    } else if (a.k === 'cp') {
      // On Friday also cover what Saturday would have reported
      const hit = n => [30, 7, 1, 0].includes(n);
      if (!(hit(left) || (friday && hit(left - 1)))) continue;
      coupons.push(left === 0 ? a.t + ' פג היום' : left === 1 ? a.t + ' פג מחר' : `${a.t} פג בעוד ${left} ימים`);
    }
  }
  return [...now0, ...next, ...coupons];
}

async function main() {
  const { default: admin } = await import('firebase-admin');
  admin.initializeApp({
    credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SA)),
    databaseURL: 'https://pitzkit-af8e2-default-rtdb.europe-west1.firebasedatabase.app',
  });
  const db = admin.database();
  const [aSnap, pSnap] = await Promise.all([db.ref('h/alerts').get(), db.ref('h/push').get()]);
  const lines = buildLines(JSON.parse(aSnap.val() || '[]'));
  const push = pSnap.val() || {};
  const ids = Object.keys(push);
  console.log(`${lines.length} lines, ${ids.length} phones`);
  if (lines.length && ids.length) {
    const res = await admin.messaging().sendEachForMulticast({
      tokens: ids.map(i => push[i].t),
      data: { title: 'פיצקית', body: lines.join('\n') },
      webpush: { headers: { TTL: '43200', Urgency: 'normal' } },
    });
    console.log(`sent ${res.successCount}, failed ${res.failureCount}`);
    await Promise.all(res.responses.map((r, i) =>
      !r.success && /not-registered|invalid-registration/.test(r.error?.code || '') ? db.ref('h/push/' + ids[i]).remove() : null));
  }
  await admin.app().delete();
}

if (process.env.FIREBASE_SA) main().catch(e => { console.error(e.message); process.exit(1); });
