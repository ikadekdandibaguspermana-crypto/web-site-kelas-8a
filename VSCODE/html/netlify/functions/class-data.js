const { initializeApp, getApps, cert } = require('firebase-admin/app');
const { getFirestore, FieldValue, FieldPath } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
const { verifySession } = require('./_verify-session');
const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);
const STUDENT_NIS_SCRYPT = { N: 16384, r: 8, p: 1, keyLength: 64, maxmem: 64 * 1024 * 1024 };

const allowedOrigins = [
  'http://localhost:5500',
  'https://spensabcerdas.netlify.app'
];

function validClassId(value) {
  return /^[7-9][A-J]$/.test(String(value || ''));
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isWeekendDate(value) {
  return validDate(value) && [0, 6].includes(new Date(`${value}T00:00:00.000Z`).getUTCDay());
}

function isWithinSchoolClosure(date, closure) {
  return Boolean(closure?.active && validDate(closure.startDate) && validDate(closure.endDate) &&
    closure.startDate <= date && date <= closure.endDate);
}

function makassarDateTime() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date());
  return Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
}

async function getSchoolClosure(db) {
  const snapshot = await db.collection('settings').doc('attendanceClosure').get();
  if (!snapshot.exists) return null;
  const data = snapshot.data() || {};
  if (!data.active || !validDate(data.startDate) || !validDate(data.endDate)) return null;
  return { startDate: data.startDate, endDate: data.endDate, reason: typeof data.reason === 'string' ? data.reason : 'Libur sekolah' };
}

async function hashStudentNis(nis) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(nis, salt, STUDENT_NIS_SCRYPT.keyLength, STUDENT_NIS_SCRYPT);
  return `scrypt$${STUDENT_NIS_SCRYPT.N}$${STUDENT_NIS_SCRYPT.r}$${STUDENT_NIS_SCRYPT.p}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

async function mapWithConcurrency(items, limit, mapper) {
  const results = new Array(items.length);
  let nextIndex = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      results[index] = await mapper(items[index], index);
    }
  }));
  return results;
}

function pushTokenId(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function sendClassPush(db, classId, title, body, section, type) {
  const subscriptions = await db.collection('pushSubscriptions')
    .where('classId', '==', classId)
    .get();
  const docs = subscriptions.docs.filter(doc => typeof doc.data().token === 'string');
  if (!docs.length) return;

  const url = `https://spensabcerdas.netlify.app/index.html#${section}`;
  const messages = docs.map(doc => ({
    token: doc.data().token,
    data: { title, body, url, type, classId },
    webpush: { headers: { TTL: '86400' } }
  }));
  for (let start = 0; start < messages.length; start += 500) {
    const chunk = messages.slice(start, start + 500);
    const response = await getMessaging().sendEach(chunk);
    const stale = [];
    response.responses.forEach((result, index) => {
      const code = result.error?.code || '';
      if (code.includes('registration-token-not-registered') || code.includes('invalid-registration-token')) {
        stale.push(docs[start + index].ref.delete());
      }
    });
    if (stale.length) await Promise.all(stale);
  }
}

async function canManageStudents(db, session) {
  if (session.role === 'admin') return true;
  if (session.role !== 'guru') return false;
  const teacher = await db.collection('teachers').doc(session.accountId).get();
  return teacher.exists && teacher.data().status === 'active' && teacher.data().canManageStudents === true;
}

function headersFor(event) {
  const origin = event.headers?.origin || event.headers?.Origin || '';
  const headers = {
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    Vary: 'Origin'
  };
  if (allowedOrigins.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

if (!getApps().length) {
  try {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY || '');
    initializeApp({ credential: cert(serviceAccount) });
  } catch {
    // Keep module loading safe; the handler reports a configuration error.
  }
}

exports.handler = async event => {
  const headers = headersFor(event);
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers, body: '' };
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers, body: JSON.stringify({ ok: false, error: 'Method not allowed.' }) };
  }

  const session = verifySession(event.headers?.authorization || event.headers?.Authorization);
  if (!session) {
    return { statusCode: 401, headers, body: JSON.stringify({ ok: false, error: 'Sesi tidak valid atau sudah berakhir.' }) };
  }
  if (!getApps().length) {
    return { statusCode: 500, headers, body: JSON.stringify({ ok: false, error: 'Layanan data belum siap.' }) };
  }

  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Permintaan tidak valid.' }) };
  }

  const action = String(body.action || '');
  const requestedClassId = String(body.classId || '').trim();
  const classId = session.role === 'admin' || session.role === 'guru' ? requestedClassId : session.classId;
  const classScopedActions = new Set([
    'save-announcement', 'delete-announcement', 'save-agenda', 'save-schedule',
    'roster', 'initial-attendance', 'class-structure', 'save-class-structure', 'attendance',
    'save-attendance', 'attendance-month', 'reset-attendance',
    'list-student-management', 'create-student', 'delete-student', 'approve-student',
    'set-class-president', 'push-subscribe', 'school-closure',
    'save-school-closure', 'clear-school-closure'
  ]);
  const canManageClassContent = session.role === 'admin' || (
    session.role === 'guru' && session.teacherType === 'wali' &&
    Array.isArray(session.assignedClasses) && session.assignedClasses.includes(classId)
  );
  if (classScopedActions.has(action) && !validClassId(classId)) {
    return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Kelas aktif tidak ditemukan di sesi.' }) };
  }
  if (classScopedActions.has(action) && session.role === 'guru' && !session.assignedClasses.includes(classId)) {
    return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Kelas ini bukan kelas tugas Anda.' }) };
  }

  try {
    const db = getFirestore();

    if (action === 'initial-attendance') {
      if (!['admin', 'guru', 'student'].includes(session.role)) {
        return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Tidak diizinkan memuat data kelas.' }) };
      }
      const date = String(body.date || '');
      if (!validDate(date)) {
        return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Tanggal absensi tidak valid.' }) };
      }

      const [studentSnapshot, attendanceSnapshot, closure] = await Promise.all([
        db.collection('students').where('classId', '==', classId).limit(300).get(),
        db.collection('absensi').doc(`${classId}_${date}`).get(),
        getSchoolClosure(db)
      ]);
      const activeStudents = studentSnapshot.docs
        .map(doc => {
          const data = doc.data();
          return {
            id: doc.id,
            name: typeof data.name === 'string' ? data.name.trim() : '',
            attendanceNumber: Number.isInteger(data.attendanceNumber) ? data.attendanceNumber : null,
            active: data.status === 'active' && data.role === 'student'
          };
        })
        .filter(student => student.name && student.active)
        .sort((a, b) => (a.attendanceNumber ?? Number.MAX_SAFE_INTEGER) -
          (b.attendanceNumber ?? Number.MAX_SAFE_INTEGER) || a.name.localeCompare(b.name, 'id'));

      if (session.role === 'student' && !activeStudents.some(student =>
        student.id === session.accountId && student.name === session.name
      )) {
        return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Akun murid tidak aktif atau tidak sesuai kelas.' }) };
      }

      const students = session.role === 'student'
        ? activeStudents.filter(student => student.id === session.accountId)
        : activeStudents;
      const allStatuses = attendanceSnapshot.exists ? attendanceSnapshot.data() : {};
      const attendance = session.role === 'student'
        ? (Object.prototype.hasOwnProperty.call(allStatuses, session.name) ? { [session.name]: allStatuses[session.name] } : {})
        : allStatuses;

      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({
          ok: true,
          classId,
          students: students.map(({ id, name, attendanceNumber }) => ({ id, name, attendanceNumber })),
          date,
          attendance,
          closure
        })
      };
    }

    if (action === 'school-closure') {
      if (!['admin', 'guru', 'student'].includes(session.role)) return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Tidak diizinkan melihat kalender sekolah.' }) };
      const closure = await getSchoolClosure(db);
      const date = String(body.date || '');
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true, closure, closed: validDate(date) && isWithinSchoolClosure(date, closure) }) };
    }

    if (action === 'save-school-closure') {
      if (session.role !== 'admin') return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Hanya Admin yang dapat menetapkan hari libur.' }) };
      const startDate = String(body.startDate || '');
      const endDate = String(body.endDate || '');
      if (!validDate(startDate) || !validDate(endDate) || endDate < startDate ||
          (Date.parse(`${endDate}T00:00:00.000Z`) - Date.parse(`${startDate}T00:00:00.000Z`)) / 86400000 > 365) {
        return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Rentang libur tidak valid atau melebihi satu tahun.' }) };
      }
      const closure = { active: true, startDate, endDate, reason: 'Libur sekolah', updatedAt: Date.now(), updatedBy: session.accountId };
      await db.collection('settings').doc('attendanceClosure').set(closure);
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true, closure: { startDate, endDate, reason: closure.reason } }) };
    }

    if (action === 'clear-school-closure') {
      if (session.role !== 'admin') return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Hanya Admin yang dapat menghapus hari libur.' }) };
      await db.collection('settings').doc('attendanceClosure').set({ active: false, updatedAt: Date.now(), updatedBy: session.accountId }, { merge: true });
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true }) };
    }

    if (action === 'attendance') {
      if (!['admin', 'guru', 'student'].includes(session.role)) return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Tidak diizinkan membaca absensi.' }) };
      const date = String(body.date || '');
      if (!validDate(date)) return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Tanggal absensi tidak valid.' }) };
      if (session.role === 'student') {
        const profile = await db.collection('students').doc(session.accountId).get();
        if (!profile.exists || profile.data().status !== 'active' || profile.data().classId !== classId || profile.data().name !== session.name) {
          return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Akun murid tidak aktif atau tidak sesuai kelas.' }) };
        }
      }
      const [snapshot, closure] = await Promise.all([
        db.collection('absensi').doc(`${classId}_${date}`).get(),
        getSchoolClosure(db)
      ]);
      const allStatuses = snapshot.exists ? snapshot.data() : {};
      const attendance = session.role === 'student'
        ? (Object.prototype.hasOwnProperty.call(allStatuses, session.name) ? { [session.name]: allStatuses[session.name] } : {})
        : allStatuses;
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true, date, attendance, closure }) };
    }

    if (action === 'save-attendance') {
      if (!['admin', 'student'].includes(session.role)) {
        return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Guru hanya dapat melihat absensi.' }) };
      }
      const date = String(body.date || '');
      const studentName = typeof body.studentName === 'string' ? body.studentName.trim() : '';
      const status = String(body.status || '');
      const remove = body.remove === true;
      if (!validDate(date) || !studentName || studentName.length > 120 || (!remove && !['H', 'S', 'I', 'A'].includes(status))) {
        return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Data absensi tidak valid.' }) };
      }
      if (isWeekendDate(date)) {
        return { statusCode: 409, headers, body: JSON.stringify({ ok: false, error: 'Absensi ditutup setiap hari Sabtu dan Minggu.' }) };
      }
      const closure = await getSchoolClosure(db);
      if (isWithinSchoolClosure(date, closure)) {
        return { statusCode: 409, headers, body: JSON.stringify({ ok: false, error: `Absensi ditutup karena libur sekolah ${closure.startDate} sampai ${closure.endDate}.` }) };
      }
      let studentDoc;
      if (session.role === 'student') {
        const ownStudent = await db.collection('students').doc(session.accountId).get();
        if (ownStudent.exists && ownStudent.data().status === 'active' && ownStudent.data().role === 'student' && ownStudent.data().classId === classId && ownStudent.data().name === studentName) studentDoc = ownStudent;
      } else {
        const studentSnapshot = await db.collection('students').where('classId', '==', classId).where('name', '==', studentName).limit(2).get();
        studentDoc = studentSnapshot.docs.find(doc => doc.data().status === 'active' && doc.data().role === 'student');
      }
      if (!studentDoc) return { statusCode: 404, headers, body: JSON.stringify({ ok: false, error: 'Murid aktif tidak ditemukan di kelas ini.' }) };
      if (session.role === 'student' && (studentDoc.id !== session.accountId || studentName !== session.name)) {
        return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Murid hanya dapat mengubah absensinya sendiri.' }) };
      }
      if (session.role === 'student') {
        const local = makassarDateTime();
        const today = `${local.year}-${local.month}-${local.day}`;
        const minutesNow = Number(local.hour) * 60 + Number(local.minute);
        if (date !== today) {
          return { statusCode: 409, headers, body: JSON.stringify({ ok: false, error: 'Murid hanya dapat mengisi absensi untuk tanggal hari ini.' }) };
        }
        if (date === today && minutesNow < 6 * 60 + 30) {
          return { statusCode: 409, headers, body: JSON.stringify({ ok: false, error: 'Absensi dibuka pukul 06.30 WITA.' }) };
        }
        if (date === today && minutesNow >= 8 * 60 && !remove && !['S', 'I'].includes(status)) {
          return { statusCode: 409, headers, body: JSON.stringify({ ok: false, error: 'Tombol Hadir terkunci setelah pukul 08.00 WITA. Sakit dan Izin tetap dapat dikirim.' }) };
        }
        if (date === today && minutesNow >= 8 * 60 && remove) {
          const existing = await db.collection('absensi').doc(`${classId}_${date}`).get();
          const existingStatus = existing.exists ? existing.data()?.[studentName] : null;
          if (!['S', 'I'].includes(existingStatus)) {
            return { statusCode: 409, headers, body: JSON.stringify({ ok: false, error: 'Setelah pukul 08.00 WITA, hanya status Sakit dan Izin yang dapat diubah.' }) };
          }
        }
      }
      const patch = remove ? { [studentName]: FieldValue.delete() } : { [studentName]: status };
      const attendanceRef = db.collection('absensi').doc(`${classId}_${date}`);
      const liveStatusRef = db.collection('attendanceLive').doc(`${classId}_${date}_${studentDoc.id}`);
      const writeBatch = db.batch();
      writeBatch.set(attendanceRef, patch, { merge: true });
      if (remove) {
        writeBatch.delete(liveStatusRef);
      } else {
        writeBatch.set(liveStatusRef, {
          classId, date, studentId: studentDoc.id, studentName, status, updatedAtMs: Date.now()
        });
      }
      await writeBatch.commit();
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true }) };
    }

    if (action === 'attendance-month') {
      if (session.role !== 'admin') return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Hanya Admin yang dapat melihat rekap bulanan.' }) };
      const month = String(body.month || '');
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Bulan rekap tidak valid.' }) };
      const daysInMonth = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
      const snapshots = await Promise.all(Array.from({ length: daysInMonth }, (_, index) => {
        const day = String(index + 1).padStart(2, '0');
        return db.collection('absensi').doc(`${classId}_${month}-${day}`).get();
      }));
      const days = snapshots.filter(item => item.exists).map(item => ({ id: item.id, data: item.data() }));
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true, days }) };
    }

    if (action === 'attendance-recap') {
      if (!['admin', 'guru'].includes(session.role)) {
        return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Rekap hanya dapat dilihat oleh guru dan admin.' }) };
      }
      const scope = String(body.scope || 'class');
      const period = String(body.period || 'day');
      const selectedClass = String(body.selectedClass || '').trim().toUpperCase();
      const grade = String(body.grade || '');
      const classes = scope === 'grade'
        ? Array.from({ length: 10 }, (_, index) => `${grade}${String.fromCharCode(65 + index)}`)
        : [selectedClass];
      if (!['class', 'grade'].includes(scope) || (scope === 'class' && !validClassId(selectedClass)) || (scope === 'grade' && !['7', '8', '9'].includes(grade))) {
        return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Pilihan kelas atau angkatan tidak valid.' }) };
      }

      let fromDate = '';
      let toDate = '';
      let periodLabel = '';
      if (period === 'day') {
        fromDate = toDate = String(body.date || '');
        if (!validDate(fromDate)) return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Tanggal rekap tidak valid.' }) };
        periodLabel = fromDate;
      } else if (period === 'month') {
        const month = String(body.month || '');
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Bulan rekap tidak valid.' }) };
        fromDate = `${month}-01`;
        toDate = `${month}-${String(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()).padStart(2, '0')}`;
        periodLabel = month;
      } else if (period === 'semester') {
        const semester = String(body.semester || '');
        const match = semester.match(/^(\d{4})-([12])$/);
        if (!match) return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Semester rekap tidak valid.' }) };
        const [, year, term] = match;
        fromDate = term === '1' ? `${year}-01-01` : `${year}-07-01`;
        toDate = term === '1' ? `${year}-06-30` : `${year}-12-31`;
        periodLabel = `Semester ${term} ${year}`;
      } else {
        return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Periode rekap tidak valid.' }) };
      }

      const [studentSnapshot, attendanceSnapshots] = await Promise.all([
        db.collection('students').where('classId', 'in', classes).get(),
        Promise.all(classes.map(classKey => db.collection('absensi')
          .where(FieldPath.documentId(), '>=', `${classKey}_${fromDate}`)
          .where(FieldPath.documentId(), '<=', `${classKey}_${toDate}`)
          .get()))
      ]);
      const students = studentSnapshot.docs.map(doc => {
        const data = doc.data();
        return {
          name: typeof data.name === 'string' ? data.name : '',
          classId: data.classId,
          attendanceNumber: Number.isInteger(data.attendanceNumber) ? data.attendanceNumber : null,
          role: data.role,
          status: data.status
        };
      }).filter(student => student.name && classes.includes(student.classId) && student.role === 'student' && student.status === 'active')
        .sort((a, b) => a.classId.localeCompare(b.classId) ||
          (a.attendanceNumber ?? Number.MAX_SAFE_INTEGER) - (b.attendanceNumber ?? Number.MAX_SAFE_INTEGER) ||
          a.name.localeCompare(b.name, 'id'));

      const counts = new Map(students.map(student => [`${student.classId}|${student.name}`, { H: 0, S: 0, I: 0, A: 0 }]));
      let recordedDays = 0;
      const recordedDaysByClass = Object.fromEntries(classes.map(classKey => [classKey, 0]));
      attendanceSnapshots.flatMap(snapshot => snapshot.docs).forEach(doc => {
        recordedDays++;
        const classKey = doc.id.slice(0, doc.id.indexOf('_'));
        recordedDaysByClass[classKey] = (recordedDaysByClass[classKey] || 0) + 1;
        const attendance = doc.data();
        for (const [name, status] of Object.entries(attendance)) {
          const count = counts.get(`${classKey}|${name}`);
          if (count && Object.hasOwn(count, status)) count[status]++;
        }
      });
      return { statusCode: 200, headers, body: JSON.stringify({
        ok: true, scope, classes, fromDate, toDate, periodLabel, recordedDays, recordedDaysByClass,
        students: students.map(({ role, status, ...student }) => ({ ...student, ...counts.get(`${student.classId}|${student.name}`) }))
      }) };
    }

    if (action === 'reset-attendance') {
      if (session.role !== 'admin') return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Hanya Admin yang dapat mereset absensi.' }) };
      const date = String(body.date || '');
      if (!validDate(date)) return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Tanggal absensi tidak valid.' }) };
      const liveSnapshot = await db.collection('attendanceLive')
        .where('classId', '==', classId).where('date', '==', date).get();
      const resetBatch = db.batch();
      resetBatch.delete(db.collection('absensi').doc(`${classId}_${date}`));
      liveSnapshot.docs.forEach(doc => resetBatch.delete(doc.ref));
      await resetBatch.commit();
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true }) };
    }

    if (action === 'list-student-management') {
      if (!await canManageStudents(db, session) && !session.isPrincipal) return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Tidak memiliki izin mengelola data murid.' }) };
      const snapshot = await db.collection('students').where('classId', '==', classId).limit(300).get();
      const students = snapshot.docs.map(doc => {
        const data = doc.data();
        return { id: doc.id, name: typeof data.name === 'string' ? data.name : '', classId, status: data.status || 'pending_approval' };
      }).filter(student => student.name).sort((a, b) => a.name.localeCompare(b.name, 'id'));
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true, students }) };
    }

    if (action === 'create-student') {
      if (!await canManageStudents(db, session)) return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Izin tambah murid belum diberikan oleh Admin.' }) };
      const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
      const nis = typeof body.nis === 'string' ? body.nis.trim() : '';
      if (name.length < 2 || name.length > 120 || !/^\d{4,24}$/.test(nis)) return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Nama wajib diisi dan NIS harus berisi 4–24 angka.' }) };
      const existing = await db.collection('students').where('classId', '==', classId).where('name', '==', name).limit(1).get();
      if (!existing.empty) return { statusCode: 409, headers, body: JSON.stringify({ ok: false, error: 'Nama murid sudah tercatat di kelas ini.' }) };
      const studentRef = db.collection('students').doc();
      await studentRef.set({
        name, classId, role: 'student', status: 'pending_approval', nisHash: await hashStudentNis(nis),
        createdAt: FieldValue.serverTimestamp(), createdBy: session.accountId
      });
      return { statusCode: 201, headers, body: JSON.stringify({ ok: true, studentId: studentRef.id, status: 'pending_approval' }) };
    }

    if (action === 'bulk-update-attendance-numbers') {
      if (!session.isPrincipal) return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Pembaruan nomor absen hanya dapat dijalankan oleh Kepala Sekolah.' }) };
      if (!Array.isArray(body.rows) || body.rows.length < 1 || body.rows.length > 2000) {
        return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Kirim 1–2.000 data murid per pembaruan.' }) };
      }

      const rows = [];
      const errors = [];
      const seenNames = new Set();
      const seenNumbers = new Set();
      body.rows.forEach((item, index) => {
        const name = typeof item?.name === 'string' ? item.name.trim().replace(/\s+/g, ' ') : '';
        const studentClass = typeof item?.classId === 'string' ? item.classId.trim().toUpperCase() : '';
        const attendanceNumber = Number(item?.attendanceNumber);
        const normalizedName = name.normalize('NFKC').toLocaleLowerCase('id-ID');
        const nameKey = `${studentClass}|${normalizedName}`;
        const numberKey = `${studentClass}|${attendanceNumber}`;
        if (name.length < 2 || name.length > 120) errors.push(`Baris ${index + 1}: nama tidak valid.`);
        if (!validClassId(studentClass)) errors.push(`Baris ${index + 1}: kelas tidak valid.`);
        if (!Number.isInteger(attendanceNumber) || attendanceNumber < 1 || attendanceNumber > 99) {
          errors.push(`Baris ${index + 1}: nomor absen harus bilangan bulat 1–99.`);
        }
        if (seenNames.has(nameKey)) errors.push(`Baris ${index + 1}: nama dan kelas yang sama muncul lebih dari sekali.`);
        if (seenNumbers.has(numberKey)) errors.push(`Baris ${index + 1}: nomor absen ganda pada kelas ${studentClass}.`);
        seenNames.add(nameKey);
        seenNumbers.add(numberKey);
        rows.push({ name, classId: studentClass, attendanceNumber, key: nameKey });
      });
      if (errors.length) return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: errors.slice(0, 12).join(' '), errorCount: errors.length }) };

      const classes = [...new Set(rows.map(row => row.classId))];
      const snapshots = await Promise.all(classes.map(studentClass =>
        db.collection('students').where('classId', '==', studentClass).get()
      ));
      const studentsByKey = new Map();
      snapshots.forEach(snapshot => snapshot.docs.forEach(doc => {
        const data = doc.data();
        if (data.role !== 'student' || typeof data.name !== 'string') return;
        const key = `${data.classId}|${data.name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('id-ID')}`;
        const matches = studentsByKey.get(key) || [];
        matches.push(doc.ref);
        studentsByKey.set(key, matches);
      }));

      const matched = [];
      let notFound = 0;
      let ambiguous = 0;
      rows.forEach(row => {
        const matches = studentsByKey.get(row.key) || [];
        if (matches.length === 1) matched.push({ ref: matches[0], attendanceNumber: row.attendanceNumber });
        else if (matches.length === 0) notFound++;
        else ambiguous++;
      });

      for (let start = 0; start < matched.length; start += 400) {
        const batch = db.batch();
        matched.slice(start, start + 400).forEach(student => {
          batch.update(student.ref, {
            attendanceNumber: student.attendanceNumber,
            attendanceNumberUpdatedAt: FieldValue.serverTimestamp(),
            attendanceNumberUpdatedBy: session.accountId
          });
        });
        await batch.commit();
      }

      return { statusCode: 200, headers, body: JSON.stringify({ ok: true, updated: matched.length, notFound, ambiguous }) };
    }

    if (action === 'bulk-update-student-nis') {
      if (!session.isPrincipal) return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Pembaruan sandi NIS hanya dapat dijalankan oleh Kepala Sekolah.' }) };
      if (!Array.isArray(body.rows) || body.rows.length < 1 || body.rows.length > 75) {
        return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Kirim 1–75 data murid per bagian.' }) };
      }

      const rows = [];
      const errors = [];
      const seenNames = new Set();
      const seenNis = new Set();
      body.rows.forEach((item, index) => {
        const name = typeof item?.name === 'string' ? item.name.trim().replace(/\s+/g, ' ') : '';
        const nis = typeof item?.nis === 'string' ? item.nis.trim() : '';
        const studentClass = typeof item?.classId === 'string' ? item.classId.trim().toUpperCase() : '';
        const normalizedName = name.normalize('NFKC').toLocaleLowerCase('id-ID');
        const key = `${studentClass}|${normalizedName}`;
        if (name.length < 2 || name.length > 120) errors.push(`Baris ${index + 1}: nama tidak valid.`);
        if (!/^\d{4,24}$/.test(nis)) errors.push(`Baris ${index + 1}: NIS harus berupa 4–24 angka dan tersimpan sebagai teks.`);
        if (!validClassId(studentClass)) errors.push(`Baris ${index + 1}: kelas tidak valid.`);
        if (seenNames.has(key)) errors.push(`Baris ${index + 1}: nama dan kelas yang sama muncul lebih dari sekali.`);
        if (seenNis.has(nis)) errors.push(`Baris ${index + 1}: NIS yang sama muncul lebih dari sekali.`);
        seenNames.add(key);
        seenNis.add(nis);
        rows.push({ name, nis, classId: studentClass, key });
      });
      if (errors.length) return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: errors.slice(0, 12).join(' '), errorCount: errors.length }) };

      const classes = [...new Set(rows.map(row => row.classId))];
      const snapshots = await Promise.all(classes.map(studentClass =>
        db.collection('students').where('classId', '==', studentClass).get()
      ));
      const studentsByKey = new Map();
      snapshots.forEach(snapshot => snapshot.docs.forEach(doc => {
        const data = doc.data();
        if (data.role !== 'student' || typeof data.name !== 'string') return;
        const key = `${data.classId}|${data.name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('id-ID')}`;
        const matches = studentsByKey.get(key) || [];
        matches.push(doc);
        studentsByKey.set(key, matches);
      }));

      const matched = [];
      let notFound = 0;
      let ambiguous = 0;
      rows.forEach(row => {
        const matches = studentsByKey.get(row.key) || [];
        if (matches.length === 1) matched.push({ ...row, ref: matches[0].ref });
        else if (matches.length === 0) notFound++;
        else ambiguous++;
      });

      const prepared = await mapWithConcurrency(matched, 4, async row => ({
        ref: row.ref,
        nisHash: await hashStudentNis(row.nis)
      }));
      for (let start = 0; start < prepared.length; start += 400) {
        const batch = db.batch();
        prepared.slice(start, start + 400).forEach(row => {
          batch.update(row.ref, {
            nisHash: row.nisHash,
            pinHash: FieldValue.delete(),
            passwordUpdatedAt: FieldValue.serverTimestamp(),
            passwordUpdatedBy: session.accountId
          });
        });
        await batch.commit();
      }

      return { statusCode: 200, headers, body: JSON.stringify({ ok: true, updated: prepared.length, notFound, ambiguous }) };
    }

    if (action === 'bulk-create-students') {
      if (!await canManageStudents(db, session)) return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Izin tambah murid belum diberikan oleh Admin.' }) };
      if (!Array.isArray(body.rows) || body.rows.length < 1 || body.rows.length > 300) {
        return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'File harus berisi 1–300 murid per impor.' }) };
      }
      const rows = [];
      const errors = [];
      const seen = new Set();
      body.rows.forEach((item, index) => {
        const line = index + 2;
        const name = typeof item?.name === 'string' ? item.name.trim().replace(/\s+/g, ' ') : '';
        const nis = typeof item?.nis === 'string' ? item.nis.trim() : '';
        const studentClass = typeof item?.classId === 'string' ? item.classId.trim().toUpperCase() : '';
        if (name.length < 2 || name.length > 120) errors.push(`Baris ${line}: nama harus 2–120 karakter.`);
        if (!/^\d{4,24}$/.test(nis)) errors.push(`Baris ${line}: NIS harus 4–24 angka.`);
        if (!validClassId(studentClass)) errors.push(`Baris ${line}: kelas tidak valid.`);
        if (session.role === 'guru' && (!Array.isArray(session.assignedClasses) || !session.assignedClasses.includes(studentClass))) {
          errors.push(`Baris ${line}: guru tidak ditugaskan di kelas ${studentClass || 'tersebut'}.`);
        }
        const key = `${studentClass}|${name.normalize('NFKC').toLocaleLowerCase('id-ID')}`;
        if (seen.has(key)) errors.push(`Baris ${line}: nama yang sama berulang di kelas tersebut.`);
        seen.add(key);
        rows.push({ name, nis, classId: studentClass, key, line });
      });
      if (errors.length) return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: errors.slice(0, 15).join(' '), errorCount: errors.length }) };

      const classes = [...new Set(rows.map(row => row.classId))];
      const existingSnapshots = await Promise.all(classes.map(studentClass =>
        db.collection('students').where('classId', '==', studentClass).get()
      ));
      const existingNames = new Set();
      existingSnapshots.forEach(snapshot => snapshot.docs.forEach(doc => {
        const data = doc.data();
        if (typeof data.name === 'string') {
          existingNames.add(`${data.classId}|${data.name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('id-ID')}`);
        }
      }));
      const duplicates = rows.filter(row => existingNames.has(row.key));
      if (duplicates.length) {
        return { statusCode: 409, headers, body: JSON.stringify({
          ok: false,
          error: `Ada ${duplicates.length} nama yang sudah terdaftar. Tidak ada data dari file ini yang disimpan. Periksa baris: ${duplicates.slice(0, 15).map(row => row.line).join(', ')}${duplicates.length > 15 ? ', …' : ''}.`
        }) };
      }

      const prepared = await Promise.all(rows.map(async row => ({
        ...row,
        nisHash: await hashStudentNis(row.nis)
      })));
      const batch = db.batch();
      const classCounts = {};
      prepared.forEach(row => {
        const studentRef = db.collection('students').doc();
        batch.set(studentRef, {
          name: row.name,
          classId: row.classId,
          role: 'student',
          status: 'pending_approval',
          nisHash: row.nisHash,
          createdAt: FieldValue.serverTimestamp(),
          createdBy: session.accountId
        });
        classCounts[row.classId] = (classCounts[row.classId] || 0) + 1;
      });
      await batch.commit();
      return { statusCode: 201, headers, body: JSON.stringify({ ok: true, created: prepared.length, classCounts, status: 'pending_approval' }) };
    }
    if (action === 'delete-student') {
      if (!await canManageStudents(db, session)) return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Izin menghapus data murid belum diberikan oleh Admin.' }) };
      const studentId = String(body.studentId || '').trim();
      if (!studentId || studentId.includes('/')) return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'ID murid tidak valid.' }) };
      const studentRef = db.collection('students').doc(studentId);
      const student = await studentRef.get();
      if (!student.exists || student.data().classId !== classId) return { statusCode: 404, headers, body: JSON.stringify({ ok: false, error: 'Murid tidak ditemukan di kelas ini.' }) };
      await studentRef.update({ status: 'inactive', deletedAt: FieldValue.serverTimestamp(), deletedBy: session.accountId });
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true }) };
    }

    if (action === 'approve-student') {
      if (!session.isPrincipal) return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Persetujuan akhir hanya dapat diberikan Kepala Sekolah.' }) };
      const studentId = String(body.studentId || '').trim();
      if (!studentId || studentId.includes('/')) return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'ID murid tidak valid.' }) };
      const studentRef = db.collection('students').doc(studentId);
      const student = await studentRef.get();
      if (!student.exists || student.data().classId !== classId || student.data().status !== 'pending_approval') {
        return { statusCode: 409, headers, body: JSON.stringify({ ok: false, error: 'Pengajuan murid tidak ditemukan atau sudah diproses.' }) };
      }
      await studentRef.update({ status: 'active', approvedAt: FieldValue.serverTimestamp(), approvedBy: session.accountId });
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true }) };
    }

    if (body.action === 'class-structure') {
      if (session.role !== 'admin' && session.role !== 'guru' && session.classId !== classId) {
        return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Tidak diizinkan melihat struktur kelas ini.' }) };
      }
      if (session.role === 'guru' && !session.assignedClasses.includes(classId)) {
        return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Kelas ini bukan kelas tugas Anda.' }) };
      }
      const snapshot = await db.collection('classStructure').doc(classId).get();
      const data = snapshot.exists ? snapshot.data() : {};
      const teacherName = typeof data.teacherName === 'string' ? data.teacherName : '';
      const officers = Array.isArray(data.officers) ? data.officers
        .filter(item => item && typeof item.name === 'string' && typeof item.role === 'string')
        .map(item => ({ name: item.name, role: item.role, ...(typeof item.studentId === 'string' ? { studentId: item.studentId } : {}) })) : [];
      const presidentId = typeof data.presidentId === 'string' ? data.presidentId :
        officers.find(item => /ketua kelas/i.test(item.role))?.studentId || '';
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true, classId, structure: { teacherName, officers, presidentId } }) };
    }

    if (body.action === 'set-class-president') {
      if (!canManageClassContent) {
        return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Hanya guru kelas atau Admin yang dapat memilih ketua kelas.' }) };
      }
      const studentId = String(body.studentId || '').trim();
      if (!studentId || studentId.includes('/')) {
        return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Pilih murid yang valid.' }) };
      }
      const studentRef = db.collection('students').doc(studentId);
      const student = await studentRef.get();
      if (!student.exists || student.data().status !== 'active' || student.data().role !== 'student' || student.data().classId !== classId) {
        return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Murid harus aktif dan berasal dari kelas ini.' }) };
      }
      const structureRef = db.collection('classStructure').doc(classId);
      const structureSnapshot = await structureRef.get();
      const data = structureSnapshot.exists ? structureSnapshot.data() : {};
      const officers = Array.isArray(data.officers) ? data.officers.filter(item => item && !/ketua kelas/i.test(String(item.role || ''))) : [];
      officers.push({ studentId, name: student.data().name, role: 'Ketua Kelas' });
      await structureRef.set({
        classId,
        teacherName: typeof data.teacherName === 'string' ? data.teacherName : '',
        officers,
        presidentId: studentId,
        updatedAt: Date.now(),
        updatedBy: session.accountId
      }, { merge: true });
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true }) };
    }

    if (body.action === 'push-subscribe') {
      if (!['admin', 'guru', 'student'].includes(session.role)) {
        return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Akun ini tidak dapat berlangganan notifikasi kelas.' }) };
      }
      const token = String(body.token || '').trim();
      if (token.length < 40 || token.length > 4096) {
        return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Token notifikasi tidak valid.' }) };
      }
      const subscriptionId = pushTokenId(token);
      await db.collection('pushSubscriptions').doc(subscriptionId).set({
        token,
        classId,
        uid: session.accountId,
        role: session.role,
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true }) };
    }

    if (body.action === 'push-unsubscribe') {
      const token = String(body.token || '').trim();
      if (token.length < 40 || token.length > 4096) {
        return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Token notifikasi tidak valid.' }) };
      }
      const subscriptionRef = db.collection('pushSubscriptions').doc(pushTokenId(token));
      const subscription = await subscriptionRef.get();
      if (subscription.exists && subscription.data().uid === session.accountId) await subscriptionRef.delete();
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true }) };
    }

    if (body.action === 'save-class-structure') {
      if (session.role !== 'admin') {
        return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Hanya Admin yang dapat mengubah struktur kelas.' }) };
      }
      const teacherName = typeof body.teacherName === 'string' ? body.teacherName.trim() : '';
      const officers = body.officers;
      if (teacherName.length > 120 || !Array.isArray(officers) || officers.length > 20 ||
          officers.some(item => !item || typeof item.name !== 'string' || typeof item.role !== 'string' ||
            !item.name.trim() || !item.role.trim() || item.name.trim().length > 120 || item.role.trim().length > 60)) {
        return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Data wali kelas atau daftar pengurus tidak valid. Maksimal 20 pengurus.' }) };
      }
      await db.collection('classStructure').doc(classId).set({
        classId,
        teacherName,
        officers: officers.map(item => ({ name: item.name.trim(), role: item.role.trim() })),
        updatedAt: Date.now(),
        updatedBy: session.accountId
      });
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true }) };
    }

    if (body.action === 'save-announcement') {
      if (!canManageClassContent) {
        return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Hanya Admin atau guru wali kelas ini yang dapat menerbitkan pengumuman.' }) };
      }
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!text || text.length > 2000) {
        return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Isi pengumuman wajib diisi dan maksimal 2.000 karakter.' }) };
      }
      const createdAtMs = Date.now();
      await db.collection('pengumuman').add({
        classId, text, authorName: session.name,
        createdAt: FieldValue.serverTimestamp(), createdAtMs
      });
      try { await sendClassPush(db, classId, `Pengumuman kelas ${classId}`, text.slice(0, 140), 'pengumuman', 'announcement'); }
      catch (error) { console.error('[push] pengumuman gagal dikirim:', error); }
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true }) };
    }

    if (body.action === 'delete-announcement') {
      if (session.role !== 'admin') {
        return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Hanya Admin yang dapat menghapus pengumuman.' }) };
      }
      const announcementId = typeof body.announcementId === 'string'
        ? body.announcementId.trim()
        : '';
      if (!announcementId || announcementId.length > 150 || announcementId.includes('/')) {
        return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'ID pengumuman tidak valid.' }) };
      }
      const announcementRef = db.collection('pengumuman').doc(announcementId);
      const announcement = await announcementRef.get();
      if (!announcement.exists || announcement.data()?.classId !== classId) {
        return { statusCode: 404, headers, body: JSON.stringify({ ok: false, error: 'Pengumuman tidak ditemukan di kelas yang sedang dipilih.' }) };
      }
      await announcementRef.delete();
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true }) };
    }

    if (body.action === 'save-agenda') {
      if (session.role !== 'admin') {
        return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Hanya Admin yang dapat menambahkan agenda.' }) };
      }
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const note = typeof body.note === 'string' ? body.note.trim() : '';
      const date = typeof body.date === 'string' ? body.date : '';
      const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(date)
        ? new Date(`${date}T00:00:00.000Z`)
        : null;
      if (!title || title.length > 150 || note.length > 2000 ||
          !parsedDate || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
        return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Judul, tanggal, atau catatan agenda tidak valid.' }) };
      }
      await db.collection('agenda').add({
        classId, title, date, note, createdAt: FieldValue.serverTimestamp(), createdAtMs: Date.now()
      });
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true }) };
    }

    if (body.action === 'save-schedule') {
      if (!canManageClassContent) {
        return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Hanya Admin atau guru wali kelas ini yang dapat mengubah jadwal.' }) };
      }
      const allowedDays = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
      if (!body.days || typeof body.days !== 'object' || Array.isArray(body.days) ||
          Object.keys(body.days).some(day => !allowedDays.includes(day))) {
        return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Format jadwal tidak valid.' }) };
      }
      const days = {};
      for (const day of allowedDays) {
        const entries = body.days[day] || [];
        if (!Array.isArray(entries) || entries.length > 15 || entries.some(entry =>
          !entry || typeof entry.waktu !== 'string' || !/^\d{1,2}:\d{2}$/.test(entry.waktu) ||
          typeof entry.mapel !== 'string' || !entry.mapel.trim() || entry.mapel.length > 100
        )) {
          return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: `Isi jadwal hari ${day} tidak valid.` }) };
        }
        days[day] = entries.map(entry => ({ waktu: entry.waktu, mapel: entry.mapel.trim() }));
      }
      await db.collection('jadwal').doc(classId).set({
        classId, days, updatedAt: Date.now(), updatedBy: session.accountId
      });
      try { await sendClassPush(db, classId, `Jadwal kelas ${classId} diperbarui`, 'Lihat jadwal pelajaran terbaru di MySpensab.', 'jadwal', 'schedule-update'); }
      catch (error) { console.error('[push] jadwal gagal dikirim:', error); }
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true }) };
    }

    if (body.action === 'roster') {
      if (session.role !== 'admin' && session.role !== 'guru' && session.classId !== classId) {
        return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Tidak diizinkan melihat daftar kelas ini.' }) };
      }
      if (session.role === 'guru' && !session.assignedClasses.includes(classId)) {
        return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Kelas ini bukan kelas tugas Anda.' }) };
      }

      const snapshot = await db.collection('students')
        .where('classId', '==', classId)
        .limit(300)
        .get();
      const students = snapshot.docs
        .map(doc => {
          const data = doc.data();
          return {
            id: doc.id,
            name: typeof data.name === 'string' ? data.name.trim() : '',
            attendanceNumber: Number.isInteger(data.attendanceNumber) ? data.attendanceNumber : null,
            active: data.status === 'active' && data.role === 'student'
          };
        })
        .filter(student => student.name && student.active)
        .filter(student => session.role !== 'student' || student.id === session.accountId)
        .map(({ id, name, attendanceNumber }) => ({ id, name, attendanceNumber }))
        .sort((a, b) => (a.attendanceNumber ?? Number.MAX_SAFE_INTEGER) -
          (b.attendanceNumber ?? Number.MAX_SAFE_INTEGER) || a.name.localeCompare(b.name, 'id'));

      return { statusCode: 200, headers, body: JSON.stringify({ ok: true, classId, students }) };
    }

    if (body.action === 'locations') {
      if (session.role !== 'admin') {
        return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Hanya Admin yang dapat melihat lokasi aktif.' }) };
      }
      const locationScope = requestedClassId || 'ALL';
      if (locationScope !== 'ALL' && !/^[7-9][A-J]$/.test(locationScope)) {
        return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Filter kelas lokasi tidak valid.' }) };
      }
      const cutoff = Date.now() - 10 * 60 * 1000;
      let query = db.collection('liveLocationPrivate');
      if (locationScope === 'ALL') query = query.where('updatedAt', '>=', cutoff);
      else query = query.where('classId', '==', locationScope);
      const resultLimit = locationScope === 'ALL' ? 1001 : 301;
      const snapshot = await query.limit(resultLimit).get();
      const truncated = snapshot.docs.length >= resultLimit;
      const locations = snapshot.docs
        .map(doc => {
          const data = doc.data();
          return {
            name: typeof data.name === 'string' ? data.name : 'Murid',
            classId: typeof data.classId === 'string' ? data.classId : '',
            lat: Number(data.lat),
            lng: Number(data.lng),
            dist: Number(data.dist),
            acc: Number(data.acc),
            updatedAt: Number(data.updatedAt)
          };
        })
        .filter(item => Number.isFinite(item.lat) && Number.isFinite(item.lng) &&
          item.lat >= -90 && item.lat <= 90 && item.lng >= -180 && item.lng <= 180 &&
          Number.isFinite(item.dist) && item.dist >= 0 &&
          Number.isFinite(item.acc) && item.acc >= 0 &&
          Number.isFinite(item.updatedAt) && item.updatedAt >= cutoff &&
          (locationScope === 'ALL' || item.classId === locationScope))
        .sort((a, b) => b.updatedAt - a.updatedAt);
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true, classId: locationScope, locations, truncated }) };
    }

    if (body.action === 'geofence') {
      const keys = ['west', 'east'];
      const snapshots = await Promise.all(keys.map(key => db.collection('geofenceConfig').doc(key).get()));
      const geofences = {};
      snapshots.forEach((snapshot, index) => {
        const data = snapshot.exists ? snapshot.data() : null;
        if (data && Number.isFinite(Number(data.lat)) && Number.isFinite(Number(data.lng))) {
          geofences[keys[index]] = { lat: Number(data.lat), lng: Number(data.lng), radius: Number(data.radius) || 120, minutes: Number(data.minutes) || 3 };
        }
      });
      const legacy = await db.collection('geofenceConfig').doc('school').get();
      const oldData = legacy.exists ? legacy.data() : null;
      if (oldData && Number.isFinite(Number(oldData.lat)) && Number.isFinite(Number(oldData.lng))) {
        const oldFence = { lat: Number(oldData.lat), lng: Number(oldData.lng), radius: Number(oldData.radius) || 120, minutes: Number(oldData.minutes) || 3 };
        if (!geofences.west) geofences.west = oldFence;
        if (!geofences.east) geofences.east = oldFence;
      }
      const assigned = session.accountId === 'admin:dandi' ? 'east' : session.accountId === 'admin:aksha' ? 'west' : String(body.building || 'west');
      const visibleGeofences = session.role === 'student' || session.accountId === 'admin:wiarsayana'
        ? geofences
        : (geofences[assigned] ? { [assigned]: geofences[assigned] } : {});
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true, geofence: session.role === 'student' ? null : (geofences[assigned] || null), geofences: visibleGeofences }) };
    }

    if (body.action === 'save-geofence') {
      if (session.role !== 'admin') return { statusCode: 403, headers, body: JSON.stringify({ ok: false, error: 'Hanya Admin yang dapat mengubah lokasi sekolah.' }) };
      const allowedBuilding = session.accountId === 'admin:dandi' ? 'east' : session.accountId === 'admin:aksha' ? 'west' : null;
      const building = allowedBuilding || (body.building === 'east' ? 'east' : 'west');
      const lat = Number(body.lat);
      const lng = Number(body.lng);
      const radius = Number(body.radius);
      const minutes = Number(body.minutes);
      if (!Number.isFinite(lat) || lat < -90 || lat > 90 ||
          !Number.isFinite(lng) || lng < -180 || lng > 180 ||
          !Number.isInteger(radius) || radius < 20 || radius > 1000 ||
          !Number.isInteger(minutes) || minutes < 1 || minutes > 30) {
        return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Koordinat, radius, atau waktu di luar batas yang diizinkan.' }) };
      }
      await db.collection('geofenceConfig').doc(building).set({
        building, lat, lng, radius, minutes, updatedAt: Date.now(), updatedBy: session.accountId
      });
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true, building }) };
    }

    return { statusCode: 400, headers, body: JSON.stringify({ ok: false, error: 'Jenis data tidak dikenal.' }) };
  } catch (error) {
    console.error('[class-data]', error);
    return { statusCode: 500, headers, body: JSON.stringify({ ok: false, error: 'Gagal mengambil data kelas.' }) };
  }
};
