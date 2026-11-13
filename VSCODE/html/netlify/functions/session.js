'use strict';

const crypto = require('crypto');
const { initializeApp, getApps, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const { directory } = require('../../js/teacher-directory');

const MAX_SESSION_AGE_MS = 12 * 60 * 60 * 1000;
const ALLOWED_ORIGINS = ['http://localhost:5500', 'https://spensabcerdas.netlify.app'];

if (!getApps().length) {
  try {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY || '');
    initializeApp({ credential: cert(serviceAccount) });
  } catch { /* The handler returns a configuration error. */ }
}

function headersFor(event) {
  const origin = event.headers?.origin || event.headers?.Origin || '';
  const headers = {
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'Origin'
  };
  if (ALLOWED_ORIGINS.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

function reply(statusCode, headers, payload) {
  return { statusCode, headers, body: JSON.stringify(payload) };
}

function signSession(payload, secret) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(encoded).digest('hex');
  return `${encoded}.${signature}`;
}

function expectedUid(role, accountId) {
  const digest = crypto.createHash('sha256').update(accountId).digest('hex');
  return `aventra-${role}-${digest}`;
}

function classIdsForDuty() {
  return Array.from({ length: 3 }, (_, gradeIndex) =>
    [...'ABCDEFGHIJ'].map(letter => `${gradeIndex + 7}${letter}`)
  ).flat();
}

exports.handler = async event => {
  const headers = headersFor(event);
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers, body: '' };
  if (event.httpMethod !== 'POST') return reply(405, headers, { ok: false, error: 'Method tidak diizinkan.' });
  if (!getApps().length) return reply(503, headers, { ok: false, error: 'Firebase Admin belum terkonfigurasi.' });

  let body;
  try { body = JSON.parse(event.body || '{}'); }
  catch { return reply(400, headers, { ok: false, error: 'Permintaan tidak valid.' }); }

  const idToken = typeof body.idToken === 'string' ? body.idToken : '';
  const secret = process.env.SESSION_SECRET || '';
  if (!idToken || idToken.length > 8192) return reply(400, headers, { ok: false, error: 'Sesi Firebase tidak valid.' });
  if (!secret) return reply(503, headers, { ok: false, error: 'SESSION_SECRET belum dikonfigurasi di Netlify.' });

  try {
    const claims = await getAuth().verifyIdToken(idToken, true);
    const now = Date.now();
    if (!Number.isFinite(claims.auth_time) || now - claims.auth_time * 1000 > MAX_SESSION_AGE_MS) {
      return reply(401, headers, { ok: false, error: 'Sesi berakhir. Silakan masuk kembali.' });
    }

    const role = claims.role;
    const accountId = typeof claims.accountId === 'string' ? claims.accountId : '';
    if (!accountId || !['admin', 'student', 'guru'].includes(role)) {
      return reply(403, headers, { ok: false, error: 'Akun tidak memiliki akses aplikasi.' });
    }

    let name = '';
    let classId = null;
    let assignedClasses = [];
    let teacherId = null;
    let teacherType = null;
    let studentId = null;
    let isPrincipal = false;
    let canManageStudents = false;

    if (role === 'student') {
      studentId = typeof claims.studentId === 'string' ? claims.studentId : '';
      if (!studentId || accountId !== studentId || claims.uid !== expectedUid(role, accountId)) {
        return reply(403, headers, { ok: false, error: 'Akun murid tidak valid.' });
      }
      const snapshot = await getFirestore().collection('students').doc(studentId).get();
      const student = snapshot.exists ? snapshot.data() : null;
      if (!student || student.status !== 'active' || student.role !== 'student' ||
          typeof student.name !== 'string' || !/^[7-9][A-J]$/.test(String(student.classId || ''))) {
        return reply(403, headers, { ok: false, error: 'Akun murid tidak aktif.' });
      }
      name = student.name;
      classId = student.classId;
    } else if (role === 'guru') {
      teacherId = typeof claims.teacherId === 'string' ? claims.teacherId : '';
      teacherType = typeof claims.teacherType === 'string' ? claims.teacherType : '';
      const teacher = directory.find(item => item.id === teacherId);
      if (!teacher || accountId !== teacherId || claims.uid !== expectedUid('guru', accountId) ||
          !['piket', 'wali'].includes(teacherType) || !teacher.teacherTypes.includes(teacherType)) {
        return reply(403, headers, { ok: false, error: 'Akun guru tidak valid.' });
      }
      const snapshot = await getFirestore().collection('teachers').doc(teacherId).get();
      const record = snapshot.exists ? snapshot.data() : null;
      if (!record || record.status !== 'active') return reply(403, headers, { ok: false, error: 'Akun guru tidak aktif.' });
      name = teacher.name;
      assignedClasses = teacherType === 'piket' ? classIdsForDuty() : teacher.waliClasses;
      classId = teacherType === 'wali' ? (assignedClasses[0] || null) : null;
      canManageStudents = record.canManageStudents === true;
    } else {
      const adminId = accountId.startsWith('admin:') ? accountId.slice(6) : '';
      const admins = {
        wiarsayana: 'I Putu Wiarsayana, S.Pd.B., M.Pd.',
        dandi: 'I Kadek Dandi Bagus Permana',
        aksha: 'Putu Aksha Raka'
      };
      if (!admins[adminId] || claims.uid !== expectedUid('admin', accountId)) {
        return reply(403, headers, { ok: false, error: 'Akun Admin tidak valid.' });
      }
      name = admins[adminId];
      isPrincipal = adminId === 'wiarsayana';
    }

    const expiry = now + MAX_SESSION_AGE_MS;
    const sessionPayload = {
      accountId, firebaseUid: claims.uid, name, role, classId,
      assignedClasses, teacherId, teacherType, studentId,
      isPrincipal, canManageStudents, expiry
    };
    return reply(200, headers, {
      ok: true,
      token: signSession(sessionPayload, secret),
      firebaseUid: claims.uid,
      accountId, name, role, classId, assignedClasses, teacherId,
      teacherType, studentId, isPrincipal, canManageStudents, expiry
    });
  } catch (error) {
    console.error('[session] restore failed:', error);
    return reply(401, headers, { ok: false, error: 'Sesi tidak dapat dipulihkan. Silakan masuk kembali.' });
  }
};
