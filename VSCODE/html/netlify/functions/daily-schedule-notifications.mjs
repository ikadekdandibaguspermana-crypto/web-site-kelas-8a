import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { initializeApp, getApps, cert } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');

if (!getApps().length) {
  const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY || '{}');
  if (serviceAccount.project_id) initializeApp({ credential: cert(serviceAccount) });
}

const DAY_NAMES = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

async function sendForClass(db, classId, entries) {
  const subscriptions = await db.collection('pushSubscriptions').where('classId', '==', classId).get();
  const docs = subscriptions.docs.filter(doc => typeof doc.data().token === 'string');
  const tokens = docs.map(doc => doc.data().token);
  if (!tokens.length) return 0;

  const subjects = entries.map(entry => `${entry.waktu} ${entry.mapel}`).join(' · ').slice(0, 250);
  let delivered = 0;
  for (let start = 0; start < tokens.length; start += 500) {
    const chunk = tokens.slice(start, start + 500);
    const result = await getMessaging().sendEachForMulticast({
      tokens: chunk,
      data: {
        title: `Jadwal hari ini — kelas ${classId}`,
        body: subjects || 'Buka MySpensab untuk melihat jadwal pelajaran.',
        url: 'https://spensabcerdas.netlify.app/index.html#jadwal',
        type: 'daily-schedule',
        classId
      },
      webpush: { headers: { TTL: '21600' } }
    });
    delivered += result.successCount;
    const stale = [];
    result.responses.forEach((response, index) => {
      const code = response.error?.code || '';
      if (code.includes('registration-token-not-registered') || code.includes('invalid-registration-token')) {
        stale.push(docs[start + index].ref.delete());
      }
    });
    if (stale.length) await Promise.all(stale);
  }
  return delivered;
}

export default async () => {
  if (!getApps().length) {
    console.error('[daily-schedule-notifications] Firebase Admin credentials are not configured.');
    return new Response('Firebase Admin is not configured.', { status: 500 });
  }

  // Netlify schedules use UTC. 22:00 UTC is 06:00 the following day in Makassar.
  const localDate = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const dayName = DAY_NAMES[localDate.getUTCDay()];
  if (!['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'].includes(dayName)) {
    return new Response('No school-day schedule today.', { status: 200 });
  }

  const db = getFirestore();
  const schedules = await db.collection('jadwal').get();
  let sent = 0;
  for (const doc of schedules.docs) {
    if (!/^[7-9][A-J]$/.test(doc.id)) continue;
    const entries = Array.isArray(doc.data().days?.[dayName])
      ? doc.data().days[dayName].filter(entry => entry && typeof entry.mapel === 'string' && typeof entry.waktu === 'string')
      : [];
    if (!entries.length) continue;
    try {
      sent += await sendForClass(db, doc.id, entries);
    } catch (error) {
      console.error(`[daily-schedule-notifications] Kelas ${doc.id} gagal dikirimi notifikasi:`, error);
    }
  }
  return new Response(`Daily schedule notifications sent: ${sent}`, { status: 200 });
};

export const config = { schedule: '0 22 * * 0-4' };
