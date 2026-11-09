const crypto = require('crypto');
const { getFirestore } = require('firebase-admin/firestore');

const WINDOW_MS = 15 * 60 * 1000;
const LOCK_MS = 10 * 60 * 1000;

function keyFor(...parts) {
  return crypto.createHash('sha256').update(parts.join('|')).digest('hex');
}
function ref(key) {
  return getFirestore().collection('loginAttempts').doc(key);
}

async function checkLock(key) {
  const snap = await ref(key).get();
  const d = snap.exists ? snap.data() : null;
  return d && d.lockUntil > Date.now() ? Math.ceil((d.lockUntil - Date.now()) / 1000) : 0;
}

async function recordFail(key, max = 5) {
  const r = ref(key);
  await getFirestore().runTransaction(async t => {
    const s = await t.get(r);
    const now = Date.now();
    let d = s.exists ? s.data() : { fails: 0, first: now, lockUntil: 0 };
    if (now - d.first > WINDOW_MS) d = { fails: 0, first: now, lockUntil: 0 };
    d.fails += 1;
    if (d.fails >= max) d = { fails: 0, first: now, lockUntil: now + LOCK_MS };
    t.set(r, d);
  });
}

async function clearFails(key) {
  await ref(key).delete().catch(() => {});
}

module.exports = { keyFor, checkLock, recordFail, clearFails };