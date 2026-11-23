const firebaseConfig = {
  apiKey: "AIzaSyAruYX883CuAYkes1Uq-eYt7ZgpWR0iUG4",
  authDomain: "ombak-nusantara.firebaseapp.com",
  projectId: "ombak-nusantara",
  storageBucket: "ombak-nusantara.firebasestorage.app",
  messagingSenderId: "874381163137",
  appId: "1:874381163137:web:c73d64a041fbab2b7c2b80",
  measurementId: "G-33TLT4ZE17"
};

if (!firebase.apps.length) {
  firebase.initializeApp(firebaseConfig);
}
const db = firebase.firestore();

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

let geofenceSettings = null;
let availableGeofences = {};
let geofenceSettingsUnsubscribe = null;
let classInfoUnsubscribers = [];
let classStructureRequestSequence = 0;
let currentClassStructure = { teacherName: '', officers: [] };

function stopClassInfoListeners() {
  classInfoUnsubscribers.forEach(unsubscribe => {
    try { unsubscribe(); } catch {}
  });
  classInfoUnsubscribers = [];
}

function showClassInfoState(elementId, message) {
  const element = document.getElementById(elementId);
  if (!element) return;
  element.replaceChildren();
  const note = document.createElement('p');
  note.className = 'list-empty';
  note.textContent = message;
  element.appendChild(note);
}

function formatClassInfoDate(value) {
  let date = null;
  if (value && typeof value.toDate === 'function') date = value.toDate();
  else if (Number.isFinite(Number(value))) date = new Date(Number(value));
  else if (typeof value === 'string' && value) date = new Date(value);
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
    : '';
}

function renderClassAnnouncements(docs, classId) {
  const list = document.getElementById('pengumumanList');
  const empty = document.getElementById('pengumumanEmpty');
  if (!list || !empty) return;
  list.replaceChildren();
  const items = docs.map(doc => ({ id: doc.id, ...doc.data() }))
    .filter(item => item.classId === classId &&
      typeof (item.text || item.message || item.title) === 'string')
    .sort((a, b) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0));
  empty.textContent = `Belum ada pengumuman untuk kelas ${classId}.`;
  empty.style.display = items.length ? 'none' : 'block';
  items.forEach(item => {
    const card = document.createElement('article');
    card.className = 'pengumuman-item in';
    const dot = document.createElement('span');
    dot.className = 'pu-dot';
    const body = document.createElement('div');
    body.className = 'pu-body';
    const text = document.createElement('p');
    text.className = 'pu-text';
    text.textContent = item.text || item.message || item.title;
    body.appendChild(text);
    const metaText = [item.authorName || item.author, formatClassInfoDate(item.createdAtMs || item.createdAt)]
      .filter(Boolean).join(' · ');
    if (metaText) {
      const meta = document.createElement('p');
      meta.className = 'pu-meta';
      meta.textContent = metaText;
      body.appendChild(meta);
    }
    if (currentSessionInfo().role === 'admin') {
      const deleteButton = document.createElement('button');
      deleteButton.type = 'button';
      deleteButton.className = 'pu-del';
      deleteButton.textContent = 'Hapus';
      deleteButton.setAttribute('aria-label', `Hapus pengumuman kelas ${classId}`);
      deleteButton.addEventListener('click', async () => {
        if (!window.confirm(`Hapus pengumuman ini dari kelas ${classId}? Tindakan ini tidak dapat dibatalkan.`)) return;
        deleteButton.disabled = true;
        try {
          await sendClassInfoAction('delete-announcement', { announcementId: item.id });
        } catch (error) {
          window.alert(error.message || 'Pengumuman gagal dihapus.');
          deleteButton.disabled = false;
        }
      });
      body.appendChild(deleteButton);
    }
    card.append(dot, body);
    list.appendChild(card);
  });
}

function renderClassAgenda(docs, classId) {
  const list = document.getElementById('agendaList');
  const empty = document.getElementById('agendaEmpty');
  if (!list || !empty) return;
  list.replaceChildren();
  const today = todayStr();
  const items = docs.map(doc => ({ id: doc.id, ...doc.data() }))
    .filter(item => item.classId === classId && typeof item.title === 'string' && item.date)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  empty.textContent = `Belum ada agenda untuk kelas ${classId}.`;
  empty.style.display = items.length ? 'none' : 'block';
  items.forEach(item => {
    const card = document.createElement('article');
    card.className = `agenda-item in${String(item.date) < today ? ' past' : ''}`;
    const dateBox = document.createElement('div');
    dateBox.className = 'agenda-date';
    const date = new Date(`${item.date}T00:00:00`);
    const day = document.createElement('span');
    day.className = 'ag-day';
    day.textContent = Number.isNaN(date.getTime()) ? '—' : String(date.getDate());
    const month = document.createElement('span');
    month.textContent = Number.isNaN(date.getTime()) ? String(item.date) : date.toLocaleDateString('id-ID', { month: 'short', year: 'numeric' });
    dateBox.append(day, month);
    const body = document.createElement('div');
    body.className = 'agenda-body';
    const title = document.createElement('h4');
    title.textContent = item.title;
    body.appendChild(title);
    if (item.note) {
      const note = document.createElement('p');
      note.textContent = String(item.note);
      body.appendChild(note);
    }
    card.append(dateBox, body);
    list.appendChild(card);
  });
}

function renderClassSchedule(snapshot, classId) {
  const grid = document.getElementById('jadwalGrid');
  const subtitle = document.getElementById('jadwalSubText');
  if (!grid) return;
  grid.replaceChildren();
  const data = snapshot.exists ? snapshot.data() : null;
  if (subtitle) subtitle.textContent = `Jadwal khusus kelas ${classId}.`;
  const days = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'];
  const storedSource = data && (data.classId === classId || snapshot.id === classId)
    ? (data.days && typeof data.days === 'object' ? data.days : data)
    : null;
  const scheduleSession = currentSessionInfo();
  const canEditSchedule = scheduleSession.role === 'admin' ||
    (scheduleSession.role === 'guru' && scheduleSession.teacherType === 'wali' &&
     Array.isArray(scheduleSession.assignedClasses) && scheduleSession.assignedClasses.includes(classId));
  if (!storedSource && !canEditSchedule) {
    showClassInfoState('jadwalGrid', `Jadwal kelas ${classId} belum diisi di Firestore.`);
    return;
  }
  const source = storedSource || {};
  days.forEach(dayName => {
    const card = document.createElement('article');
    card.className = 'jadwal-day in';
    const heading = document.createElement('h4');
    heading.textContent = dayName;
    card.appendChild(heading);
      const entries = Array.isArray(source[dayName])
        ? source[dayName].filter(entry => entry && typeof entry === 'object')
        : [];
    if (!entries.length) {
      const noItems = document.createElement('p');
      noItems.className = 'jadwal-empty-day';
      noItems.textContent = 'Belum ada pelajaran';
      card.appendChild(noItems);
    } else {
      entries.forEach(entry => {
        const row = document.createElement('div');
        row.className = 'jadwal-entry';
        const time = document.createElement('span');
        time.className = 'je-time';
        time.textContent = String(entry.waktu || entry.time || '');
        const subject = document.createElement('span');
        subject.className = 'je-subject';
        subject.textContent = String(entry.mapel || entry.subject || '');
        row.append(time, subject);
        card.appendChild(row);
      });
    }
    if (canEditSchedule) {
      const addRow = document.createElement('div');
      addRow.className = 'jadwal-add-row';
      const timeInput = document.createElement('input');
      timeInput.type = 'time';
      timeInput.className = 'je-time-input';
      timeInput.setAttribute('aria-label', `Jam pelajaran ${dayName}`);
      const subjectInput = document.createElement('input');
      subjectInput.type = 'text';
      subjectInput.className = 'je-subject-input';
      subjectInput.maxLength = 100;
      subjectInput.placeholder = 'Mata pelajaran';
      subjectInput.setAttribute('aria-label', `Mata pelajaran ${dayName}`);
      const addButton = document.createElement('button');
      addButton.type = 'button';
      addButton.className = 'jadwal-add-btn';
      addButton.textContent = 'Tambah';
      addButton.addEventListener('click', async () => {
        const waktu = timeInput.value;
        const mapel = subjectInput.value.trim();
        if (!waktu || !mapel) {
          subjectInput.focus();
          return;
        }
        const nextDays = Object.fromEntries(days.map(name => [
          name,
          Array.isArray(source[name]) ? source[name].filter(entry => entry && typeof entry === 'object').map(entry => ({
            waktu: String(entry.waktu || entry.time || ''),
            mapel: String(entry.mapel || entry.subject || '')
          })) : []
        ]));
        nextDays[dayName].push({ waktu, mapel });
        nextDays[dayName].sort((a, b) => a.waktu.localeCompare(b.waktu));
        addButton.disabled = true;
        try {
          await sendClassInfoAction('save-schedule', { days: nextDays });
          subjectInput.value = '';
        } catch (error) {
          alert(error.message || 'Jadwal gagal disimpan.');
        } finally {
          addButton.disabled = false;
        }
      });
      addRow.append(timeInput, subjectInput, addButton);
      card.appendChild(addRow);
    }
    grid.appendChild(card);
  });
}

function initialsForName(name) {
  return String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2)
    .map(part => part[0].toLocaleUpperCase('id-ID')).join('') || '—';
}

function renderClassStructure(structure, classId) {
  currentClassStructure = structure || { teacherName: '', officers: [] };
  const teacherName = String(currentClassStructure.teacherName || '').trim();
  const officers = Array.isArray(currentClassStructure.officers) ? currentClassStructure.officers : [];
  const leads = document.getElementById('classLeadCards');
  const grid = document.getElementById('classOfficerGrid');
  const empty = document.getElementById('classStructureEmpty');
  const subtitle = document.getElementById('classStructureSubtitle');
  if (!leads || !grid || !empty) return;
  leads.replaceChildren();
  grid.replaceChildren();
  if (subtitle) subtitle.textContent = `Struktur pengurus kelas ${classId}.`;
  const president = officers.find(person => /ketua kelas/i.test(person.role));
  const addLead = (role, name, teal = false, description = '') => {
    const card = document.createElement('article');
    card.className = `lead-card tilt stagger-item in${teal ? ' teal' : ''}`;
    const avatar = document.createElement('div');
    avatar.className = 'avatar-ring';
    avatar.textContent = initialsForName(name);
    const info = document.createElement('div');
    info.className = 'lead-info';
    const tag = document.createElement('div');
    tag.className = 'role-tag';
    tag.textContent = role;
    const heading = document.createElement('h3');
    heading.textContent = name;
    info.append(tag, heading);
    if (description) {
      const note = document.createElement('p');
      note.textContent = description;
      info.appendChild(note);
    }
    card.append(avatar, info);
    leads.appendChild(card);
  };
  if (teacherName) addLead('Wali Kelas', teacherName, false, 'Pembimbing kelas');
  if (president) addLead(president.role, president.name, true, 'Pengurus kelas');
  officers.filter(person => person !== president).forEach(person => {
    const card = document.createElement('article');
    card.className = 'officer-card tilt stagger-item in';
    const avatar = document.createElement('div');
    avatar.className = 'avatar-ring';
    avatar.textContent = initialsForName(person.name);
    const tag = document.createElement('div');
    tag.className = 'role-tag';
    tag.textContent = person.role;
    const heading = document.createElement('h4');
    heading.textContent = person.name;
    card.append(avatar, tag, heading);
    grid.appendChild(card);
  });
  empty.textContent = `Struktur kelas ${classId} belum diisi.`;
  empty.style.display = teacherName || officers.length ? 'none' : 'block';
  const teacherCount = document.getElementById('teacherCount');
  const officerCount = document.getElementById('officerCount');
  if (teacherCount) teacherCount.textContent = teacherName ? '1' : '0';
  if (officerCount) officerCount.textContent = String(officers.length);
  const editor = document.getElementById('classStructureEditor');
  if (editor && currentSessionInfo().role === 'admin') {
    editor.hidden = false;
    const teacherInput = document.getElementById('classTeacherInput');
    if (teacherInput) teacherInput.value = teacherName;
    renderClassOfficerEditor(officers);
  }
  setupTeacherPresidentEditor(classId, currentClassStructure, president);
}

async function setupTeacherPresidentEditor(classId, structure, president) {
  const editor = document.getElementById('teacherPresidentEditor');
  const select = document.getElementById('classPresidentSelect');
  const saveButton = document.getElementById('saveClassPresident');
  const status = document.getElementById('classPresidentStatus');
  const session = currentSessionInfo();
  const canChoose = session.role === 'guru' && session.teacherType === 'wali' &&
    Array.isArray(session.assignedClasses) && session.assignedClasses.includes(classId);
  if (!editor || !select || !saveButton) return;
  editor.hidden = !canChoose;
  if (!canChoose) return;
  select.replaceChildren(new Option('Memuat daftar murid…', ''));
  if (status) status.textContent = '';
  try {
    const result = await sendClassInfoAction('roster');
    select.replaceChildren(new Option('Pilih murid', ''));
    for (const student of result.students || []) {
      select.add(new Option(student.name, student.id));
    }
    const presidentId = structure.presidentId || president?.studentId || '';
    select.value = presidentId;
    if (!select.value && president?.name) {
      const matchingStudent = [...select.options].find(option => option.textContent === president.name);
      if (matchingStudent) select.value = matchingStudent.value;
    }
  } catch (error) {
    select.replaceChildren(new Option('Daftar murid gagal dimuat', ''));
    if (status) status.textContent = error.message || 'Daftar murid gagal dimuat.';
  }
  saveButton.onclick = async () => {
    if (!select.value) {
      if (status) status.textContent = 'Pilih satu murid sebagai ketua kelas.';
      return;
    }
    saveButton.disabled = true;
    if (status) status.textContent = 'Menyimpan pilihan…';
    try {
      await sendClassInfoAction('set-class-president', { studentId: select.value });
      await loadClassStructure(classId);
      if (status) status.textContent = `Ketua kelas ${classId} berhasil disimpan.`;
    } catch (error) {
      if (status) status.textContent = error.message || 'Pilihan ketua kelas gagal disimpan.';
    } finally {
      saveButton.disabled = false;
    }
  };
}

function renderClassOfficerEditor(officers = []) {
  const container = document.getElementById('classOfficerEditorRows');
  if (!container) return;
  container.replaceChildren();
  officers.slice(0, 20).forEach(person => addClassOfficerRow(person.name, person.role));
}

function addClassOfficerRow(name = '', role = '') {
  const container = document.getElementById('classOfficerEditorRows');
  if (!container || container.children.length >= 20) return;
  const row = document.createElement('div');
  row.className = 'class-officer-editor-row';
  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.maxLength = 120;
  nameInput.placeholder = 'Nama pengurus';
  nameInput.value = name;
  nameInput.setAttribute('aria-label', 'Nama pengurus kelas');
  const roleInput = document.createElement('input');
  roleInput.type = 'text';
  roleInput.maxLength = 60;
  roleInput.placeholder = 'Jabatan, misalnya Ketua Kelas';
  roleInput.value = role;
  roleInput.setAttribute('aria-label', 'Jabatan pengurus kelas');
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = 'Hapus';
  remove.addEventListener('click', () => row.remove());
  row.append(nameInput, roleInput, remove);
  container.appendChild(row);
}

function setupClassStructureEditor() {
  const editor = document.getElementById('classStructureEditor');
  if (!editor) return;
  editor.hidden = currentSessionInfo().role !== 'admin';
  const addButton = document.getElementById('addClassOfficer');
  const saveButton = document.getElementById('saveClassStructure');
  if (addButton) addButton.onclick = () => addClassOfficerRow();
  if (saveButton) saveButton.onclick = async () => {
    const classId = getActiveClassId();
    const status = document.getElementById('classStructureEditorStatus');
    const officers = [...document.querySelectorAll('#classOfficerEditorRows .class-officer-editor-row')]
      .map(row => ({
        name: row.children[0].value.trim(),
        role: row.children[1].value.trim()
      }));
    if (officers.some(person => !person.name || !person.role)) {
      if (status) status.textContent = 'Lengkapi nama dan jabatan setiap pengurus, atau hapus baris yang kosong.';
      return;
    }
    saveButton.disabled = true;
    if (status) status.textContent = 'Menyimpan struktur kelas…';
    try {
      await sendClassInfoAction('save-class-structure', {
        classId,
        teacherName: document.getElementById('classTeacherInput')?.value.trim() || '',
        officers
      });
      await loadClassStructure(classId);
      if (getActiveClassId() === classId && status) status.textContent = `Struktur kelas ${classId} berhasil disimpan.`;
    } catch (error) {
      if (status) status.textContent = error.message || 'Struktur gagal disimpan.';
    } finally {
      saveButton.disabled = false;
    }
  };
}

async function loadClassStructure(classId) {
  const sequence = ++classStructureRequestSequence;
  const empty = document.getElementById('classStructureEmpty');
  const leads = document.getElementById('classLeadCards');
  const grid = document.getElementById('classOfficerGrid');
  if (!classId || !/^[7-9][A-J]$/.test(classId)) {
    if (leads) leads.replaceChildren();
    if (grid) grid.replaceChildren();
    if (empty) {
      empty.textContent = currentSessionInfo().role === 'admin'
        ? 'Pilih kelas di panel Admin untuk melihat strukturnya.'
        : 'Masuk untuk melihat struktur kelas.';
      empty.style.display = 'block';
    }
    const editor = document.getElementById('classStructureEditor');
    if (editor) editor.hidden = true;
    return;
  }
  setupClassStructureEditor();
  const editor = document.getElementById('classStructureEditor');
  if (editor) editor.hidden = true;
  if (leads) leads.replaceChildren();
  if (grid) grid.replaceChildren();
  currentClassStructure = { teacherName: '', officers: [] };
  const status = document.getElementById('classStructureEditorStatus');
  if (status) status.textContent = '';
  if (empty) {
    empty.textContent = `Memuat struktur kelas ${classId}…`;
    empty.style.display = 'block';
  }
  try {
    const result = await sendClassInfoAction('class-structure', { classId });
    if (sequence !== classStructureRequestSequence || getActiveClassId() !== classId) return;
    renderClassStructure(result.structure, classId);
  } catch (error) {
    if (sequence !== classStructureRequestSequence) return;
    if (empty) {
      empty.textContent = error.message || `Struktur kelas ${classId} gagal dimuat.`;
      empty.style.display = 'block';
    }
  }
}

async function sendClassInfoAction(action, payload) {
  const token = window.AventraAuth?.getToken?.();
  if (!token) throw new Error('Sesi login tidak ditemukan. Masuk kembali.');
  const classId = getActiveClassId();
  if (!classId || !/^[7-9][A-J]$/.test(classId)) {
    throw new Error('Pilih kelas terlebih dahulu.');
  }
  const response = await fetch(
    `${window.AventraAuth.getApiBase()}/.netlify/functions/class-data`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ action, classId, ...payload })
    }
  );
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.ok) {
    throw new Error(result.error || 'Data kelas gagal disimpan.');
  }
  return result;
}

const pushNotificationControl = document.getElementById('pushNotificationControl');
const pushNotificationButton = document.getElementById('enablePushNotifications');
const pushNotificationStatus = document.getElementById('pushNotificationStatus');

function updatePushNotificationControl(session = currentSessionInfo()) {
  if (!pushNotificationControl) return;
  const canSubscribe = ['admin', 'guru', 'student'].includes(session?.role);
  pushNotificationControl.hidden = !canSubscribe;
  if (!canSubscribe || !pushNotificationButton || !pushNotificationStatus) return;
  if (!('Notification' in window) || !('serviceWorker' in navigator)) {
    pushNotificationButton.disabled = true;
    pushNotificationStatus.textContent = 'Notifikasi tidak didukung browser ini.';
  } else if (!window.AVENTRA_PUSH_VAPID_KEY) {
    pushNotificationButton.disabled = false;
    pushNotificationStatus.textContent = 'Siapkan kunci Web Push publik Firebase untuk mengaktifkan notifikasi.';
  } else if (Notification.permission === 'denied') {
    pushNotificationButton.disabled = true;
    pushNotificationStatus.textContent = 'Izin notifikasi diblokir. Ubah izin situs di pengaturan browser.';
  } else if (Notification.permission === 'granted') {
    pushNotificationButton.disabled = false;
    pushNotificationButton.textContent = 'Perbarui notifikasi kelas';
    pushNotificationStatus.textContent = 'Notifikasi untuk kelas aktif sudah diizinkan.';
  } else {
    pushNotificationButton.disabled = false;
    pushNotificationButton.textContent = 'Aktifkan notifikasi';
    pushNotificationStatus.textContent = 'Aktifkan notifikasi pengumuman dan jadwal untuk kelas ini.';
  }
}

async function subscribeToClassPush(requestPermission = false) {
  if (!window.AVENTRA_PUSH_VAPID_KEY) throw new Error('Masukkan kunci Web Push publik Firebase ke js/push-config.js terlebih dahulu.');
  if (!('Notification' in window) || !('serviceWorker' in navigator)) throw new Error('Browser ini belum mendukung notifikasi aplikasi.');
  let permission = Notification.permission;
  if (permission !== 'granted' && requestPermission) permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Izin notifikasi belum diberikan.');
  const classId = getActiveClassId();
  if (!classId) throw new Error('Pilih kelas terlebih dahulu.');
  await loadScriptOnce('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');
  const messaging = firebase.messaging();
  const serviceWorkerRegistration = await navigator.serviceWorker.register('push/firebase-messaging-sw.js');
  const token = await messaging.getToken({
    vapidKey: window.AVENTRA_PUSH_VAPID_KEY,
    serviceWorkerRegistration
  });
  if (!token) throw new Error('Token notifikasi gagal dibuat.');
  await sendClassInfoAction('push-subscribe', { token });
  updatePushNotificationControl();
}

pushNotificationButton?.addEventListener('click', async () => {
  pushNotificationButton.disabled = true;
  if (pushNotificationStatus) pushNotificationStatus.textContent = 'Menyiapkan notifikasi…';
  try {
    await subscribeToClassPush(true);
    if (pushNotificationStatus) pushNotificationStatus.textContent = 'Notifikasi untuk kelas aktif berhasil diaktifkan.';
  } catch (error) {
    if (pushNotificationStatus) pushNotificationStatus.textContent = error.message || 'Notifikasi gagal diaktifkan.';
  } finally {
    updatePushNotificationControl();
  }
});

document.addEventListener('aventra:login', event => {
  updatePushNotificationControl(event.detail || currentSessionInfo());
  if (window.AVENTRA_PUSH_VAPID_KEY && window.Notification?.permission === 'granted') {
    subscribeToClassPush(false).catch(error => console.warn('[push] sinkronisasi kelas gagal:', error));
  }
});

document.addEventListener('aventra:class-change', () => {
  updatePushNotificationControl();
  if (window.AVENTRA_PUSH_VAPID_KEY && window.Notification?.permission === 'granted') {
    subscribeToClassPush(false).catch(error => console.warn('[push] pindah langganan kelas gagal:', error));
  }
});

function setClassInfoComposerStatus(composerId, message, isError = false) {
  const composer = document.getElementById(composerId);
  if (!composer) return;
  let status = composer.querySelector('.class-info-status');
  if (!status) {
    status = document.createElement('p');
    status.className = 'class-info-status';
    composer.appendChild(status);
  }
  status.textContent = message;
  status.style.color = isError ? '#ff8a8a' : '';
}

function setupClassInfoComposer(session) {
  const isAdmin = session?.role === 'admin';
  const canManageClassContent = isAdmin || (
    session?.role === 'guru' && session.teacherType === 'wali' &&
    Array.isArray(session.assignedClasses) && session.assignedClasses.includes(getActiveClassId(session))
  );
  const announcementComposer = document.getElementById('pengumumanComposer');
  const agendaComposer = document.getElementById('agendaComposer');
  const classSelected = Boolean(getActiveClassId(session));
  if (announcementComposer) announcementComposer.style.display = canManageClassContent && classSelected ? '' : 'none';
  if (agendaComposer) agendaComposer.style.display = isAdmin && classSelected ? '' : 'none';

  const announcementButton = document.getElementById('pengumumanSubmit');
  if (announcementButton) {
    announcementButton.onclick = async () => {
      const input = document.getElementById('pengumumanInput');
      const text = input?.value.trim() || '';
      if (!text) return setClassInfoComposerStatus('pengumumanComposer', 'Isi pengumuman terlebih dahulu.', true);
      announcementButton.disabled = true;
      try {
        await sendClassInfoAction('save-announcement', { text });
        input.value = '';
        setClassInfoComposerStatus('pengumumanComposer', `Pengumuman untuk ${getActiveClassId()} berhasil diterbitkan.`);
      } catch (error) {
        setClassInfoComposerStatus('pengumumanComposer', error.message || 'Pengumuman gagal disimpan.', true);
      } finally {
        announcementButton.disabled = false;
      }
    };
  }

  const agendaButton = document.getElementById('agendaSubmit');
  if (agendaButton) {
    agendaButton.onclick = async () => {
      const title = document.getElementById('agendaTitleInput')?.value.trim() || '';
      const date = document.getElementById('agendaDateInput')?.value || '';
      const note = document.getElementById('agendaNoteInput')?.value.trim() || '';
      if (!title || !date) return setClassInfoComposerStatus('agendaComposer', 'Judul dan tanggal agenda wajib diisi.', true);
      agendaButton.disabled = true;
      try {
        await sendClassInfoAction('save-agenda', { title, date, note });
        document.getElementById('agendaTitleInput').value = '';
        document.getElementById('agendaDateInput').value = '';
        document.getElementById('agendaNoteInput').value = '';
        setClassInfoComposerStatus('agendaComposer', `Agenda untuk ${getActiveClassId()} berhasil ditambahkan.`);
      } catch (error) {
        setClassInfoComposerStatus('agendaComposer', error.message || 'Agenda gagal disimpan.', true);
      } finally {
        agendaButton.disabled = false;
      }
    };
  }
}

function startClassInfoListeners(session, selectedSection = document.body.dataset.activeSection || 'absensi') {
  stopClassInfoListeners();
  setupClassInfoComposer(session);
  if (!['struktur', 'pengumuman', 'jadwal'].includes(selectedSection)) return;
  const classId = getActiveClassId(session);
  if (!classId || !/^[7-9][A-J]$/.test(classId)) {
    const message = session?.role === 'admin'
      ? 'Pilih angkatan dan kelas pada panel Admin untuk melihat data kelas.'
      : 'Masuk dengan kelas yang valid untuk melihat data kelas.';
    showClassInfoState('pengumumanList', message);
    showClassInfoState('agendaList', message);
    showClassInfoState('jadwalGrid', message);
    return;
  }
  if (selectedSection === 'struktur') {
    loadClassStructure(classId);
    return;
  }
  const bindList = (collectionName, renderer, elementId, label) => {
    const unsubscribe = db.collection(collectionName)
      .where('classId', '==', classId)
      .limit(100)
      .onSnapshot(snapshot => renderer(snapshot.docs, classId), error => {
        console.error(`[${collectionName}] gagal dimuat untuk ${classId}:`, error);
        showClassInfoState(elementId, `Gagal memuat ${label} kelas ${classId}. Periksa koneksi dan izin Firestore.`);
      });
    classInfoUnsubscribers.push(unsubscribe);
  };
  if (selectedSection === 'pengumuman') {
    bindList('pengumuman', renderClassAnnouncements, 'pengumumanList', 'pengumuman');
  } else if (selectedSection === 'jadwal') {
    const unsubscribeSchedule = db.collection('jadwal').doc(classId)
      .onSnapshot(snapshot => renderClassSchedule(snapshot, classId), error => {
        console.error(`[jadwal] gagal dimuat untuk ${classId}:`, error);
        showClassInfoState('jadwalGrid', `Gagal memuat jadwal kelas ${classId}. Periksa koneksi dan izin Firestore.`);
      });
    classInfoUnsubscribers.push(unsubscribeSchedule);
  }
}

const mainFeatureSections = new Set(['absensi', 'struktur', 'pengumuman', 'jadwal']);
document.addEventListener('click', event => {
  const link = event.target instanceof Element ? event.target.closest('a[href^="#"]') : null;
  if (!link || !document.body.classList.contains('main-attendance-only')) return;
  const section = link.getAttribute('href').slice(1);
  if (!mainFeatureSections.has(section)) return;
  event.preventDefault();
  document.body.dataset.activeSection = section;
  history.replaceState(null, '', `#${section}`);
  startClassInfoListeners(currentSessionInfo(), section);
  const navLinks = document.querySelectorAll(`#navLinks a[href="#${section}"], #mobileMenu a[href="#${section}"]`);
  document.querySelectorAll('#navLinks a[aria-current="page"], #mobileMenu a[aria-current="page"]').forEach(item => item.removeAttribute('aria-current'));
  navLinks.forEach(item => item.setAttribute('aria-current', 'page'));
  document.querySelectorAll('#navLinks a.active').forEach(item => item.classList.remove('active'));
  document.querySelector(`#navLinks a[href="#${section}"]`)?.classList.add('active');
  document.getElementById(section)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

function startGeofenceSettingsListener() {
  if (geofenceSettingsUnsubscribe) return;

  const refreshSettings = async () => {
    const token = window.AventraAuth?.getToken?.();
    if (!token) return;
    try {
      const response = await fetch(
        `${window.AventraAuth.getApiBase()}/.netlify/functions/class-data`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ action: 'geofence', building: document.getElementById('geoBuilding')?.value || 'west' })
        }
      );
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || 'Pengaturan GPS gagal dimuat.');
      geofenceSettings = result.geofence || null;
      availableGeofences = result.geofences || {};
      syncGeofenceForm();
      const session = currentSessionInfo();
      if (session.role && absenDateInput.value) {
        updateGeoPanels(absenDateInput.value, session);
      }
    } catch (error) {
      console.error('Gagal memuat pengaturan geofence:', error);
    }
  };

  refreshSettings();
  const timer = setInterval(refreshSettings, 30000);
  geofenceSettingsUnsubscribe = () => clearInterval(timer);
}

document.addEventListener(
  'aventra:login',
  event => {
    startGeofenceSettingsListener();
    startClassInfoListeners(event.detail || currentSessionInfo(), document.body.dataset.activeSection || 'absensi');
    initializeAttendance(event.detail);
    refreshStudentManagement();
    startAdminLocationMonitor();
    updateNotifPanelVisibility();
  }
);

document.addEventListener('aventra:class-change', () => {
  if (!['admin', 'guru'].includes(currentSessionInfo().role)) return;
  stopAttendanceListener();
  attendanceLoadSequence++;
  currentDayData = {};
  kelasLengkap = [];
  renderRosterGrid([]);
  if (absenList) absenList.replaceChildren();
  startClassInfoListeners(currentSessionInfo(), document.body.dataset.activeSection || 'absensi');
  initializeAttendance(currentSessionInfo());
  refreshStudentManagement();
  updateNotifPanelVisibility();
});

document.addEventListener(
  'aventra:logout',
  () => {
    loadClassStructure(null);
    attendanceLoadSequence++;
    stopClassInfoListeners();
    stopGeoWatch(true);
    stopPostAbsenWatch();
    if (geofenceSettingsUnsubscribe) {
      geofenceSettingsUnsubscribe();
      geofenceSettingsUnsubscribe = null;
    }
    geofenceSettings = null;
    stopAttendanceListener();
    stopAdminLocationMonitor();
    currentDayData = {};
    kelasLengkap = [];
    renderRosterGrid([]);
    if (absenList) absenList.innerHTML = '';
  }
);

function getActiveClassId(session) {
  const s = session || currentSessionInfo();

  if (s.role === 'admin') {
    return window.AventraAuth?.getSelectedClassId?.() || null;
  }

  if (s.role === 'guru') {
    const selected = window.AventraAuth?.getSelectedClassId?.() || null;
    if (selected && Array.isArray(s.assignedClasses) && s.assignedClasses.includes(selected)) return selected;
  }

  if (s.classId) {
    return s.classId;
  }

  if (
    s.role === 'guru' &&
    Array.isArray(s.assignedClasses) &&
    s.assignedClasses.length
  ) {
    return s.assignedClasses[0];
  }

  return null;
}

function updateNavClassBadge(session, forceHide = false) {
  const badge = document.getElementById('navClassBadge');
  if (!badge) return;
  const activeSession = session || window.AventraAuth?.getSession?.() || {};
  if (forceHide || !activeSession.role) {
    badge.hidden = true;
    badge.textContent = '';
    return;
  }
  const classId = ['admin', 'guru'].includes(activeSession.role)
    ? window.AventraAuth?.getSelectedClassId?.()
    : activeSession.classId;
  if (!/^[7-9][A-J]$/.test(String(classId || ''))) {
    badge.hidden = true;
    badge.textContent = '';
    return;
  }
  badge.textContent = classId;
  badge.setAttribute('aria-label', `Kelas aktif ${classId}`);
  badge.hidden = false;
}

document.addEventListener('aventra:login', event => updateNavClassBadge(event.detail));
document.addEventListener('aventra:class-change', () => updateNavClassBadge());
document.addEventListener('aventra:logout', () => updateNavClassBadge(null, true));
function hasClassAccess(classId, session) {
  const s = session || currentSessionInfo();

  if (!classId) return false;

  if (s.role === 'admin') {
    return true;
  }

  if (s.role === 'guru') {
    return (
      Array.isArray(s.assignedClasses) &&
      s.assignedClasses.includes(classId)
    );
  }

  if (
    s.role === 'student' ||
    s.role === 'pengurus'
  ) {
    return getActiveClassId(s) === classId;
  }

  return false;
}

function buildSafeStudentKey(studentName) {
  return String(studentName || '')
    .trim()
    .replace(/\//g, '-');
}

function izinDetailDocRef(dateStr, studentName) {
  const classId = getActiveClassId();

  if (!classId) {
    return null;
  }

  const safeName = buildSafeStudentKey(studentName);

  return db
    .collection('izinDetail')
    .doc(`${classId}_${dateStr}__${safeName}`);
}

function sakitDetailDocRef(dateStr, studentName) {
  const classId = getActiveClassId();

  if (!classId) {
    return null;
  }

  const safeName = buildSafeStudentKey(studentName);

  return db
    .collection('sakitDetail')
    .doc(`${classId}_${dateStr}__${safeName}`);
}

function legacyIzinDetailDocRef(dateStr, studentName) {
  const safeName = buildSafeStudentKey(studentName);

  return db
    .collection('izinDetail')
    .doc(`${dateStr}__${safeName}`);
}

function legacySakitDetailDocRef(dateStr, studentName) {
  const safeName = buildSafeStudentKey(studentName);

  return db
    .collection('sakitDetail')
    .doc(`${dateStr}__${safeName}`);
}

let kelasLengkap = [];

let currentDayData = {};
let currentSchoolClosure = null;
let attendanceUnsubscribe = null;
let attendanceLoadSequence = 0;
let adminLocationTimer = null;
let adminLocationMonitoring = false;
let adminLocationRequestInFlight = false;
let adminLocationRefreshPending = false;
let lastAdminLocations = [];
const geoLocationClassFilter = document.getElementById('geoLocationClassFilter');
const adminLocationToggle = document.getElementById('adminLocationToggle');

if (geoLocationClassFilter) {
  for (const grade of [7, 8, 9]) {
    const group = document.createElement('optgroup');
    group.label = `Kelas ${grade}`;
    for (const letter of 'ABCDEFGHIJ') {
      const option = document.createElement('option');
      option.value = `${grade}${letter}`;
      option.textContent = `Kelas ${grade}${letter}`;
      group.appendChild(option);
    }
    geoLocationClassFilter.appendChild(group);
  }
  geoLocationClassFilter.addEventListener('change', () => {
    if (adminLocationMonitoring) refreshAdminLocations();
    else renderAdminLocations(lastAdminLocations, false);
  });
}

function findStudentByName(typed) {
  const clean = String(typed || '')
    .trim()
    .toLowerCase();

  if (!clean) {
    return null;
  }

  return (
    kelasLengkap.find(
      student =>
        student.name
          .trim()
          .toLowerCase() === clean
    ) || null
  );
}

function currentSessionInfo() {
  const s = window.AventraAuth
    ? window.AventraAuth.getSession()
    : null;

  if (!s || !s.role) {
    return {
      role: null,
      name: null
    };
  }

  if (s.role === 'admin') {
    return {
      role: 'admin',
      name: s.name || 'Admin',
      classId: window.AventraAuth?.getSelectedClassId?.() || null,
      teacherId: s.teacherId || null
    };
  }

  if (s.role === 'guru') {
    return {
      role: 'guru',
      name: s.name || 'Guru',
      classId: window.AventraAuth?.getSelectedClassId?.() || s.classId || null,
      teacherId: s.teacherId || null,
      teacherType: s.teacherType || null,
      assignedClasses:
        Array.isArray(s.assignedClasses)
          ? s.assignedClasses
          : []
    };
  }

  if (s.role === 'guest') {
    return {
      role: 'guest',
      name: 'Tamu'
    };
  }

  const role = s.role === 'pengurus' ? 'pengurus' : 'student';

  return {
    role,
    name: s.name,
    classId: s.classId || null,
    studentId: s.studentId || null,
    grade: s.grade || null
  };
}

function isCurrentlyAdmin() {
  return currentSessionInfo().role === 'admin';
}

function canManageInfo() {
  const role = currentSessionInfo().role;

  return (
    role === 'admin' ||
    role === 'pengurus'
  );
}

function canViewSiswaDetail() {
  const session = currentSessionInfo();

  if (session.role === 'admin') {
    return true;
  }

  if (session.role === 'guru') {
    const classId =
      getActiveClassId(session);

    return hasClassAccess(
      classId,
      session
    );
  }

  return false;
}

function canManageJurnal() {
  const session = currentSessionInfo();

  if (session.role === 'admin') {
    return true;
  }

  if (session.role === 'guru') {
    const classId =
      getActiveClassId(session);

    return hasClassAccess(
      classId,
      session
    );
  }

  return false;
}


  const studentImportFile = document.getElementById('studentImportFile');
const studentImportButton = document.getElementById('studentImportButton');
const studentImportStatus = document.getElementById('studentImportStatus');
const studentTemplateButton = document.getElementById('studentTemplateButton');
const studentNumberUpdateButton = document.getElementById('studentNumberUpdateButton');
const studentNumberUpdateStatus = document.getElementById('studentNumberUpdateStatus');

function normalizeStudentClassId(value) {
  const normalized = String(value || '').trim().toUpperCase().replace(/\s+/g, '');
  const romanClass = normalized.match(/^(VIII|VII|IX)([A-J])$/);
  if (!romanClass) return normalized;
  const grade = romanClass[1] === 'VII'
    ? '7'
    : romanClass[1] === 'VIII'
      ? '8'
      : '9';
  return `${grade}${romanClass[2]}`;
}

function loadStudentSpreadsheetLibrary() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (window.studentSpreadsheetLibraryPromise) return window.studentSpreadsheetLibraryPromise;
  window.studentSpreadsheetLibraryPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
    script.async = true;
    script.onload = () => window.XLSX ? resolve(window.XLSX) : reject(new Error('Pembaca Excel gagal dimuat.'));
    script.onerror = () => reject(new Error('Pembaca Excel gagal dimuat. Periksa koneksi internet lalu coba lagi.'));
    document.head.appendChild(script);
  });
  return window.studentSpreadsheetLibraryPromise;
}

function downloadStudentImportTemplate() {
  const XLSX = window.XLSX;
  const workbook = XLSX.utils.book_new();
  const dataSheet = XLSX.utils.aoa_to_sheet([['no', 'nama', 'nis', 'kelas']]);
  dataSheet['!cols'] = [{ wch: 10 }, { wch: 32 }, { wch: 20 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(workbook, dataSheet, 'Daftar Murid');
  const guideSheet = XLSX.utils.aoa_to_sheet([
    ['Petunjuk pembaruan sandi murid'],
    ['Isi satu murid per baris pada sheet Daftar Murid.'],
    ['Kolom wajib: nama, nis, kelas. Kolom no opsional untuk nomor absen resmi. Contoh kelas: 7A, 8B, 9J.'],
    ['NIS menjadi sandi murid dan harus disimpan sebagai teks agar angka nol di depan tidak hilang.'],
    ['Pembaruan hanya mengubah akun yang cocok berdasarkan nama dan kelas. Akun yang tidak cocok tetap tidak berubah.'],
    ['Hanya Kepala Sekolah yang dapat menjalankan pembaruan ini.'],
    ['File dibaca di browser. Server menerima data tiap murid lewat HTTPS untuk membuat hash NIS, bukan file Excel mentah.']
  ]);
  guideSheet['!cols'] = [{ wch: 105 }];
  XLSX.utils.book_append_sheet(workbook, guideSheet, 'Petunjuk');
  XLSX.writeFile(workbook, 'template-impor-murid.xlsx');
}

studentTemplateButton?.addEventListener('click', async () => {
  studentTemplateButton.disabled = true;
  if (studentImportStatus) studentImportStatus.textContent = 'Menyiapkan template…';
  try {
    await loadStudentSpreadsheetLibrary();
    downloadStudentImportTemplate();
    if (studentImportStatus) studentImportStatus.textContent = 'Template berhasil diunduh.';
  } catch (error) {
    if (studentImportStatus) studentImportStatus.textContent = error.message;
  } finally {
    studentTemplateButton.disabled = false;
  }
});

studentImportButton?.addEventListener('click', async () => {
  const session = window.AventraAuth?.getSession?.() || {};
  if (session.isPrincipal !== true) {
    if (studentImportStatus) studentImportStatus.textContent = 'Pembaruan sandi NIS hanya dapat dijalankan oleh Kepala Sekolah.';
    return;
  }
  const file = studentImportFile?.files?.[0];
  if (!file) {
    if (studentImportStatus) studentImportStatus.textContent = 'Pilih file Excel terlebih dahulu.';
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    if (studentImportStatus) studentImportStatus.textContent = 'Ukuran file maksimal 5 MB.';
    return;
  }
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) {
    if (studentImportStatus) studentImportStatus.textContent = 'Gunakan file .xlsx, .xls, atau .csv.';
    return;
  }

  studentImportButton.disabled = true;
  if (studentImportStatus) studentImportStatus.textContent = 'Membaca dan memeriksa file…';
  let rows = [];
  let updated = 0;
  let notFound = 0;
  let ambiguous = 0;
  let importFinished = false;
  try {
    const XLSX = await loadStudentSpreadsheetLibrary();
    const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!firstSheet) throw new Error('Sheet pertama tidak ditemukan.');
    const table = XLSX.utils.sheet_to_json(firstSheet, { header: 1, raw: false, defval: '' });
    if (table.length < 2) throw new Error('File harus memiliki baris judul dan minimal satu murid.');
    const normalizeHeader = value => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\s_-]+/g, '');
    const headers = table[0].map(normalizeHeader);
    const findColumn = aliases => headers.findIndex(value => aliases.includes(value));
    const nameColumn = findColumn(['nama', 'namamurid', 'namasiswa', 'namalengkap']);
    const nisColumn = findColumn(['nis', 'nomorinduksiswa', 'nomorindukmurid', 'nomorinduk']);
    const classColumn = findColumn(['kelas', 'rombel', 'class', 'classid']);
    if ([nameColumn, nisColumn, classColumn].some(index => index < 0)) {
      throw new Error('Kolom wajib tidak lengkap. Gunakan judul kolom: nama, NIS, kelas.');
    }

    const errors = [];
    const seen = new Set();
    const seenNis = new Set();
    let numericNisCells = 0;
    table.slice(1).forEach((row, index) => {
      const name = String(row[nameColumn] || '').trim().replace(/\s+/g, ' ');
      const nis = String(row[nisColumn] ?? '').trim().replace(/\s+/g, '');
      const classId = normalizeStudentClassId(row[classColumn]);
      if (!name && !nis && !classId) return;
      const excelRow = index + 2;
      if (name.length < 2 || name.length > 120) errors.push(`Baris ${excelRow}: nama harus 2–120 karakter.`);
      if (!/^\d{4,24}$/.test(nis)) errors.push(`Baris ${excelRow}: NIS harus berupa 4–24 angka.`);
      if (!/^[7-9][A-J]$/.test(classId)) errors.push(`Baris ${excelRow}: kelas harus seperti 7A, 8B, atau 9J.`);
      const key = `${classId}|${name.normalize('NFKC').toLocaleLowerCase('id-ID')}`;
      if (seen.has(key)) errors.push(`Baris ${excelRow}: nama yang sama muncul dua kali di kelas ${classId}.`);
      if (seenNis.has(nis)) errors.push(`Baris ${excelRow}: NIS yang sama muncul lebih dari sekali.`);
      seen.add(key);
      seenNis.add(nis);
      const cellAddress = XLSX.utils.encode_cell({ r: index + 1, c: nisColumn });
      if (firstSheet[cellAddress]?.t === 'n') numericNisCells++;
      rows.push({ name, nis, classId, excelRow });
    });
    if (!rows.length) throw new Error('Tidak ada baris murid untuk diperbarui.');
    if (rows.length > 2000) throw new Error('File melebihi batas 2.000 murid. Pisahkan file terlebih dahulu.');
    if (errors.length) throw new Error(`Periksa isi Excel:\n${errors.slice(0, 12).join('\n')}${errors.length > 12 ? `\nDan ${errors.length - 12} kesalahan lainnya.` : ''}`);

    const classCounts = rows.reduce((counts, row) => {
      counts[row.classId] = (counts[row.classId] || 0) + 1;
      return counts;
    }, {});
    const summary = Object.entries(classCounts).sort(([a], [b]) => a.localeCompare(b)).map(([classId, count]) => `${classId}: ${count}`).join(', ');
    const numericWarning = numericNisCells
      ? `\nPERHATIAN: ${numericNisCells} NIS tersimpan sebagai angka. Jika ada NIS yang diawali 0, Excel mungkin sudah menghilangkan angka tersebut. Pastikan datanya benar sebelum lanjut.`
      : '';
    if (!window.confirm(`Perbarui sandi NIS untuk akun yang cocok dari ${rows.length} baris?\nKelas: ${summary}\nNIS tiap murid akan dikirim melalui HTTPS ke server untuk di-hash. File Excel mentah tidak dikirim.${numericWarning}`)) return;

    if (studentImportFile) studentImportFile.value = '';
    if (studentImportStatus) studentImportStatus.textContent = `Memperbarui sandi 0 dari ${rows.length} akun…`;
    for (let offset = 0; offset < rows.length; offset += 75) {
      const result = await sendClassInfoAction('bulk-update-student-nis', {
        rows: rows.slice(offset, offset + 75).map(({ name, nis, classId }) => ({ name, nis, classId }))
      });
      updated += Number(result.updated) || 0;
      notFound += Number(result.notFound) || 0;
      ambiguous += Number(result.ambiguous) || 0;
      if (studentImportStatus) studentImportStatus.textContent = `Memperbarui bagian ${Math.min(offset + 75, rows.length)} dari ${rows.length}…`;
    }
    importFinished = true;
    if (studentImportFile) studentImportFile.value = '';
    if (studentImportStatus) studentImportStatus.textContent = `Selesai. Sandi diperbarui untuk ${updated} akun. Tidak cocok: ${notFound}. Nama-kelas ganda: ${ambiguous}. Akun yang tidak cocok tidak berubah.`;
  } catch (error) {
    if (studentImportStatus) studentImportStatus.textContent = importFinished
      ? 'Pembaruan selesai.'
      : updated
        ? `Pembaruan terhenti setelah ${updated} akun. Jalankan ulang file untuk melanjutkan; pembaruan ini aman diulang. (${error.message || 'Kesalahan server.'})`
        : error.message || 'Impor gagal diproses.';
  } finally {
    rows.length = 0;
    studentImportButton.disabled = false;
  }
});

studentNumberUpdateButton?.addEventListener('click', async () => {
  const session = window.AventraAuth?.getSession?.() || {};
  if (session.isPrincipal !== true) {
    if (studentNumberUpdateStatus) studentNumberUpdateStatus.textContent = 'Pembaruan nomor absen hanya dapat dijalankan oleh Kepala Sekolah.';
    return;
  }
  const file = studentImportFile?.files?.[0];
  if (!file) {
    if (studentNumberUpdateStatus) studentNumberUpdateStatus.textContent = 'Pilih file Excel daftar murid terlebih dahulu.';
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    if (studentNumberUpdateStatus) studentNumberUpdateStatus.textContent = 'Ukuran file maksimal 5 MB.';
    return;
  }
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) {
    if (studentNumberUpdateStatus) studentNumberUpdateStatus.textContent = 'Gunakan file .xlsx, .xls, atau .csv.';
    return;
  }

  studentNumberUpdateButton.disabled = true;
  if (studentNumberUpdateStatus) studentNumberUpdateStatus.textContent = 'Membaca nomor absen dari file…';
  const rows = [];
  let importFinished = false;
  try {
    const XLSX = await loadStudentSpreadsheetLibrary();
    const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!firstSheet) throw new Error('Sheet pertama tidak ditemukan.');
    const table = XLSX.utils.sheet_to_json(firstSheet, { header: 1, raw: false, defval: '' });
    if (table.length < 2) throw new Error('File harus berisi judul kolom dan data murid.');

    const normalizeHeader = value => String(value || '').normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[\s_-]+/g, '');
    const headers = table[0].map(normalizeHeader);
    const findColumn = aliases => headers.findIndex(value => aliases.includes(value));
    const numberColumn = findColumn(['no', 'noabsen', 'nomorabsen', 'nomorabsensi', 'nomorurut']);
    const nameColumn = findColumn(['nama', 'namamurid', 'namasiswa', 'namalengkap']);
    const classColumn = findColumn(['kelas', 'rombel', 'class', 'classid']);
    if ([numberColumn, nameColumn, classColumn].some(index => index < 0)) {
      throw new Error('Kolom wajib tidak lengkap. File harus memiliki NO, NAMA SISWA, dan KELAS.');
    }

    const errors = [];
    const seenNames = new Set();
    const seenNumbers = new Set();
    table.slice(1).forEach((row, index) => {
      const numberValue = String(row[numberColumn] ?? '').trim();
      const name = String(row[nameColumn] || '').trim().replace(/\s+/g, ' ');
      const classId = normalizeStudentClassId(row[classColumn]);
      if (!numberValue && !name && !classId) return;
      const excelRow = index + 2;
      const attendanceNumber = Number(numberValue);
      if (name.length < 2 || name.length > 120) errors.push(`Baris ${excelRow}: nama tidak valid.`);
      if (!/^[7-9][A-J]$/.test(classId)) errors.push(`Baris ${excelRow}: kelas harus seperti 7A, 8B, atau 9J.`);
      if (!Number.isInteger(attendanceNumber) || attendanceNumber < 1 || attendanceNumber > 99) {
        errors.push(`Baris ${excelRow}: nomor absen harus bilangan bulat 1–99.`);
      }
      const normalizedName = name.normalize('NFKC').toLocaleLowerCase('id-ID');
      const nameKey = `${classId}|${normalizedName}`;
      const numberKey = `${classId}|${attendanceNumber}`;
      if (seenNames.has(nameKey)) errors.push(`Baris ${excelRow}: nama dan kelas yang sama muncul lebih dari sekali.`);
      if (seenNumbers.has(numberKey)) errors.push(`Baris ${excelRow}: nomor absen ganda pada kelas ${classId}.`);
      seenNames.add(nameKey);
      seenNumbers.add(numberKey);
      rows.push({ name, classId, attendanceNumber });
    });
    if (!rows.length) throw new Error('Tidak ada data nomor absen untuk diperbarui.');
    if (rows.length > 2000) throw new Error('File melebihi batas 2.000 murid. Pisahkan file terlebih dahulu.');
    if (errors.length) throw new Error(`Periksa isi Excel:\n${errors.slice(0, 12).join('\n')}${errors.length > 12 ? `\nDan ${errors.length - 12} kesalahan lainnya.` : ''}`);

    const classCounts = rows.reduce((counts, row) => {
      counts[row.classId] = (counts[row.classId] || 0) + 1;
      return counts;
    }, {});
    const summary = Object.entries(classCounts)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([classId, count]) => `${classId}: ${count}`)
      .join(', ');
    if (!window.confirm(`Perbarui nomor absen untuk ${rows.length} baris yang cocok berdasarkan nama dan kelas?\nKelas: ${summary}\nPerubahan ini hanya menyimpan nomor absen. Sandi murid tidak diubah. Nama, kelas, dan nomor absen dikirim melalui koneksi aman; file Excel tidak dikirim.`)) return;

    if (studentNumberUpdateStatus) studentNumberUpdateStatus.textContent = `Memperbarui nomor absen untuk ${rows.length} data…`;
    const token = window.AventraAuth?.getToken?.();
    if (!token) throw new Error('Sesi login tidak ditemukan. Masuk kembali.');
    const response = await fetch(
      `${window.AventraAuth.getApiBase()}/.netlify/functions/class-data`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ action: 'bulk-update-attendance-numbers', rows })
      }
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.ok) {
      throw new Error(result.error || 'Nomor absen gagal diperbarui.');
    }
    importFinished = true;
    if (studentNumberUpdateStatus) {
      studentNumberUpdateStatus.textContent = `Selesai. Nomor diperbarui: ${Number(result.updated) || 0}. Tidak ditemukan: ${Number(result.notFound) || 0}. Nama-kelas ganda: ${Number(result.ambiguous) || 0}.`;
    }
  } catch (error) {
    if (studentNumberUpdateStatus) studentNumberUpdateStatus.textContent = importFinished
      ? 'Pembaruan nomor absen selesai.'
      : error.message || 'Nomor absen gagal diperbarui.';
  } finally {
    rows.length = 0;
    studentNumberUpdateButton.disabled = false;
  }
});

function renderRosterGrid(list) {
  const rosterGrid =
    document.getElementById(
      'rosterGrid'
    );

  const rosterCount =
    document.getElementById(
      'rosterCount'
    );

  if (!rosterGrid) return;

  rosterGrid.innerHTML = '';

  if (rosterCount) {
    rosterCount.textContent =
      list.length;
  }

  list.forEach(student => {
    const card =
      document.createElement('div');

    card.className =
      'roster-card stagger-item in';

    const num = Number.isInteger(student.attendanceNumber)
      ? String(student.attendanceNumber).padStart(2, '0')
      : '—';

    const id = document.createElement('div');
    id.className = 'roster-id';
    id.textContent = num;
    const info = document.createElement('div');
    info.className = 'roster-info';
    const name = document.createElement('span');
    name.textContent = student.name;
    info.appendChild(name);
    card.append(id, info);

    rosterGrid.appendChild(card);
  });
  const studentCount = document.getElementById('studentCount');
  if (studentCount) studentCount.textContent = String(list.length);
}

async function tryLoadRosterFromFirestore() {
  const session = currentSessionInfo();
  const rawSession = window.AventraAuth?.getSession?.();
  const classId = getActiveClassId(session);
  const token = rawSession?.token;
  const sequence = ++attendanceLoadSequence;

  stopAttendanceListener();
  currentDayData = {};

  if (!classId || !token) {
    showAttendanceLoadError(session.role === 'admin'
      ? 'Pilih kelas pada panel Admin untuk memuat roster dan absensi.'
      : 'Kelas aktif tidak ditemukan. Keluar lalu pilih kelas dan masuk kembali.');
    return;
  }

  try {
    if (!absenDateInput.value) absenDateInput.value = todayStr();
    const response = await fetch(
      `${window.AventraAuth.getApiBase()}/.netlify/functions/class-data`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          action: 'initial-attendance',
          classId,
          date: absenDateInput.value
        })
      }
    );
    let result = await response.json();
    if (!response.ok && result.error === 'Jenis data tidak dikenal.') {
      const [rosterResponse, attendanceResponse] = await Promise.all([
        fetch(
          `${window.AventraAuth.getApiBase()}/.netlify/functions/class-data`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({ action: 'roster', classId })
          }
        ),
        fetch(
          `${window.AventraAuth.getApiBase()}/.netlify/functions/class-data`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({
              action: 'attendance',
              classId,
              date: absenDateInput.value
            })
          }
        )
      ]);
      const [roster, attendance] = await Promise.all([
        rosterResponse.json(),
        attendanceResponse.json()
      ]);
      if (!rosterResponse.ok || !roster.ok) {
        throw new Error(roster.error || 'Daftar kelas gagal dimuat.');
      }
      if (!attendanceResponse.ok || !attendance.ok) {
        throw new Error(attendance.error || 'Data absensi gagal dimuat.');
      }
      result = {
        ...roster,
        attendance: attendance.attendance || {},
        closure: attendance.closure || null
      };
    }
    if (!result.ok) {
      throw new Error(result.error || 'Daftar kelas gagal dimuat.');
    }
    if (sequence !== attendanceLoadSequence) return;

    kelasLengkap = result.students.map(student => ({
      id: student.id || null,
      name: student.name,
      attendanceNumber: Number.isInteger(student.attendanceNumber) ? student.attendanceNumber : null,
      jabatan: ''
    }));
    renderRosterGrid(kelasLengkap);

    if (!kelasLengkap.length) {
      showAttendanceLoadError(`Belum ada roster murid untuk kelas ${classId}.`);
      return;
    }
    if (session.role !== 'admin' && session.role !== 'guru' &&
        !kelasLengkap.some(student => student.name.toLocaleLowerCase('id-ID') ===
          String(session.name || '').trim().toLocaleLowerCase('id-ID'))) {
      showAttendanceLoadError('Akunmu belum tercantum di roster kelas ini. Hubungi Admin untuk memeriksa kelas dan ejaan nama.');
      return;
    }

    listenAttendanceForDate(absenDateInput.value, session, {
      attendance: result.attendance || {},
      closure: result.closure || null
    });
  } catch (error) {
    if (sequence !== attendanceLoadSequence) return;
    console.error('[roster] gagal memuat:', error);
    renderRosterGrid([]);
    showAttendanceLoadError(error.message || 'Data kelas gagal dimuat. Coba masuk kembali saat internet tersedia.');
  }
}

async function refreshStudentManagement() {
  const panel = document.getElementById('studentAdminBox');
  const form = document.getElementById('studentCreateForm');
  const list = document.getElementById('studentAdminList');
  const status = document.getElementById('studentAdminStatus');
  const session = window.AventraAuth?.getSession?.();
  if (!panel || !session) return;
  const canEdit = session.role === 'admin' || (session.role === 'guru' && session.canManageStudents === true);
  const canReview = session.isPrincipal === true;
  panel.hidden = !canEdit && !canReview;
  if (form) form.hidden = !canEdit;
  if (panel.hidden) return;
  if (status) status.textContent = '';
  if (list) list.replaceChildren();
  if (!getActiveClassId()) {
    if (status) status.textContent = 'Pilih kelas pada tombol Pantau kelas terlebih dahulu.';
    return;
  }
  try {
    const result = await sendClassInfoAction('list-student-management');
    for (const student of result.students || []) {
      const row = document.createElement('div');
      row.className = 'student-admin-row';
      const detail = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = student.name;
      const state = document.createElement('div');
      state.className = student.status === 'pending_approval' ? 'pending-label' : '';
      state.textContent = student.status === 'pending_approval'
        ? 'Menunggu persetujuan Kepala Sekolah'
        : student.status === 'active' ? 'Aktif' : 'Nonaktif';
      detail.append(name, state);
      row.appendChild(detail);

      if (student.status === 'pending_approval' && canReview) {
        const approve = document.createElement('button');
        approve.type = 'button';
        approve.textContent = 'Setujui dan aktifkan';
        approve.addEventListener('click', async () => {
          approve.disabled = true;
          try {
            await sendClassInfoAction('approve-student', { studentId: student.id });
            await refreshStudentManagement();
          } catch (error) {
            approve.disabled = false;
            if (status) status.textContent = error.message;
          }
        });
        row.appendChild(approve);
      } else if (student.status !== 'inactive' && canEdit) {
        const deactivate = document.createElement('button');
        deactivate.type = 'button';
        deactivate.textContent = 'Nonaktifkan';
        deactivate.addEventListener('click', async () => {
          if (!window.confirm(`Nonaktifkan akun ${student.name}? Riwayat absensi tetap disimpan.`)) return;
          deactivate.disabled = true;
          try {
            await sendClassInfoAction('delete-student', { studentId: student.id });
            await refreshStudentManagement();
          } catch (error) {
            deactivate.disabled = false;
            if (status) status.textContent = error.message;
          }
        });
        row.appendChild(deactivate);
      }
      list?.appendChild(row);
    }
    if (!(result.students || []).length && status) status.textContent = 'Belum ada data murid di kelas ini.';
  } catch (error) {
    if (status) status.textContent = error.message || 'Data murid gagal dimuat.';
  }
}

const studentCreateButton = document.getElementById('studentCreateButton');
studentCreateButton?.addEventListener('click', async () => {
  const nameInput = document.getElementById('studentNewName');
  const nisInput = document.getElementById('studentNewNis');
  const status = document.getElementById('studentAdminStatus');
  const name = nameInput?.value.trim() || '';
  const nis = nisInput?.value.trim() || '';
  if (name.length < 2 || !/^\d{4,24}$/.test(nis)) {
    if (status) status.textContent = 'Isi nama murid dan NIS 4–24 angka.';
    return;
  }
  studentCreateButton.disabled = true;
  try {
    await sendClassInfoAction('create-student', { name, nis });
    if (nameInput) nameInput.value = '';
    if (nisInput) nisInput.value = '';
    if (status) status.textContent = 'Data diajukan. Akun baru bisa login setelah disetujui Kepala Sekolah.';
    await refreshStudentManagement();
  } catch (error) {
    if (status) status.textContent = error.message || 'Pengajuan data murid gagal.';
  } finally {
    studentCreateButton.disabled = false;
  }
});

const rosterGrid =
  document.getElementById(
    'rosterGrid'
  );

function showAttendanceLoadError(message) {
  if (absenList) {
    absenList.innerHTML = '';
    const notice = document.createElement('p');
    notice.className = 'absen-note show';
    notice.textContent = message;
    absenList.appendChild(notice);
  }
}

function stopAttendanceListener() {
  if (attendanceUnsubscribe) {
    attendanceUnsubscribe();
    attendanceUnsubscribe = null;
  }
}

function listenAttendanceForDate(date, session = currentSessionInfo(), initialData = null) {
  stopAttendanceListener();
  const classId = getActiveClassId(session);
  if (!classId) {
    showAttendanceLoadError('Kelas aktif tidak ditemukan.');
    return;
  }
  let active = true;
  let inFlight = false;
  let pollTimer = null;
  let liveUnsubscribe = null;
  const refresh = async () => {
    if (!active || inFlight) return;
    inFlight = true;
    try {
      const result = await sendClassInfoAction('attendance', { date });
      if (!active || getActiveClassId() !== classId || absenDateInput.value !== date) return;
      currentDayData = result.attendance || {};
      currentSchoolClosure = result.closure || null;
      paintAbsensi(date, session);
    } catch (error) {
      if (active) {
        console.error('[absensi] gagal memuat:', error);
        showAttendanceLoadError(error.message || 'Data absensi tidak dapat dimuat. Periksa koneksi dan akses.');
      }
    } finally {
      inFlight = false;
    }
  };
  const startPolling = (interval = 15000) => {
    if (!pollTimer) pollTimer = setInterval(refresh, interval);
  };
  const startRealtimeUpdates = () => {
    if (['admin', 'guru'].includes(session.role) && firebase.auth().currentUser) {
      try {
        liveUnsubscribe = db.collection('attendanceLive')
          .where('classId', '==', classId)
          .where('date', '==', date)
          .onSnapshot(snapshot => {
            if (!active || getActiveClassId() !== classId || absenDateInput.value !== date) return;
            snapshot.docChanges().forEach(change => {
              const item = change.doc.data();
              if (!item || typeof item.studentName !== 'string') return;
              if (change.type === 'removed') delete currentDayData[item.studentName];
              else if (['H', 'S', 'I', 'A'].includes(item.status)) currentDayData[item.studentName] = item.status;
            });
            paintAbsensi(date, session);
          }, error => {
            console.error('[absensi] realtime tidak tersedia; memakai pembaruan berkala:', error);
            startPolling(5000);
          });
      } catch (error) {
        console.error('[absensi] realtime gagal dimulai:', error);
        startPolling(5000);
      }
    } else {
      // Murid hanya menerima status miliknya melalui API; dokumen kelas tidak dibuka langsung.
      startPolling(15000);
    }
  };

  attendanceUnsubscribe = () => {
    active = false;
    if (pollTimer) clearInterval(pollTimer);
    if (liveUnsubscribe) liveUnsubscribe();
  };
  if (initialData) {
    currentDayData = initialData.attendance || {};
    currentSchoolClosure = initialData.closure || null;
    paintAbsensi(date, session);
    startRealtimeUpdates();
  } else {
    refresh().finally(() => {
      // Tunggu data awal API sebelum mendengar perubahan agar snapshot awal tidak menimpa update terbaru.
      if (active) startRealtimeUpdates();
    });
  }
}

function initializeAttendance() {
  const session = currentSessionInfo();
  if (!session.role) return;
  if (!absenDateInput.value) absenDateInput.value = todayStr();
  if (session.role === 'admin') {
    updateGeoPanels(absenDateInput.value, session);
  }
  tryLoadRosterFromFirestore(session);
}

function ensureWeekendBanner() {
  let el = document.getElementById('absenWeekendBanner');

  if (!el) {
    el = document.createElement('div');
    el.id = 'absenWeekendBanner';
    el.style.cssText =
      'margin:0 0 14px;padding:10px 14px;border-radius:10px;background:rgba(242,183,5,0.12);border:1px solid rgba(242,183,5,0.35);color:#f2b705;font-size:0.9rem;text-align:center;display:none;';

    if (absenList && absenList.parentNode) {
      absenList.parentNode.insertBefore(
        el,
        absenList
      );
    }
  }

  return el;
}

async function saveAttendanceWithOfflineQueue({
  date,
  studentName,
  status,
  action = 'set'
}) {
  const classId =
    getActiveClassId();

  if (!classId) {
    throw new Error(
      'Kelas aktif belum tersedia.'
    );
  }
  if (isWeekendDate(date)) throw new Error('Absensi ditutup setiap hari Sabtu dan Minggu.');
  if (currentSchoolClosure && currentSchoolClosure.startDate <= date && date <= currentSchoolClosure.endDate) {
    throw new Error('Absensi sedang ditutup karena libur sekolah.');
  }

  if (!navigator.onLine) {
    throw new Error(
      'Tidak ada koneksi internet. Absensi belum tersimpan; silakan coba lagi saat online.'
    );
  }

  await sendClassInfoAction('save-attendance', {
    date,
    studentName,
    status,
    remove: action === 'delete'
  });

  return {
    queued: false
  };
}

function makassarAttendanceClock() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
  return Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
}

function paintAbsensi(date, session) {
  const dayData =
    currentDayData || {};

  const isAdmin =
    session.role === 'admin';

  const isGuru =
    session.role === 'guru';

  const isGuest =
    session.role === 'guest';

  const viewAll =
    isAdmin ||
    isGuru ||
    isGuest;

  const weekend =
    isWeekendDate(date);
  const schoolHoliday = Boolean(currentSchoolClosure &&
    currentSchoolClosure.startDate <= date && date <= currentSchoolClosure.endDate);
  const attendanceClosed = weekend || schoolHoliday;
  const localClock = makassarAttendanceClock();
  const isToday = date === `${localClock.year}-${localClock.month}-${localClock.day}`;
  const currentMinutes = Number(localClock.hour) * 60 + Number(localClock.minute);
  const studentDateLocked = session.role === 'student' && !isToday;
  const beforeAttendanceOpens = session.role === 'student' && isToday && currentMinutes < 390;
  const afterHadirCloses = session.role === 'student' && isToday && currentMinutes >= 480;

  const readOnly =
    attendanceClosed ||
    isGuest ||
    isGuru;

  const banner =
    ensureWeekendBanner();

  if (attendanceClosed) {
    banner.textContent = weekend
      ? '🚫 Sabtu dan Minggu libur — absensi tidak tersedia.'
      : `🚫 Libur sekolah ${currentSchoolClosure.startDate} sampai ${currentSchoolClosure.endDate} — absensi ditutup.`;
    banner.style.display = 'block';
  } else {
    banner.style.display = 'none';
  }
  updateSchoolHolidayAdmin(session, date);

  absenSubText.textContent =
    attendanceClosed
      ? (weekend ? 'Absensi tidak dapat diisi pada hari Sabtu dan Minggu.' : 'Absensi ditutup selama libur sekolah.')
      : beforeAttendanceOpens
        ? 'Absensi dibuka pukul 06.30 WITA. Setelah pukul 08.00, hanya Sakit dan Izin yang dapat dikirim.'
        : studentDateLocked
          ? 'Murid hanya dapat mengisi absensi untuk tanggal hari ini.'
        : isGuest
        ? 'Kamu login sebagai Tamu — bisa melihat kehadiran seluruh murid secara real-time, tapi tidak bisa mengubah apa pun.'
        : isAdmin
          ? 'Admin dapat melihat & mengubah kehadiran seluruh murid secara real-time. Status tersimpan otomatis ke server setiap kali ditandai.'
          : `Kamu masuk sebagai ${session.name}. Kamu hanya bisa menandai kehadiranmu sendiri — status tersimpan otomatis ke server.`;

  rekapBtn.style.display =
    ['admin', 'guru'].includes(session.role)
      ? 'inline-flex'
      : 'none';

  const visibleStudents =
    viewAll
      ? kelasLengkap
      : kelasLengkap.filter(
          student =>
            student.name
              .trim()
              .toLowerCase() ===
            session.name
              .trim()
              .toLowerCase()
        );

  absenList.innerHTML = '';

  visibleStudents.forEach(
    student => {
      const isMe =
        !viewAll &&
        student.name
          .trim()
          .toLowerCase() ===
          session.name
            .trim()
            .toLowerCase();

      const row =
        document.createElement(
          'div'
        );

      row.className =
        'absen-row stagger-item in' +
        (isMe ? ' me' : '');

      const num = Number.isInteger(student.attendanceNumber)
        ? String(student.attendanceNumber).padStart(2, '0')
        : '—';

      const current =
        dayData[
          student.name
        ] || '';

      const disabledAttr = status => (readOnly || studentDateLocked || beforeAttendanceOpens || (afterHadirCloses && !['S', 'I'].includes(status))) ? 'disabled' : '';

      const hasIzinNote =
        current === 'I';

      const hasSakitNote =
        current === 'S';

      row.innerHTML = `
        <div class="absen-num">${num}</div>

        <div class="absen-name">
          <b>${escapeHtml(student.name)}</b>
          ${
            student.jabatan
              ? `<span>${escapeHtml(student.jabatan)}</span>`
              : ''
          }
        </div>

        <div class="absen-btns">
          <button
            class="absen-btn ${
              current === 'H'
                ? 'active'
                : ''
            }"
            data-s="H"
            ${disabledAttr('H')}
          >
            Hadir
          </button>

          <button
            class="absen-btn ${
              current === 'S'
                ? 'active'
                : ''
            }"
            data-s="S"
            ${disabledAttr('S')}
          >
            Sakit
          </button>

          <button
            class="absen-btn ${
              current === 'I'
                ? 'active'
                : ''
            }"
            data-s="I"
            ${disabledAttr('I')}
          >
            Izin
          </button>

          <button
            class="absen-btn ${
              current === 'A'
                ? 'active'
                : ''
            }"
            data-s="A"
            ${disabledAttr('A')}
          >
            Alpa
          </button>

          ${
            canViewSiswaDetail() &&
            hasIzinNote
              ? `
                <button
                  type="button"
                  class="absen-izin-view-btn"
                >
                  🔍 Lihat Detail Izin
                </button>
              `
              : ''
          }

          ${
            canViewSiswaDetail() &&
            hasSakitNote
              ? `
                <button
                  type="button"
                  class="absen-sakit-view-btn"
                >
                  🔍 Lihat Detail Sakit
                </button>
              `
              : ''
          }
        </div>
      `;

      if (
        canViewSiswaDetail() &&
        hasIzinNote
      ) {
        row
          .querySelector(
            '.absen-izin-view-btn'
          )
          .addEventListener(
            'click',
            () => {
              openIzinViewModal(
                date,
                student
              );
            }
          );
      }

      if (
        canViewSiswaDetail() &&
        hasSakitNote
      ) {
        row
          .querySelector(
            '.absen-sakit-view-btn'
          )
          .addEventListener(
            'click',
            () => {
              openSakitViewModal(
                date,
                student
              );
            }
          );
      }

      row
        .querySelectorAll(
          '.absen-btn'
        )
        .forEach(btn => {
          btn.addEventListener(
            'click',
            async () => {
              if (readOnly) return;

              if (
                !isAdmin &&
                !isMe
              ) {
                return;
              }

              const status =
                btn.getAttribute(
                  'data-s'
                );

              const turningOn =
                dayData[
                  student.name
                ] !== status;

              const btnGroup =
                btn
                  .closest(
                    '.absen-btns'
                  )
                  .querySelectorAll(
                    '.absen-btn'
                  );

              if (
                status === 'I' &&
                turningOn
              ) {
                openIzinModal({
                  date,
                  student,
                  btnGroup
                });
                return;
              }

              if (
                status === 'S' &&
                turningOn
              ) {
                openSakitModal({
                  date,
                  student,
                  btnGroup
                });
                return;
              }

              btnGroup.forEach(
                b =>
                  b.disabled = true
              );

              let result;
              try {
                result = await saveAttendanceWithOfflineQueue({
                  date,
                  studentName: student.name,
                  status: turningOn ? status : null,
                  action: turningOn ? 'set' : 'delete'
                });
              } catch (e) {
                console.error('Gagal menyimpan absensi:', e);
                alert(
                  e.message || 'Gagal menyimpan absensi. Data tidak diubah menjadi Alpa. Coba lagi saat koneksi tersedia.'
                );
                paintAbsensi(date, currentSessionInfo());
                return;
              }

              try {
                if (turningOn) currentDayData[student.name] = status;
                else delete currentDayData[student.name];
                paintAbsensi(date, currentSessionInfo());

                if (
                  status === 'I' &&
                  !turningOn
                ) {
                  await Promise.allSettled(
                    [
                      izinDetailDocRef(
                        date,
                        student.name
                      ).delete(),

                      currentSessionInfo().role === 'admin'
                        ? legacyIzinDetailDocRef(date, student.name).delete()
                        : Promise.resolve()
                    ]
                  );
                }

                if (
                  status === 'S' &&
                  !turningOn
                ) {
                  await Promise.allSettled(
                    [
                      sakitDetailDocRef(
                        date,
                        student.name
                      ).delete(),

                      currentSessionInfo().role === 'admin'
                        ? legacySakitDetailDocRef(date, student.name).delete()
                        : Promise.resolve()
                    ]
                  );
                }

                if (result.queued) {
                  absenNote.textContent =
                    '📦 Absensi disimpan sementara. Akan tersinkron saat online.';

                  absenNote.classList.add(
                    'show'
                  );
                } else {
                  flashSaved(date);
                }
              } catch (e) {
                console.error(
                  'Absensi tersimpan, tetapi tampilan gagal diperbarui:',
                  e
                );
                absenNote.textContent =
                  'Absensi tersimpan. Muat ulang halaman jika status belum terlihat.';
                absenNote.classList.add('show');
              }
            }
          );
        });

      absenList.appendChild(row);
    }
  );

  updateSummary(
    dayData,
    viewAll,
    session
  );

  updateGeoPanels(
    date,
    session
  );
}

function updateSummary(
  dayData,
  viewAll,
  session
) {
  const scope =
    viewAll
      ? kelasLengkap
      : kelasLengkap.filter(
          student =>
            student.name
              .trim()
              .toLowerCase() ===
            session.name
              .trim()
              .toLowerCase()
        );

  const counts = {
    H: 0,
    S: 0,
    I: 0,
    A: 0
  };

  scope.forEach(student => {
    const status =
      dayData[
        student.name
      ];

    if (
      status &&
      counts[status] !==
        undefined
    ) {
      counts[status]++;
    }
  });

  const unset =
    scope.length -
    (
      counts.H +
      counts.S +
      counts.I +
      counts.A
    );

  document.getElementById(
    'cntH'
  ).textContent =
    counts.H;

  document.getElementById(
    'cntS'
  ).textContent =
    counts.S;

  document.getElementById(
    'cntI'
  ).textContent =
    counts.I;

  document.getElementById(
    'cntA'
  ).textContent =
    counts.A;

  document.getElementById(
    'cntU'
  ).textContent =
    unset;
}

let flashTimer;

function flashSaved(date) {
  absenNote.textContent =
    `Tersimpan otomatis ke server · ${date}`;

  absenNote.classList.add(
    'show'
  );

  clearTimeout(
    flashTimer
  );

  flashTimer =
    setTimeout(
      () =>
        absenNote.classList.remove(
          'show'
        ),
      1600
    );
}

function writeNotifikasi(
  type,
  studentName,
  date
) {
  const classId =
    getActiveClassId();

  if (!classId) return;

  db.collection(
    'notifikasi'
  )
    .add({
      type,
      studentName,
      date,
      classId,
      createdAtMs:
        Date.now(),
      createdAt:
        firebase.firestore.FieldValue.serverTimestamp()
    })
    .catch(e =>
      console.error(
        'notifikasi:',
        e
      )
    );
}

const izinModal =
  document.getElementById(
    'izinModal'
  );

const izinModalTitle =
  document.getElementById(
    'izinModalTitle'
  );

const izinTextInput =
  document.getElementById(
    'izinTextInput'
  );

const izinPhotoInput =
  document.getElementById(
    'izinPhotoInput'
  );

const izinPhotoPreview =
  document.getElementById(
    'izinPhotoPreview'
  );

const izinPhotoPreviewImg =
  document.getElementById(
    'izinPhotoPreviewImg'
  );

const izinError =
  document.getElementById(
    'izinError'
  );

const izinSubmitBtn =
  document.getElementById(
    'izinSubmit'
  );

const izinCancelBtn =
  document.getElementById(
    'izinCancel'
  );

const izinCloseBtn =
  document.getElementById(
    'izinClose'
  );

let izinPendingCtx =
  null;

let izinPendingPhotoDataUrl =
  null;

function resetIzinForm() {
  izinTextInput.value = '';
  izinPhotoInput.value = '';
  izinPhotoPreview.style.display =
    'none';
  izinPhotoPreviewImg.src = '';
  izinError.textContent = '';
  izinPendingPhotoDataUrl =
    null;

  izinSubmitBtn.disabled =
    false;

  izinSubmitBtn.textContent =
    'Kirim & Tandai Izin';
}

function openIzinModal(ctx) {
  resetIzinForm();

  izinPendingCtx =
    ctx;

  izinModalTitle.textContent =
    `Isi Keterangan Izin — ${ctx.student.name}`;

  izinModal.classList.add(
    'open'
  );
}

function closeIzinModal() {
  izinModal.classList.remove(
    'open'
  );

  if (
    izinPendingCtx &&
    izinPendingCtx.btnGroup
  ) {
    izinPendingCtx.btnGroup.forEach(
      btn => {
        btn.disabled = false;
      }
    );
  }

  izinPendingCtx =
    null;
}

function compressImageFile(
  file,
  maxDim,
  quality
) {
  return new Promise(
    (resolve, reject) => {
      if (
        !file ||
        !file.type ||
        !file.type.startsWith(
          'image/'
        )
      ) {
        reject(
          new Error(
            'File yang dipilih bukan gambar.'
          )
        );
        return;
      }

      const reader =
        new FileReader();

      reader.onerror =
        () =>
          reject(
            new Error(
              'Gagal membaca file.'
            )
          );

      reader.onload = () => {
        const img =
          new Image();

        img.onerror =
          () =>
            reject(
              new Error(
                'Gagal memuat gambar.'
              )
            );

        img.onload = () => {
          let {
            width,
            height
          } = img;

          if (
            width >
              height &&
            width >
              maxDim
          ) {
            height =
              Math.round(
                height *
                  (maxDim /
                    width)
              );

            width =
              maxDim;
          } else if (
            height >
            maxDim
          ) {
            width =
              Math.round(
                width *
                  (maxDim /
                    height)
              );

            height =
              maxDim;
          }

          const canvas =
            document.createElement(
              'canvas'
            );

          canvas.width =
            width;

          canvas.height =
            height;

          canvas
            .getContext('2d')
            .drawImage(
              img,
              0,
              0,
              width,
              height
            );

          resolve(
            canvas.toDataURL(
              'image/jpeg',
              quality
            )
          );
        };

        img.src =
          reader.result;
      };

      reader.readAsDataURL(
        file
      );
    }
  );
}

izinPhotoInput.addEventListener(
  'change',
  async () => {
    const file =
      izinPhotoInput.files &&
      izinPhotoInput.files[0];

    if (!file) return;

    izinError.textContent =
      '';

    izinPhotoPreview.style.display =
      'none';

    try {
      const dataUrl =
        await compressImageFile(
          file,
          640,
          0.55
        );

      izinPendingPhotoDataUrl =
        dataUrl;

      izinPhotoPreviewImg.src =
        dataUrl;

      izinPhotoPreview.style.display =
        'block';
    } catch (e) {
      console.error(e);

      izinPendingPhotoDataUrl =
        null;

      izinError.textContent =
        'Gagal memproses foto. Coba pilih foto lain.';
    }
  }
);

izinSubmitBtn.addEventListener(
  'click',
  async () => {
    if (!izinPendingCtx)
      return;

    const text =
      izinTextInput.value.trim();

    if (!text) {
      izinError.textContent =
        'Keterangan wajib diisi.';
      return;
    }

    if (
      !izinPendingPhotoDataUrl
    ) {
      izinError.textContent =
        'Foto bukti wajib dilampirkan.';
      return;
    }

    izinError.textContent =
      '';

    izinSubmitBtn.disabled =
      true;

    izinSubmitBtn.textContent =
      'Mengirim...';

    const {
      date,
      student
    } = izinPendingCtx;

    const session =
      currentSessionInfo();

    try {
      const detail = {
        text,
        photo:
          izinPendingPhotoDataUrl,
        by:
          session.name ||
          student.name,
        at:
          Date.now()
      };

      const result =
        await saveAttendanceWithOfflineQueue(
          {
            date,
            studentName:
              student.name,
            status: 'I',
            action: 'set',
            detail
          }
        );

      currentDayData[student.name] = 'I';
      paintAbsensi(date, session);
      if (!result.queued) {
        await izinDetailDocRef(
          date,
          student.name
        ).set(detail);

        writeNotifikasi(
          'izin',
          student.name,
          date
        );
      }

      flashSaved(date);
      closeIzinModal();
    } catch (e) {
      console.error(e);

      izinError.textContent =
        'Gagal menyimpan. Data tetap tidak dianggap Alpa. Coba lagi saat koneksi tersedia.';

      izinSubmitBtn.disabled =
        false;

      izinSubmitBtn.textContent =
        'Kirim & Tandai Izin';
    }
  }
);

izinCancelBtn.addEventListener(
  'click',
  closeIzinModal
);

izinCloseBtn.addEventListener(
  'click',
  closeIzinModal
);

izinModal.addEventListener(
  'click',
  e => {
    if (
      e.target ===
      izinModal
    ) {
      closeIzinModal();
    }
  }
);

const izinViewModal =
  document.getElementById(
    'izinViewModal'
  );

const izinViewClose =
  document.getElementById(
    'izinViewClose'
  );

const izinViewName =
  document.getElementById(
    'izinViewName'
  );

const izinViewDate =
  document.getElementById(
    'izinViewDate'
  );

const izinViewStatus =
  document.getElementById(
    'izinViewStatus'
  );

const izinViewText =
  document.getElementById(
    'izinViewText'
  );

const izinViewPhoto =
  document.getElementById(
    'izinViewPhoto'
  );

async function openIzinViewModal(
  date,
  student
) {
  if (
    !canViewSiswaDetail()
  ) {
    return;
  }

  izinViewName.textContent =
    student.name;

  izinViewDate.textContent =
    date;

  izinViewStatus.style.display =
    'block';

  izinViewStatus.textContent =
    'Memuat...';

  izinViewText.style.display =
    'none';

  izinViewPhoto.style.display =
    'none';

  izinViewModal.classList.add(
    'open'
  );

  try {
    let snap =
      await izinDetailDocRef(
        date,
        student.name
      ).get();

    if (!snap.exists && currentSessionInfo().role === 'admin') {
      snap =
        await legacyIzinDetailDocRef(
          date,
          student.name
        ).get();
    }

    if (!snap.exists) {
      izinViewStatus.textContent =
        'Belum ada keterangan/foto tersimpan untuk izin ini.';
      return;
    }

    const data =
      snap.data();

    izinViewStatus.style.display =
      'none';

    izinViewText.textContent =
      data.text ||
      '(tanpa keterangan)';

    izinViewText.style.display =
      'block';

    if (data.photo) {
      izinViewPhoto.src =
        data.photo;

      izinViewPhoto.style.display =
        'block';
    }
  } catch (e) {
    console.error(e);

    izinViewStatus.textContent =
      'Gagal memuat detail izin. Cek koneksi internet.';
  }
}

izinViewClose.addEventListener(
  'click',
  () =>
    izinViewModal.classList.remove(
      'open'
    )
);

izinViewModal.addEventListener(
  'click',
  e => {
    if (
      e.target ===
      izinViewModal
    ) {
      izinViewModal.classList.remove(
        'open'
      );
    }
  }
);

const sakitModal =
  document.getElementById('sakitModal');

const sakitModalTitle =
  document.getElementById('sakitModalTitle');

const sakitTextInput =
  document.getElementById('sakitTextInput');

const sakitPhotoInput =
  document.getElementById('sakitPhotoInput');

const sakitPhotoPreview =
  document.getElementById('sakitPhotoPreview');

const sakitPhotoPreviewImg =
  document.getElementById('sakitPhotoPreviewImg');

const sakitError =
  document.getElementById('sakitError');

const sakitSubmitBtn =
  document.getElementById('sakitSubmit');

const sakitCancelBtn =
  document.getElementById('sakitCancel');

const sakitCloseBtn =
  document.getElementById('sakitClose');

let sakitPendingCtx = null;
let sakitPendingPhotoDataUrl = null;

function resetSakitForm() {
  sakitTextInput.value = '';
  sakitPhotoInput.value = '';
  sakitPhotoPreview.style.display = 'none';
  sakitPhotoPreviewImg.src = '';
  sakitError.textContent = '';
  sakitPendingPhotoDataUrl = null;

  sakitSubmitBtn.disabled = false;
  sakitSubmitBtn.textContent =
    'Kirim & Tandai Sakit';
}

function openSakitModal(ctx) {
  resetSakitForm();

  sakitPendingCtx = ctx;

  sakitModalTitle.textContent =
    `Isi Keterangan Sakit — ${ctx.student.name}`;

  sakitModal.classList.add('open');
}

function closeSakitModal() {
  sakitModal.classList.remove('open');

  if (
    sakitPendingCtx &&
    sakitPendingCtx.btnGroup
  ) {
    sakitPendingCtx.btnGroup.forEach(
      btn => {
        btn.disabled = false;
      }
    );
  }

  sakitPendingCtx = null;
}

sakitPhotoInput.addEventListener(
  'change',
  async () => {
    const file =
      sakitPhotoInput.files &&
      sakitPhotoInput.files[0];

    if (!file) return;

    sakitError.textContent = '';
    sakitPhotoPreview.style.display = 'none';

    try {
      const dataUrl =
        await compressImageFile(
          file,
          640,
          0.55
        );

      sakitPendingPhotoDataUrl =
        dataUrl;

      sakitPhotoPreviewImg.src =
        dataUrl;

      sakitPhotoPreview.style.display =
        'block';
    } catch (e) {
      console.error(e);

      sakitPendingPhotoDataUrl =
        null;

      sakitError.textContent =
        'Gagal memproses foto. Coba pilih foto lain.';
    }
  }
);

sakitSubmitBtn.addEventListener(
  'click',
  async () => {
    if (!sakitPendingCtx) return;

    const text =
      sakitTextInput.value.trim();

    if (!text) {
      sakitError.textContent =
        'Keterangan wajib diisi.';
      return;
    }

    if (!sakitPendingPhotoDataUrl) {
      sakitError.textContent =
        'Foto bukti wajib dilampirkan.';
      return;
    }

    sakitError.textContent = '';
    sakitSubmitBtn.disabled = true;
    sakitSubmitBtn.textContent =
      'Mengirim...';

    const {
      date,
      student
    } = sakitPendingCtx;

    const session =
      currentSessionInfo();

    try {
      const detail = {
        text,
        photo:
          sakitPendingPhotoDataUrl,
        by:
          session.name ||
          student.name,
        at: Date.now()
      };

      const result =
        await saveAttendanceWithOfflineQueue({
          date,
          studentName:
            student.name,
          status: 'S',
          action: 'set',
          detail
        });

      currentDayData[student.name] = 'S';
      paintAbsensi(date, session);
      if (!result.queued) {
        await sakitDetailDocRef(
          date,
          student.name
        ).set(detail);

        writeNotifikasi(
          'sakit',
          student.name,
          date
        );
      }

      flashSaved(date);
      closeSakitModal();
    } catch (e) {
      console.error(e);

      sakitError.textContent =
        'Gagal menyimpan. Data tetap tidak dianggap Alpa. Coba lagi saat koneksi tersedia.';

      sakitSubmitBtn.disabled = false;
      sakitSubmitBtn.textContent =
        'Kirim & Tandai Sakit';
    }
  }
);

sakitCancelBtn.addEventListener(
  'click',
  closeSakitModal
);

sakitCloseBtn.addEventListener(
  'click',
  closeSakitModal
);

sakitModal.addEventListener(
  'click',
  e => {
    if (e.target === sakitModal) {
      closeSakitModal();
    }
  }
);

const sakitViewModal =
  document.getElementById(
    'sakitViewModal'
  );

const sakitViewClose =
  document.getElementById(
    'sakitViewClose'
  );

const sakitViewName =
  document.getElementById(
    'sakitViewName'
  );

const sakitViewDate =
  document.getElementById(
    'sakitViewDate'
  );

const sakitViewStatus =
  document.getElementById(
    'sakitViewStatus'
  );

const sakitViewText =
  document.getElementById(
    'sakitViewText'
  );

const sakitViewPhoto =
  document.getElementById(
    'sakitViewPhoto'
  );

async function openSakitViewModal(
  date,
  student
) {
  if (!canViewSiswaDetail()) {
    return;
  }

  sakitViewName.textContent =
    student.name;

  sakitViewDate.textContent =
    date;

  sakitViewStatus.style.display =
    'block';

  sakitViewStatus.textContent =
    'Memuat...';

  sakitViewText.style.display =
    'none';

  sakitViewPhoto.style.display =
    'none';

  sakitViewModal.classList.add(
    'open'
  );

  try {
    let snap =
      await sakitDetailDocRef(
        date,
        student.name
      ).get();

    if (!snap.exists && currentSessionInfo().role === 'admin') {
      snap =
        await legacySakitDetailDocRef(
          date,
          student.name
        ).get();
    }

    if (!snap.exists) {
      sakitViewStatus.textContent =
        'Belum ada keterangan/foto tersimpan untuk sakit ini.';
      return;
    }

    const data =
      snap.data();

    sakitViewStatus.style.display =
      'none';

    sakitViewText.textContent =
      data.text ||
      '(tanpa keterangan)';

    sakitViewText.style.display =
      'block';

    if (data.photo) {
      sakitViewPhoto.src =
        data.photo;

      sakitViewPhoto.style.display =
        'block';
    }
  } catch (e) {
    console.error(e);

    sakitViewStatus.textContent =
      'Gagal memuat detail sakit. Cek koneksi internet.';
  }
}

sakitViewClose.addEventListener(
  'click',
  () =>
    sakitViewModal.classList.remove(
      'open'
    )
);

sakitViewModal.addEventListener(
  'click',
  e => {
    if (
      e.target ===
      sakitViewModal
    ) {
      sakitViewModal.classList.remove(
        'open'
      );
    }
  }
);

const notifPanel =
  document.getElementById(
    'notifPanel'
  );

const notifBadge =
  document.getElementById(
    'notifBadge'
  );

const notifList =
  document.getElementById(
    'notifList'
  );

const notifEmpty =
  document.getElementById(
    'notifEmpty'
  );

const NOTIF_MAX_AGE_MS =
  3 * 24 * 60 * 60 * 1000;

function timeAgoLabel(ms) {
  const diff =
    Date.now() - ms;

  const hours =
    Math.floor(
      diff / 3600000
    );

  if (hours < 1) {
    return 'baru saja';
  }

  if (hours < 24) {
    return `${hours} jam lalu`;
  }

  const days =
    Math.floor(
      hours / 24
    );

  return days === 1
    ? 'kemarin'
    : `${days} hari lalu`;
}

function renderNotifikasi(snap) {
  notifList.innerHTML = '';

  const session =
    currentSessionInfo();

  const activeClassId =
    getActiveClassId(session);

  const docs = [];

  snap.forEach(doc => {
    const d = doc.data();

    const visible =
      d.classId
        ? (
            d.classId === 'ALL' ||
            d.classId === activeClassId
          )
        : session.role === 'admin';

    if (visible) {
      docs.push({
        id: doc.id,
        ...d
      });
    }
  });

  notifBadge.textContent =
    docs.length;

  if (docs.length === 0) {
    notifEmpty.style.display =
      'block';
    return;
  }

  notifEmpty.style.display =
    'none';

  docs.forEach(d => {
    const typeLabel =
      d.type === 'sakit'
        ? 'sakit'
        : d.type === 'keluar'
          ? 'keluar area sebelum jam pulang'
          : 'izin';

    const typeIcon =
      d.type === 'sakit'
        ? '🩹'
        : d.type === 'keluar'
          ? '🚨'
          : '📄';

    const item =
      document.createElement(
        'div'
      );

    item.className =
      `notif-item ${d.type}`;

    const icon = document.createElement('span');
    icon.className = 'notif-icon';
    icon.textContent = typeIcon;

    const body = document.createElement('div');
    body.className = 'notif-body';

    const name = document.createElement('div');
    name.className = 'notif-name';
    name.textContent = `${d.studentName || '-'}${typeLabel}`;

    const meta = document.createElement('div');
    meta.className = 'notif-meta';
    meta.textContent = `${d.date || ''} · ${timeAgoLabel(
      d.createdAtMs || 0
    )}`;

    body.append(name, meta);
    item.append(icon, body);

    item.addEventListener(
      'click',
      () => {
        const studentObj = {
          name: d.studentName
        };

        if (
          d.type === 'sakit'
        ) {
          openSakitViewModal(
            d.date,
            studentObj
          );
        } else if (
          d.type === 'izin'
        ) {
          openIzinViewModal(
            d.date,
            studentObj
          );
        }
      }
    );

    notifList.appendChild(item);
  });
}

let unsubscribeNotif = null;
let notifRefreshTimer = null;

function listenNotifikasi() {
  if (unsubscribeNotif) {
    unsubscribeNotif();
    unsubscribeNotif = null;
  }

  const cutoff =
    Date.now() -
    NOTIF_MAX_AGE_MS;

  unsubscribeNotif =
    (() => {
      const session = currentSessionInfo();
      let query = db.collection('notifikasi');

      // Admin has a global claim. Other roles must constrain the query to a
      // class they are allowed to see; Firestore Rules do not filter results.
      if (session.role !== 'admin') {
        const classId = getActiveClassId(session);
        if (!classId) return null;
        query = query.where('classId', '==', classId);
      }

      return query
      .where(
        'createdAtMs',
        '>=',
        cutoff
      )
      .orderBy(
        'createdAtMs',
        'desc'
      )
      .limit(30)
      .onSnapshot(
        renderNotifikasi,
        err =>
          console.error(
            'notifikasi:',
            err
          )
      );
    })();
}

function updateNotifPanelVisibility() {
  if (!notifPanel) return;

  const show =
    canViewSiswaDetail();

  notifPanel.style.display =
    show ? 'block' : 'none';

  if (show) {
    listenNotifikasi();

    if (!notifRefreshTimer) {
      notifRefreshTimer =
        setInterval(
          listenNotifikasi,
          60 * 60 * 1000
        );
    }
  } else {
    if (unsubscribeNotif) {
      unsubscribeNotif();
      unsubscribeNotif = null;
    }

    if (notifRefreshTimer) {
      clearInterval(
        notifRefreshTimer
      );

      notifRefreshTimer = null;
    }
  }
}

const rekapBtn =
  document.getElementById(
    'rekapBtn'
  );

const rekapModal =
  document.getElementById(
    'rekapModal'
  );

const rekapClose =
  document.getElementById(
    'rekapClose'
  );

const rekapTitle =
  document.getElementById(
    'rekapTitle'
  );

const rekapLoading =
  document.getElementById(
    'rekapLoading'
  );

const rekapTableWrap =
  document.getElementById(
    'rekapTableWrap'
  );

const rekapTbody =
  document.getElementById(
    'rekapTbody'
  );

const rekapEmpty =
  document.getElementById(
    'rekapEmpty'
  );

const rekapDownload =
  document.getElementById(
    'rekapDownload'
  );

const rekapDaysNote =
  document.getElementById(
    'rekapDaysNote'
  );

const rekapDownloadPdfBtn =
  document.getElementById(
    'rekapDownloadPdf'
  );

let rekapCurrentData = null;

function daysInMonth(y, m) {
  return new Date(
    y,
    m,
    0
  ).getDate();
}

async function openRekapLegacy() {
  const session =
    currentSessionInfo();

  if (
    session.role !== 'admin'
  ) {
    return;
  }

  const monthVal =
    (absenDateInput.value || todayStr()).slice(0, 7);

  const [
    y,
    m
  ] =
    monthVal
      .split('-')
      .map(Number);

  rekapTitle.textContent =
    `${bulanNama[m - 1]} ${y}`;

  rekapDaysNote.textContent =
    '';

  rekapCurrentData =
    null;

  rekapModal.classList.add(
    'open'
  );

  rekapLoading.style.display =
    'block';

  rekapLoading.textContent =
    'Memuat data...';

  rekapTableWrap.style.display =
    'none';

  rekapEmpty.style.display =
    'none';

  rekapDownload.disabled =
    true;

  rekapDownloadPdfBtn.disabled =
    true;

  const classId =
    getActiveClassId(
      session
    );

  if (!classId) {
    rekapLoading.style.display =
      'none';

    rekapEmpty.textContent =
      'Kelas aktif belum tersedia.';

    rekapEmpty.style.display =
      'block';

    return;
  }

  try {
    const result = await sendClassInfoAction('attendance-month', { month: monthVal });
    const recordedSnapshots = Array.isArray(result.days) ? result.days : [];

    rekapLoading.style.display =
      'none';

    if (recordedSnapshots.length === 0) {
      rekapEmpty.textContent =
        'Belum ada data absensi tercatat pada bulan ini.';

      rekapEmpty.style.display =
        'block';

      return;
    }

    const recordedDays =
      recordedSnapshots.length;

    const counts = {};

    kelasLengkap.forEach(
      student => {
        counts[
          student.name
        ] = {
          H: 0,
          S: 0,
          I: 0,
          A: 0
        };
      }
    );

    recordedSnapshots.forEach(snapshot => {
      const dayData = snapshot.data || {};

      kelasLengkap.forEach(
        student => {
          const status =
            dayData[
              student.name
            ];

          if (
            status &&
            counts[
              student.name
            ][status] !==
              undefined
          ) {
            counts[
              student.name
            ][status]++;
          }
        }
      );
    });

    rekapTbody.innerHTML =
      '';

    const rowsForCsv =
      [];

    kelasLengkap.forEach(
      student => {
        const c =
          counts[
            student.name
          ];

        const tercatat =
          c.H +
          c.S +
          c.I +
          c.A;

        const belum =
          Math.max(
            recordedDays -
              tercatat,
            0
          );

        const pct =
          recordedDays > 0
            ? Math.round(
                (c.H /
                  recordedDays) *
                  100
              )
            : 0;

        const tr =
          document.createElement(
            'tr'
          );

        tr.innerHTML = `
          <td>
            ${Number.isInteger(student.attendanceNumber)
              ? String(student.attendanceNumber).padStart(2, '0')
              : '—'}
          </td>

          <td>
            ${escapeHtml(student.name)}
            ${
              student.jabatan
                ? `
                  <span class="rekap-jab">
                    ${escapeHtml(student.jabatan)}
                  </span>
                `
                : ''
            }
          </td>

          <td class="c-h">
            ${c.H}
          </td>

          <td class="c-s">
            ${c.S}
          </td>

          <td class="c-i">
            ${c.I}
          </td>

          <td class="c-a">
            ${c.A}
          </td>

          <td>
            ${belum}
          </td>

          <td>
            ${pct}%
          </td>
        `;

        rekapTbody.appendChild(
          tr
        );

        rowsForCsv.push({
          no: Number.isInteger(student.attendanceNumber)
            ? student.attendanceNumber
            : '',
          nama: student.name,
          H: c.H,
          S: c.S,
          I: c.I,
          A: c.A,
          belum,
          pct
        });
      }
    );

    rekapTableWrap.style.display =
      'block';

    rekapDaysNote.textContent =
      `${recordedDays} hari tercatat dari ${daysInMonth(
        y,
        m
      )} hari total di bulan ini.`;

    rekapDownload.disabled =
      false;

    rekapDownloadPdfBtn.disabled =
      false;

    rekapCurrentData = {
      monthLabel:
        `${bulanNama[
          m - 1
        ]}_${y}`.toLowerCase(),

      rows:
        rowsForCsv
    };
  } catch (e) {
    console.error(e);

    rekapLoading.style.display =
      'none';

    rekapEmpty.textContent =
      'Gagal memuat data rekap. Cek koneksi internet lalu coba lagi.';

    rekapEmpty.style.display =
      'block';
  }
}

const rekapScope = document.getElementById('rekapScope');
const rekapClass = document.getElementById('rekapClass');
const rekapGrade = document.getElementById('rekapGrade');
const rekapPeriod = document.getElementById('rekapPeriod');
const rekapMonth = document.getElementById('rekapMonth');
const rekapSemester = document.getElementById('rekapSemester');
const rekapClassField = document.getElementById('rekapClassField');
const rekapGradeField = document.getElementById('rekapGradeField');
const rekapMonthField = document.getElementById('rekapMonthField');
const rekapSemesterField = document.getElementById('rekapSemesterField');
const rekapApply = document.getElementById('rekapApply');

function updateRekapFilters() {
  const gradeScope = rekapScope.value === 'grade';
  rekapClassField.hidden = gradeScope;
  rekapGradeField.hidden = !gradeScope;
  rekapMonthField.hidden = rekapPeriod.value !== 'month';
  rekapSemesterField.hidden = rekapPeriod.value !== 'semester';
}

function initializeRekapFilters() {
  const classes = [];
  for (let grade = 7; grade <= 9; grade++) {
    for (let letter = 0; letter < 10; letter++) classes.push(`${grade}${String.fromCharCode(65 + letter)}`);
  }
  rekapClass.innerHTML = classes.map(classId => `<option value="${classId}">Kelas ${classId}</option>`).join('');
  const activeClass = getActiveClassId(currentSessionInfo());
  if (classes.includes(activeClass)) rekapClass.value = activeClass;
  const now = new Date();
  rekapMonth.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  rekapSemester.innerHTML = [now.getFullYear(), now.getFullYear() - 1]
    .flatMap(year => [1, 2].map(term => `<option value="${year}-${term}">Semester ${term} · ${year}</option>`)).join('');
  rekapSemester.value = `${now.getFullYear()}-${now.getMonth() < 6 ? 1 : 2}`;
  updateRekapFilters();
}

async function loadRekap() {
  if (!['admin', 'guru'].includes(currentSessionInfo().role)) return;
  const scope = rekapScope.value;
  const period = rekapPeriod.value;
  const selectedClass = rekapClass.value;
  const grade = rekapGrade.value;
  const date = absenDateInput.value || todayStr();
  const month = rekapMonth.value;
  const semester = rekapSemester.value;
  rekapCurrentData = null;
  rekapModal.classList.add('open');
  rekapLoading.style.display = 'block';
  rekapLoading.textContent = 'Memuat data rekap…';
  rekapTableWrap.style.display = 'none';
  rekapEmpty.style.display = 'none';
  rekapDownload.disabled = true;
  rekapDownloadPdfBtn.disabled = true;
  try {
    const token = window.AventraAuth?.getToken?.();
    if (!token) throw new Error('Sesi login tidak ditemukan. Masuk kembali.');
    const response = await fetch(`${window.AventraAuth.getApiBase()}/.netlify/functions/class-data`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: 'attendance-recap', scope, period, selectedClass, grade, date, month, semester })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.ok) throw new Error(result.error || 'Rekap gagal dimuat.');
    const students = Array.isArray(result.students) ? result.students : [];
    const dayCounts = result.recordedDaysByClass || {};
    const scopeName = scope === 'grade' ? `Angkatan kelas ${grade}` : `Kelas ${selectedClass}`;
    const periodName = period === 'day' ? `Tanggal ${date}` : period === 'month'
      ? new Date(`${month}-01T00:00:00`).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })
      : `Semester ${semester.endsWith('-1') ? '1' : '2'} · ${semester.slice(0, 4)}`;
    rekapTitle.textContent = `Rekap ${scopeName} · ${periodName}`;
    rekapLoading.style.display = 'none';
    if (!students.length) {
      rekapEmpty.textContent = 'Belum ada data murid aktif pada pilihan ini.';
      rekapEmpty.style.display = 'block';
      return;
    }
    rekapTbody.innerHTML = '';
    const rows = [];
    students.forEach(student => {
      const counts = { H: Number(student.H) || 0, S: Number(student.S) || 0, I: Number(student.I) || 0, A: Number(student.A) || 0 };
      const days = Number(dayCounts[student.classId]) || 0;
      const recorded = counts.H + counts.S + counts.I + counts.A;
      const belum = Math.max(days - recorded, 0);
      const pct = days ? Math.round(counts.H / days * 100) : 0;
      const tr = document.createElement('tr');
      const attendanceNumber = Number.isInteger(student.attendanceNumber)
        ? student.attendanceNumber
        : '—';
      const cells = [String(attendanceNumber).padStart(2, '0'), student.classId, student.name, counts.H, counts.S, counts.I, counts.A, belum, `${pct}%`];
      cells.forEach((value, cellIndex) => {
        const td = document.createElement('td');
        td.textContent = String(value);
        if (cellIndex >= 3 && cellIndex <= 6) td.className = ['c-h', 'c-s', 'c-i', 'c-a'][cellIndex - 3];
        tr.appendChild(td);
      });
      rekapTbody.appendChild(tr);
      rows.push({ no: attendanceNumber, kelas: student.classId, nama: student.name, ...counts, belum, pct });
    });
    rekapTableWrap.style.display = 'block';
    rekapDaysNote.textContent = scope === 'grade'
      ? `${result.recordedDays || 0} catatan kelas-hari; jumlah hari dihitung per kelas.`
      : `${result.recordedDays || 0} hari absensi tercatat.`;
    rekapDownload.disabled = false;
    rekapDownloadPdfBtn.disabled = false;
    rekapCurrentData = {
      monthLabel: `${scope === 'grade' ? `angkatan-${grade}` : `kelas-${selectedClass}`}-${period}-${period === 'day' ? date : period === 'month' ? month : semester}`,
      rows
    };
  } catch (error) {
    console.error(error);
    rekapLoading.style.display = 'none';
    rekapEmpty.textContent = error.message || 'Gagal memuat rekap. Cek koneksi lalu coba lagi.';
    rekapEmpty.style.display = 'block';
  }
}

function openRekap() {
  initializeRekapFilters();
  loadRekap();
}

rekapScope.addEventListener('change', updateRekapFilters);
rekapPeriod.addEventListener('change', updateRekapFilters);
rekapApply.addEventListener('click', loadRekap);

rekapBtn.addEventListener(
  'click',
  openRekap
);

rekapClose.addEventListener(
  'click',
  () =>
    rekapModal.classList.remove(
      'open'
    )
);

rekapModal.addEventListener(
  'click',
  e => {
    if (
      e.target ===
      rekapModal
    ) {
      rekapModal.classList.remove(
        'open'
      );
    }
  }
);

document.addEventListener(
  'keydown',
  e => {
    if (
      e.key === 'Escape'
    ) {
      rekapModal.classList.remove(
        'open'
      );
    }
  }
);

rekapDownload.addEventListener(
  'click',
  () => {
    if (!rekapCurrentData)
      return;

    const header = [
      'No',
      'Kelas',
      'Nama',
      'Hadir',
      'Sakit',
      'Izin',
      'Alpa',
      'Belum Tercatat',
      '% Hadir'
    ];

    const lines = [
      header.join(',')
    ];

    rekapCurrentData.rows.forEach(
      row => {
        lines.push(
          [
            row.no,
            row.kelas,
            `"${String(row.nama).replace(/"/g, '""')}"`,
            row.H,
            row.S,
            row.I,
            row.A,
            row.belum,
            `${row.pct}%`
          ].join(',')
        );
      }
    );

    const csvContent =
      lines.join('\r\n');

    const blob =
      new Blob(
        [
          '\ufeff' +
          csvContent
        ],
        {
          type:
            'text/csv;charset=utf-8;'
        }
      );

    const url =
      URL.createObjectURL(
        blob
      );

    const a =
      document.createElement(
        'a'
      );

    a.href = url;

    a.download =
      `rekap-absensi-${rekapCurrentData.monthLabel}.csv`;

    document.body.appendChild(
      a
    );

    a.click();

    document.body.removeChild(
      a
    );

    URL.revokeObjectURL(
      url
    );
  }
);

rekapDownloadPdfBtn.addEventListener(
  'click',
  async () => {
    if (!rekapCurrentData) return;
    try {
      if (!window.jspdf) {
        await loadScriptOnce('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
        await loadScriptOnce('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js');
      }
    } catch {
      alert('Fitur PDF gagal dimuat. Coba lagi setelah koneksi stabil.');
      return;
    }

    const {
      jsPDF
    } = window.jspdf;

    const doc =
      new jsPDF();

    doc.setFontSize(14);

    doc.text(
      'Rekap Absensi - Aventra Class',
      14,
      16
    );

    doc.setFontSize(10);

    doc.text(
      rekapTitle.textContent,
      14,
      23
    );

    doc.autoTable({
      startY: 28,

      head: [[
        'No',
        'Kelas',
        'Nama',
        'Hadir',
        'Sakit',
        'Izin',
        'Alpa',
        'Belum',
        '% Hadir'
      ]],

      body:
        rekapCurrentData.rows.map(
          row => [
            row.no,
            row.kelas,
            row.nama,
            row.H,
            row.S,
            row.I,
            row.A,
            row.belum,
            `${row.pct}%`
          ]
        ),

      styles: {
        fontSize: 9
      },

      headStyles: {
        fillColor: [
          242,
          183,
          5
        ],

        textColor: [
          10,
          13,
          26
        ]
      }
    });

    doc.save(
      `rekap-absensi-${rekapCurrentData.monthLabel}.pdf`
    );
  }
);

const absenResetBtn =
  document.getElementById('absenReset');

const absenDateInput =
  document.getElementById('absenDate');

const schoolHolidayDuration = document.getElementById('schoolHolidayDuration');
const schoolHolidayEndField = document.getElementById('schoolHolidayEndField');
const schoolHolidayStart = document.getElementById('schoolHolidayStart');
const schoolHolidayEnd = document.getElementById('schoolHolidayEnd');
const schoolHolidayStatus = document.getElementById('schoolHolidayStatus');
const schoolHolidayClear = document.getElementById('schoolHolidayClear');

function updateSchoolHolidayAdmin(session, date) {
  const panel = document.getElementById('schoolHolidayAdmin');
  if (!panel) return;
  panel.hidden = session?.role !== 'admin';
  if (panel.hidden) return;
  if (schoolHolidayStart && !schoolHolidayStart.value) schoolHolidayStart.value = date || todayStr();
  const closure = currentSchoolClosure;
  const applies = Boolean(closure && closure.startDate <= date && date <= closure.endDate);
  if (schoolHolidayStatus) {
    schoolHolidayStatus.textContent = closure
      ? `Jadwal libur tersimpan: ${closure.startDate} sampai ${closure.endDate}${applies ? ' (tanggal ini libur)' : ''}.`
      : 'Belum ada jadwal libur aktif.';
  }
  if (schoolHolidayClear) schoolHolidayClear.hidden = !closure;
}

schoolHolidayDuration?.addEventListener('change', () => {
  if (schoolHolidayEndField) schoolHolidayEndField.hidden = schoolHolidayDuration.value !== 'custom';
});

function addDaysToDate(value, days) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

document.getElementById('schoolHolidaySave')?.addEventListener('click', async event => {
  if (currentSessionInfo().role !== 'admin') return;
  const button = event.currentTarget;
  const startDate = schoolHolidayStart?.value || absenDateInput.value || todayStr();
  if (schoolHolidayStart && !schoolHolidayStart.value) schoolHolidayStart.value = startDate;
  let endDate = startDate;
  if (schoolHolidayDuration?.value === 'week') endDate = addDaysToDate(startDate, 6);
  if (schoolHolidayDuration?.value === 'month') {
    const start = new Date(`${startDate}T00:00:00.000Z`);
    const year = start.getUTCFullYear();
    const month = start.getUTCMonth();
    const day = start.getUTCDate();
    const nextMonth = new Date(Date.UTC(year, month + 1, 1));
    const targetDay = Math.min(day, new Date(Date.UTC(nextMonth.getUTCFullYear(), nextMonth.getUTCMonth() + 1, 0)).getUTCDate());
    const nextDate = new Date(Date.UTC(nextMonth.getUTCFullYear(), nextMonth.getUTCMonth(), targetDay));
    nextDate.setUTCDate(nextDate.getUTCDate() - 1);
    endDate = nextDate.toISOString().slice(0, 10);
  }
  if (schoolHolidayDuration?.value === 'custom') endDate = schoolHolidayEnd?.value || '';
  if (!startDate || !endDate || endDate < startDate) {
    if (schoolHolidayStatus) schoolHolidayStatus.textContent = 'Pilih tanggal mulai dan tanggal akhir yang benar.';
    return;
  }
  button.disabled = true;
  if (schoolHolidayStatus) schoolHolidayStatus.textContent = 'Menyimpan jadwal libur…';
  try {
    const result = await sendClassInfoAction('save-school-closure', { startDate, endDate });
    currentSchoolClosure = result.closure;
    if (schoolHolidayStatus) schoolHolidayStatus.textContent = `Libur disimpan: ${startDate} sampai ${endDate}. Absensi ditutup pada tanggal tersebut.`;
    listenAttendanceForDate(absenDateInput.value || todayStr(), currentSessionInfo());
  } catch (error) {
    if (schoolHolidayStatus) schoolHolidayStatus.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

schoolHolidayClear?.addEventListener('click', async () => {
  if (currentSessionInfo().role !== 'admin' || !window.confirm('Hapus jadwal libur sekolah yang aktif?')) return;
  schoolHolidayClear.disabled = true;
  try {
    await sendClassInfoAction('clear-school-closure');
    currentSchoolClosure = null;
    if (schoolHolidayStatus) schoolHolidayStatus.textContent = 'Jadwal libur dihapus.';
    schoolHolidayClear.hidden = true;
    listenAttendanceForDate(absenDateInput.value || todayStr(), currentSessionInfo());
  } catch (error) {
    if (schoolHolidayStatus) schoolHolidayStatus.textContent = error.message;
  } finally {
    schoolHolidayClear.disabled = false;
  }
});

absenDateInput.addEventListener('change', () => {
  const session = currentSessionInfo();
  if (!session.role) return;
  const date = absenDateInput.value || todayStr();
  absenDateInput.value = date;
  listenAttendanceForDate(date, session);
});

function todayStr() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function isWeekendDate(dateStr) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return false;
  }

  return date.getDay() === 0 || date.getDay() === 6;
}

absenResetBtn.addEventListener(
  'click',
  async () => {
    const session =
      currentSessionInfo();

    if (
      session.role !== 'admin'
    ) {
      alert(
        'Hanya admin yang dapat mereset data absensi.'
      );
      return;
    }

    const date =
      absenDateInput.value ||
      todayStr();

    if (
      !confirm(
        `Hapus data absensi untuk tanggal ${date}?`
      )
    ) {
      return;
    }

    try {
      await sendClassInfoAction('reset-attendance', { date });
    } catch (e) {
      console.error(e);

      alert(
        'Gagal menghapus data. Cek koneksi internet.'
      );
    }
  }
);

const sections =
  document.querySelectorAll(
    'section[id], header[id]'
  );

const navA =
  document.querySelectorAll(
    '.nav-links a'
  );

const spy =
  new IntersectionObserver(
    entries => {
      entries.forEach(
        entry => {
          if (
            entry.isIntersecting
          ) {
            navA.forEach(
              a =>
                a.classList.remove(
                  'active'
                )
            );

            const match =
              document.querySelector(
                `.nav-links a[href="#${entry.target.id}"]`
              );

            if (match) {
              match.classList.add(
                'active'
              );
            }
          }
        }
      );
    },
    {
      rootMargin:
        '-45% 0px -45% 0px'
    }
  );

sections.forEach(
  section =>
    spy.observe(section)
);

const revealEls =
  document.querySelectorAll(
    '.reveal'
  );

const revealer =
  new IntersectionObserver(
    entries => {
      entries.forEach(
        entry => {
          if (
            entry.isIntersecting
          ) {
            entry.target.classList.add(
              'in'
            );

            revealer.unobserve(
              entry.target
            );
          }
        }
      );
    },
    {
      threshold: 0.12
    }
  );

revealEls.forEach(
  element =>
    revealer.observe(element)
);

const THEME_KEY =
  'aventraTheme';

const themeToggleBtn =
  document.getElementById(
    'themeToggle'
  );

function applyTheme(theme) {
  document.body.classList.toggle(
    'light-mode',
    theme === 'light'
  );

  themeToggleBtn.textContent =
    theme === 'light'
      ? '☀️'
      : '🌙';
}

(function initTheme() {
  let saved = null;

  try {
    saved =
      localStorage.getItem(
        THEME_KEY
      );
  } catch (e) {}

  applyTheme(
    saved === 'light'
      ? 'light'
      : 'dark'
  );
})();

themeToggleBtn.addEventListener(
  'click',
  () => {
    const next =
      document.body.classList.contains(
        'light-mode'
      )
        ? 'dark'
        : 'light';

    applyTheme(next);

    try {
      localStorage.setItem(
        THEME_KEY,
        next
      );
    } catch (e) {}
  }
);

const geoAdminStatus =
  document.getElementById('geoAdminStatus');

const geoUseLocationBtn =
  document.getElementById('geoUseLocation');

const geoSaveSettingsBtn =
  document.getElementById('geoSaveSettings');

const geoLatInput =
  document.getElementById('geoLat');

const geoLngInput =
  document.getElementById('geoLng');

const geoRadiusInput =
  document.getElementById('geoRadius');

const geoMinutesInput =
  document.getElementById('geoMinutes');

const geoAdminBox =
  document.getElementById('geoAdminBox');

const geoStudentBox =
  document.getElementById('geoStudentBox');

const geoActivateBtn =
  document.getElementById('geoActivateBtn');

const geoStopBtn =
  document.getElementById('geoStopBtn');

const geoStatusLine =
  document.getElementById('geoStatusLine');

let geoMap = null;
let geoMarker = null;
let geoCircle = null;
let geoLiveLayer = null;
let geoWatchId = null;
let geoFirstFixTimer = null;
let geoInsideSince = null;
let geoOutsideStreak = 0;
let geoCountdownTimer = null;
let geoLastLiveWriteTs = 0;
let geoLastFixAt = null;

geoRadiusInput.addEventListener('input', () => {
  const radius = Number(geoRadiusInput.value);
  if (geoCircle && Number.isFinite(radius) && radius >= 20 && radius <= 1000) {
    geoCircle.setRadius(radius);
  }
});

function setGeoPoint(lat, lng) {
  geoLatInput.value = Number(lat).toFixed(6);
  geoLngInput.value = Number(lng).toFixed(6);
  if (geoMap && geoMarker && geoCircle) {
    const point = [Number(lat), Number(lng)];
    geoMarker.setLatLng(point);
    geoCircle.setLatLng(point);
    geoMap.panTo(point);
  }
}

const deferredAssets = new Map();
function loadScriptOnce(src) {
  if (deferredAssets.has(src)) return deferredAssets.get(src);
  const promise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      deferredAssets.delete(src);
      reject(new Error('Asset gagal dimuat.'));
    };
    document.head.appendChild(script);
  });
  deferredAssets.set(src, promise);
  return promise;
}

function loadStyleOnce(href) {
  if (document.querySelector(`link[href="${href}"]`)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.onload = resolve;
    link.onerror = () => reject(new Error('Style gagal dimuat.'));
    document.head.appendChild(link);
  });
}

function syncGeofenceForm() {
  if (!geoAdminBox) return;
  if (geofenceSettings && Number.isFinite(Number(geofenceSettings.lat)) &&
      Number.isFinite(Number(geofenceSettings.lng))) {
    geoLatInput.value = Number(geofenceSettings.lat).toFixed(6);
    geoLngInput.value = Number(geofenceSettings.lng).toFixed(6);
    geoRadiusInput.value = geofenceSettings.radius || 120;
    geoMinutesInput.value = geofenceSettings.minutes || 3;
    if (geoMap) {
      const point = [Number(geofenceSettings.lat), Number(geofenceSettings.lng)];
      geoMap.setView(point, Math.max(geoMap.getZoom(), 16));
      geoMarker.setLatLng(point);
      geoCircle.setLatLng(point);
      geoCircle.setRadius(Number(geofenceSettings.radius) || 120);
    }
  }
}

function closestConfiguredGeofence(lat, lng) {
  const candidates = Object.values(availableGeofences);
  if (!candidates.length) return geofenceSettings;
  return candidates.reduce((closest, candidate) => {
    const dist = haversineMeters(lat, lng, candidate.lat, candidate.lng);
    return !closest || dist < closest.dist ? { geofence: candidate, dist } : closest;
  }, null)?.geofence || geofenceSettings;
}

document.getElementById('geoBuilding')?.addEventListener('change', async event => {
  const token = window.AventraAuth?.getToken?.();
  if (!token) return;
  try {
    const response = await fetch(`${window.AventraAuth.getApiBase()}/.netlify/functions/class-data`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: 'geofence', building: event.target.value })
    });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(result.error || 'Lokasi gedung gagal dimuat.');
    geofenceSettings = result.geofence || null;
    availableGeofences = result.geofences || {};
    syncGeofenceForm();
  } catch (error) {
    if (geoAdminStatus) geoAdminStatus.textContent = error.message;
  }
});

function initGeoMap() {
  if (geoMap) return;
  if (!window.L) {
    Promise.all([
      loadStyleOnce('https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'),
      loadScriptOnce('https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js')
    ]).then(() => initGeoMap()).catch(() => {
      if (geoAdminStatus) geoAdminStatus.textContent = 'Peta gagal dimuat. Pengaturan lokasi tetap dapat dicoba kembali.';
    });
    return;
  }
  const container = document.getElementById('geoMapContainer');
  if (!container) return;
  const lat = Number(geofenceSettings?.lat);
  const lng = Number(geofenceSettings?.lng);
  const center = Number.isFinite(lat) && Number.isFinite(lng)
    ? [lat, lng]
    : [-8.65, 115.22];
  geoMap = L.map(container).setView(center, 15);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors'
  }).addTo(geoMap);
  geoMarker = L.marker(center, { draggable: true }).addTo(geoMap);
  geoCircle = L.circle(center, {
    radius: Number(geofenceSettings?.radius) || 120,
    color: '#e8b93d',
    fillOpacity: 0.12
  }).addTo(geoMap);
  geoLiveLayer = L.layerGroup().addTo(geoMap);
  geoMap.on('click', event => setGeoPoint(event.latlng.lat, event.latlng.lng));
  geoMarker.on('dragend', () => {
    const point = geoMarker.getLatLng();
    setGeoPoint(point.lat, point.lng);
  });
  const search = document.getElementById('geoMapSearch');
  if (search) {
    search.addEventListener('keydown', async event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      const query = search.value.trim();
      if (!query) return;
      geoAdminStatus.textContent = 'Mencari lokasi…';
      try {
        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(query)}`;
        const response = await fetch(url, { headers: { Accept: 'application/json' } });
        const results = await response.json();
        if (!response.ok || !results.length) throw new Error('Alamat tidak ditemukan.');
        const point = results[0];
        setGeoPoint(point.lat, point.lon);
        geoMap.setZoom(17);
        geoAdminStatus.textContent = 'Lokasi ditemukan. Periksa titik lalu simpan.';
      } catch (error) {
        geoAdminStatus.textContent = error.message || 'Pencarian lokasi gagal.';
      }
    });
  }
  syncGeofenceForm();
  setTimeout(() => geoMap?.invalidateSize(), 100);
}

function stopAdminLocationMonitor() {
  if (adminLocationTimer) {
    clearInterval(adminLocationTimer);
    adminLocationTimer = null;
  }
  adminLocationMonitoring = false;
  adminLocationRequestInFlight = false;
  adminLocationRefreshPending = false;
  lastAdminLocations = [];
  if (adminLocationToggle) {
    adminLocationToggle.setAttribute('aria-pressed', 'false');
    adminLocationToggle.textContent = 'Mulai pantau semua kelas';
  }
  if (geoLiveLayer) geoLiveLayer.clearLayers();
  const list = document.getElementById('geoLiveLocationList');
  if (list) list.textContent = 'Pemantauan lokasi sedang berhenti.';
}

function renderAdminLocations(locations, truncated = false) {
  const list = document.getElementById('geoLiveLocationList');
  if (!list) return;
  list.replaceChildren();
  if (geoLiveLayer) geoLiveLayer.clearLayers();

  const selectedClass = geoLocationClassFilter?.value || 'ALL';
  const visible = selectedClass === 'ALL'
    ? locations
    : locations.filter(item => item.classId === selectedClass);

  if (!locations.length) {
    list.textContent = 'Belum ada laporan lokasi yang cukup baru. Ini tidak berarti murid tidak hadir; GPS mungkin belum diaktifkan atau koneksinya terputus.';
    return;
  }
  if (!visible.length) {
    list.textContent = selectedClass === 'ALL'
      ? 'Belum ada laporan lokasi baru untuk kelas mana pun.'
      : `Belum ada laporan lokasi baru dari kelas ${selectedClass}.`;
    return;
  }

  const radius = Number(geofenceSettings?.radius) || 120;
  if (selectedClass === 'ALL') {
    const groups = new Map();
    visible.forEach(item => {
      const classId = /^[7-9][A-J]$/.test(item.classId || '') ? item.classId : 'Kelas tidak dikenal';
      if (!groups.has(classId)) groups.set(classId, { total: 0, inside: 0, outside: 0, uncertain: 0 });
      const group = groups.get(classId);
      group.total++;
      if (item.dist + item.acc <= radius) group.inside++;
      else if (item.dist - item.acc > radius) group.outside++;
      else group.uncertain++;
    });
    [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).forEach(([classId, counts]) => {
      const row = document.createElement('div');
      row.className = 'geo-live-location-row';
      row.textContent = `${classId} · ${counts.total} laporan baru · di dalam radius ${counts.inside} · di luar ${counts.outside} · belum pasti ${counts.uncertain}`;
      list.appendChild(row);
    });
    const hint = document.createElement('p');
    hint.textContent = 'Ringkasan hanya menghitung HP yang mengirim laporan GPS dalam 10 menit terakhir. Pilih kelas pada filter untuk melihat nama dan titiknya di peta.';
    list.appendChild(hint);
  } else {
    visible.forEach(item => {
      const row = document.createElement('div');
      row.className = 'geo-live-location-row';
      const ageSeconds = Math.max(0, Math.floor((Date.now() - item.updatedAt) / 1000));
      const ageLabel = ageSeconds < 60 ? `${ageSeconds} dtk lalu` : `${Math.floor(ageSeconds / 60)} mnt lalu`;
      const areaState = item.dist + item.acc <= radius
        ? 'di dalam radius'
        : item.dist - item.acc > radius ? 'di luar radius' : 'posisi belum pasti';
      row.textContent = `${item.name} · ${areaState} · ${Math.round(item.dist)} m dari sekolah · akurasi ±${Math.round(item.acc || 0)} m · ${ageLabel}`;
      list.appendChild(row);
      if (geoLiveLayer && window.L) {
        L.circleMarker([item.lat, item.lng], { radius: 7, color: '#3688ff', fillOpacity: 0.85 })
          .bindPopup(`${item.name} · ${selectedClass}`)
          .addTo(geoLiveLayer);
      }
    });
  }

  if (truncated) {
    const notice = document.createElement('p');
    notice.textContent = 'Daftar global mencapai batas tampilan. Gunakan filter kelas untuk memeriksa rincian.';
    list.appendChild(notice);
  }
}

async function refreshAdminLocations() {
  const session = currentSessionInfo();
  const rawSession = window.AventraAuth?.getSession?.();
  const list = document.getElementById('geoLiveLocationList');
  if (!adminLocationMonitoring || document.hidden || session.role !== 'admin' || !rawSession?.token || !list) return;
  if (adminLocationRequestInFlight) {
    adminLocationRefreshPending = true;
    return;
  }
  adminLocationRequestInFlight = true;
  try {
    const response = await fetch(
      `${window.AventraAuth.getApiBase()}/.netlify/functions/class-data`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${rawSession.token}`
        },
        body: JSON.stringify({
          action: 'locations',
          classId: geoLocationClassFilter?.value || 'ALL'
        })
      }
    );
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(result.error || 'Lokasi aktif gagal dimuat.');
    lastAdminLocations = Array.isArray(result.locations) ? result.locations : [];
    renderAdminLocations(lastAdminLocations, Boolean(result.truncated));
  } catch (error) {
    console.error('[lokasi Admin]', error);
    list.textContent = error.message || 'Lokasi aktif gagal dimuat.';
  } finally {
    adminLocationRequestInFlight = false;
    if (adminLocationRefreshPending && adminLocationMonitoring && !document.hidden) {
      adminLocationRefreshPending = false;
      setTimeout(refreshAdminLocations, 0);
    }
  }
}

function startAdminLocationMonitor() {
  stopAdminLocationMonitor();
  if (currentSessionInfo().role !== 'admin') return;
  initGeoMap();
  const list = document.getElementById('geoLiveLocationList');
  if (list) list.textContent = 'Pemantauan berhenti. Admin dapat menekan “Mulai pantau semua kelas” saat perlu.';
}

if (adminLocationToggle) {
  adminLocationToggle.addEventListener('click', () => {
    if (currentSessionInfo().role !== 'admin') return;
    if (adminLocationMonitoring) {
      stopAdminLocationMonitor();
      return;
    }
    adminLocationMonitoring = true;
    adminLocationToggle.setAttribute('aria-pressed', 'true');
    adminLocationToggle.textContent = 'Hentikan pemantauan';
    initGeoMap();
    const list = document.getElementById('geoLiveLocationList');
    if (list) list.textContent = 'Memuat laporan lokasi yang masih baru…';
    refreshAdminLocations();
    adminLocationTimer = setInterval(refreshAdminLocations, 10000);
  });
}

document.addEventListener('visibilitychange', () => {
  if (adminLocationMonitoring && !document.hidden) refreshAdminLocations();
});

geoUseLocationBtn.addEventListener('click', () => {
  if (!navigator.geolocation) {
    alert('Perangkat/browser ini tidak mendukung deteksi lokasi.');
    return;
  }

  geoAdminStatus.textContent =
    'Mendeteksi lokasi...';

  navigator.geolocation.getCurrentPosition(
    pos => {
      initGeoMap();
      setGeoPoint(pos.coords.latitude, pos.coords.longitude);
      if (geoMap) geoMap.setView([pos.coords.latitude, pos.coords.longitude], 17);

      const acc =
        Math.round(pos.coords.accuracy);

      if (acc > 300) {
        geoAdminStatus.innerHTML =
          `⚠️ Akurasi lemah (±${acc}m). Sebaiknya ulangi menggunakan HP di sekolah.`;

        geoAdminStatus.style.color =
          'var(--gold-soft)';
      } else {
        geoAdminStatus.innerHTML =
          `Lokasi terdeteksi (akurasi ±${acc}m). Klik Simpan Pengaturan.`;

        geoAdminStatus.style.color = '';
      }
    },

    err => {
      geoAdminStatus.textContent =
        'Gagal mendeteksi lokasi: ' +
        (
          err &&
          err.message
            ? err.message
            : 'izin ditolak.'
        );
    },

    {
      enableHighAccuracy: true,
      timeout: 15000
    }
  );
});

geoSaveSettingsBtn.addEventListener(
  'click',
  async () => {
    const lat =
      parseFloat(
        geoLatInput.value
      );

    const lng =
      parseFloat(
        geoLngInput.value
      );

    const radius =
      geoRadiusInput.value.trim()
        ? parseInt(geoRadiusInput.value, 10)
        : 120;

    const minutes =
      geoMinutesInput.value.trim()
        ? parseInt(geoMinutesInput.value, 10)
        : 3;

    if (
      Number.isNaN(lat) ||
      Number.isNaN(lng)
      || lat < -90 || lat > 90
      || lng < -180 || lng > 180
    ) {
      alert(
        'Klik "Pakai Lokasi Saya Sekarang" atau pilih titik di peta dulu.'
      );
      return;
    }
    if (radius < 20 || radius > 1000 || minutes < 1 || minutes > 30) {
      alert('Radius harus 20–1000 meter dan waktu 1–30 menit.');
      return;
    }

    geoSaveSettingsBtn.disabled =
      true;

    try {
      const token = window.AventraAuth?.getToken?.();
      if (!token) throw new Error('Sesi Admin tidak ditemukan. Masuk kembali.');
      const response = await fetch(
        `${window.AventraAuth.getApiBase()}/.netlify/functions/class-data`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            action: 'save-geofence',
            building: document.getElementById('geoBuilding')?.value || 'west',
            lat,
            lng,
            radius,
            minutes
          })
        }
      );
      const result = await response.json();
      if (!response.ok || !result.ok) {
        throw new Error(result.error || 'Pengaturan lokasi gagal disimpan.');
      }
      geofenceSettings = { lat, lng, radius, minutes };
      const building = document.getElementById('geoBuilding')?.value || 'west';
      availableGeofences[building] = geofenceSettings;
      if (geoCircle) geoCircle.setRadius(radius);
      updateGeoPanels(absenDateInput.value || todayStr(), currentSessionInfo());

      geoAdminStatus.textContent =
        'Tersimpan ✓';

      setTimeout(() => {
        geoAdminStatus.textContent =
          '';
      }, 3000);
    } catch (e) {
      console.error(e);

      alert(
        'Gagal menyimpan pengaturan lokasi: ' +
        (
          e && e.message
            ? e.message
            : e
        )
      );
    }

    geoSaveSettingsBtn.disabled =
      false;
  }
);

function haversineMeters(lat1, lng1, lat2, lng2) {
  const values = [lat1, lng1, lat2, lng2].map(Number);
  if (!values.every(Number.isFinite)) return Infinity;

  const [latitude1, longitude1, latitude2, longitude2] = values;
  const radians = value => value * Math.PI / 180;
  const deltaLatitude = radians(latitude2 - latitude1);
  const deltaLongitude = radians(longitude2 - longitude1);
  const a = Math.sin(deltaLatitude / 2) ** 2 +
    Math.cos(radians(latitude1)) * Math.cos(radians(latitude2)) *
    Math.sin(deltaLongitude / 2) ** 2;
  const boundedA = Math.min(1, Math.max(0, a));
  return 6371000 * 2 * Math.atan2(Math.sqrt(boundedA), Math.sqrt(1 - boundedA));
}
function setGeoStatus(
  msg,
  type
) {
  geoStatusLine.textContent =
    msg;

  geoStatusLine.className =
    'geo-status-line show' +
    (
      type
        ? ` ${type}`
        : ''
    );
}

function broadcastLiveLocation(
  pos,
  dist,
  acc
) {
  const session =
    currentSessionInfo();

  if (
    !session.role ||
    session.role === 'admin' ||
    !session.name
  ) {
    return;
  }

  const now =
    Date.now();

  if (
    now - geoLastLiveWriteTs <
    15000
  ) {
    return;
  }

  geoLastLiveWriteTs =
    now;

  const classId =
    getActiveClassId(
      session
    );

  if (!classId) {
    return;
  }

  const token = window.AventraAuth?.getToken?.();
  if (!token) return;
  fetch(`${window.AventraAuth.getApiBase()}/.netlify/functions/location-update`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({
      action: 'set',
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      acc
    })
  }).then(async response => {
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(result.error || 'Lokasi gagal dikirim.');
    }
  }).catch(error => console.error('Pembaruan lokasi murid gagal:', error));
}

function clearLiveLocation() {
  const session =
    currentSessionInfo();

  if (
    !session.role ||
    session.role === 'admin' ||
    !session.name
  ) {
    return;
  }

  const token = window.AventraAuth?.getToken?.();
  if (!token) return;
  fetch(`${window.AventraAuth.getApiBase()}/.netlify/functions/location-update`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ action: 'delete' })
  }).catch(() => {});
}

function stopGeoWatch(
  clearMsg
) {
  if (
    geoWatchId !== null
  ) {
    navigator.geolocation.clearWatch(
      geoWatchId
    );

    geoWatchId = null;
  }

  if (geoFirstFixTimer) {
    clearTimeout(
      geoFirstFixTimer
    );

    geoFirstFixTimer = null;
  }

  geoInsideSince =
    null;

  geoOutsideStreak =
    0;

  geoLastFixAt = null;

  if (geoCountdownTimer) {
    clearInterval(
      geoCountdownTimer
    );

    geoCountdownTimer =
      null;
  }

  geoActivateBtn.disabled = false;

  geoActivateBtn.style.display =
    'inline-flex';

  geoStopBtn.style.display =
    'none';

  clearLiveLocation();

  if (clearMsg) {
    geoStatusLine.classList.remove(
      'show'
    );
  }
}

let postAbsenWatchId =
  null;

let postAbsenOutsideStreak =
  0;

function startPostAbsenWatch(
  session
) {
  const now =
    new Date();

  if (
    now.getHours() >= 13
  ) {
    return;
  }

  if (
    postAbsenWatchId !==
    null
  ) {
    return;
  }

  postAbsenOutsideStreak =
    0;

  postAbsenWatchId =
    navigator.geolocation.watchPosition(
      pos =>
        handlePostAbsenPosition(
          pos,
          session
        ),
      () => {},
      {
        enableHighAccuracy:
          false,
        maximumAge:
          30000,
        timeout:
          20000
      }
    );
}

function stopPostAbsenWatch() {
  if (
    postAbsenWatchId !==
    null
  ) {
    navigator.geolocation.clearWatch(
      postAbsenWatchId
    );

    postAbsenWatchId =
      null;
  }
  clearLiveLocation();
}

function handlePostAbsenPosition(
  pos,
  session
) {
  geofenceSettings = closestConfiguredGeofence(pos.coords.latitude, pos.coords.longitude);
  const now =
    new Date();

  if (
    now.getHours() >= 13
  ) {
    stopPostAbsenWatch();
    return;
  }

  if (
    !geofenceSettings ||
    geofenceSettings.lat ==
      null
  ) {
    return;
  }

  const dist =
    haversineMeters(
      pos.coords.latitude,
      pos.coords.longitude,
      geofenceSettings.lat,
      geofenceSettings.lng
    );

  const radius =
    geofenceSettings.radius ||
    120;

  const acc = Math.round(pos.coords.accuracy || 0);
  // Keep the voluntary live-location report available after GPS check-in so
  // the Admin can see fresh movement while the page remains active.
  broadcastLiveLocation(pos, dist, acc);

  if (
    dist > radius
  ) {
    postAbsenOutsideStreak++;

    if (
      postAbsenOutsideStreak ===
      3
    ) {
      writeNotifikasi(
        'keluar',
        session.name,
        todayStr()
      );
    }
  } else {
    postAbsenOutsideStreak =
      0;
  }
}

async function finishAutoAbsen(
  session
) {
  stopGeoWatch(false);

  const date =
    todayStr();

  try {
    const result =
      await saveAttendanceWithOfflineQueue({
        date,
        studentName:
          session.name,
        status: 'H',
        action: 'set'
      });

    setGeoStatus(
      result.queued
        ? '📦 Koneksi belum tersedia. Absen disimpan sementara dan akan dikirim saat online.'
        : '🎉 Absen otomatis berhasil! Kamu tercatat Hadir.',
      result.queued
        ? 'warn'
        : 'success'
    );

    startPostAbsenWatch(
      session
    );
  } catch (e) {
    console.error(e);

    setGeoStatus(
      'Gagal menyimpan absen otomatis. Data tidak diubah menjadi Alpa.',
      'err'
    );
  }
}

function tickCountdown() {
  if (
    !geofenceSettings ||
    geoInsideSince ===
      null
  ) {
    return;
  }

  // Never complete an automatic check-in from an old GPS fix. Browsers may
  // throttle timers or suspend geolocation when the app is backgrounded.
  if (geoLastFixAt === null || Date.now() - geoLastFixAt > 30000) {
    geoInsideSince = null;
    geoOutsideStreak = 0;
    setGeoStatus(
      'Pembaruan GPS terhenti — hitungan dibatalkan. Aktifkan kembali lokasi saat sinyal tersedia.',
      'warn'
    );
    return;
  }

  const minutesRequired =
    geofenceSettings.minutes ||
    3;

  const elapsedMs =
    Date.now() -
    geoInsideSince;

  const remainingMs =
    Math.max(
      minutesRequired *
        60000 -
        elapsedMs,
      0
    );

  if (
    remainingMs <= 0
  ) {
    finishAutoAbsen(
      currentSessionInfo()
    );

    return;
  }

  const remMin =
    Math.floor(
      remainingMs /
        60000
    );

  const remSec =
    Math.floor(
      (remainingMs % 60000) /
        1000
    );

  setGeoStatus(
    `✅ Terdeteksi di area sekolah — tunggu ${remMin}:${String(
      remSec
    ).padStart(
      2,
      '0'
    )} lagi tanpa keluar area...`,
    'ok'
  );
}

function handleGeoPosition(
  pos
) {
  geofenceSettings = closestConfiguredGeofence(pos.coords.latitude, pos.coords.longitude);
  geoLastFixAt = Date.now();

  if (
    geoFirstFixTimer
  ) {
    clearTimeout(
      geoFirstFixTimer
    );

    geoFirstFixTimer =
      null;
  }

  if (
    !geofenceSettings ||
    geofenceSettings.lat ==
      null
  ) {
    setGeoStatus(
      'Lokasi sekolah belum diatur oleh admin.',
      'warn'
    );

    stopGeoWatch(false);
    return;
  }

  const dist =
    haversineMeters(
      pos.coords.latitude,
      pos.coords.longitude,
      geofenceSettings.lat,
      geofenceSettings.lng
    );

  const radius =
    geofenceSettings.radius ||
    120;

  const acc =
    Math.round(
      pos.coords.accuracy ||
        0
    );
  const confidentlyInside =
    dist + acc <= radius;

  broadcastLiveLocation(
    pos,
    dist,
    acc
  );

  if (confidentlyInside) {
    geoOutsideStreak =
      0;

    if (
      geoInsideSince ===
      null
    ) {
      geoInsideSince =
        Date.now();
    }

    tickCountdown();
  } else {
    geoOutsideStreak++;
    // The configured rule requires staying inside continuously. One verified
    // outside fix is enough to reset the dwell timer; don't let the interval
    // finish attendance while the latest location is outside the geofence.
    geoInsideSince = null;

    let msg =
      `Lokasi belum cukup meyakinkan berada di dalam radius (jarak ±${Math.round(
        dist
      )}m, akurasi GPS ±${acc}m, radius ${Math.round(radius)}m).`;

    if (
      acc > 100
    ) {
      msg +=
        ' Sinyal GPS lemah — coba pindah ke tempat terbuka untuk hasil lebih akurat.';
    }

    setGeoStatus(
      msg,
      'warn'
    );
  }
}

function handleGeoError(
  err
) {
  let msg =
    'Gagal mendeteksi lokasi.';

  if (
    err &&
    err.code === 1
  ) {
    msg =
      'Izin lokasi ditolak. Aktifkan izin lokasi untuk browser ini di pengaturan HP, lalu coba lagi.';
  } else if (
    err &&
    err.code === 2
  ) {
    msg =
      'Lokasi tidak tersedia. Pastikan GPS/Lokasi HP menyala.';
  } else if (
    err &&
    err.code === 3
  ) {
    msg =
      'Waktu deteksi lokasi habis. Coba lagi.';
  }

  setGeoStatus(
    msg,
    'err'
  );

  stopGeoWatch(false);
}

geoActivateBtn.addEventListener('click', async () => {
  if (geoWatchId !== null || geoActivateBtn.disabled) return;
  if (isWeekendDate(todayStr())) {
    alert('Absensi GPS tidak tersedia pada hari Minggu.');
    return;
  }
  if (!navigator.geolocation) {
    alert('Perangkat/browser ini tidak mendukung deteksi lokasi.');
    return;
  }

  geoActivateBtn.disabled = true;
  setGeoStatus('Memeriksa pengaturan lokasi sekolah…', 'warn');
  try {
    const result = await sendClassInfoAction('geofence');
    availableGeofences = result.geofences || {};
    geofenceSettings = result.geofence || Object.values(availableGeofences)[0] || null;
  } catch (error) {
    setGeoStatus(`Pengaturan lokasi sekolah gagal dimuat: ${error.message || 'periksa koneksi lalu coba lagi.'}`, 'err');
    geoActivateBtn.disabled = false;
    return;
  }
  if (!geofenceSettings || geofenceSettings.lat == null) {
    setGeoStatus('Lokasi sekolah belum diatur Admin. Minta Admin menyimpan titik dan radius sekolah.', 'err');
    geoActivateBtn.disabled = false;
    return;
  }

  geoActivateBtn.style.display = 'none';
  geoStopBtn.style.display = 'inline-block';
  setGeoStatus(`GPS aktif. Izinkan Lokasi Tepat dan biarkan halaman terbuka. Radius ${Math.round(geofenceSettings.radius || 120)} m; waktu tunggu ${geofenceSettings.minutes || 3} menit.`, 'warn');
  geoFirstFixTimer = setTimeout(() => {
    setGeoStatus('Masih menunggu sinyal GPS. Pastikan Lokasi HP menyala dan Chrome diizinkan mengakses lokasi.', 'warn');
  }, 6000);
  geoLastFixAt = null;

  try {
    geoWatchId = navigator.geolocation.watchPosition(handleGeoPosition, handleGeoError, {
      enableHighAccuracy: true,
      maximumAge: 5000,
      timeout: 30000
    });
    geoCountdownTimer = setInterval(tickCountdown, 1000);
  } catch (error) {
    setGeoStatus(`Browser gagal memulai GPS: ${error.message || 'periksa izin lokasi.'}`, 'err');
    stopGeoWatch(false);
  }
});

geoStopBtn.addEventListener(
  'click',
  () =>
    stopGeoWatch(true)
);

function updateGeoPanels(
  date,
  session
) {
  const isAdmin =
    session.role ===
    'admin';

  geoAdminBox.style.display =
    isAdmin
      ? 'block'
      : 'none';

  if (isAdmin) {
    const buildingSelect = document.getElementById('geoBuilding');
    if (buildingSelect) {
      if (session.accountId === 'admin:aksha') {
        buildingSelect.value = 'west';
        buildingSelect.disabled = true;
      } else if (session.accountId === 'admin:dandi') {
        buildingSelect.value = 'east';
        buildingSelect.disabled = true;
      } else {
        buildingSelect.disabled = false;
      }
    }
    initGeoMap();
    setTimeout(() => geoMap?.invalidateSize(), 100);
    geoStudentBox.style.display =
      'none';

    return;
  }

  if (
    session.role ===
    'guest'
  ) {
    geoStudentBox.style.display =
      'none';

    return;
  }

  const isToday =
    date === todayStr();

  const alreadySet =
    !!(
      currentDayData &&
      currentDayData[
        session.name
      ]
    );

  const todayIsWeekend =
    isWeekendDate(
      todayStr()
    );

  if (
    isToday &&
    !alreadySet &&
    !todayIsWeekend
  ) {
    geoStudentBox.style.display =
      'block';
  } else {
    geoStudentBox.style.display =
      'none';

    if (
      alreadySet ||
      todayIsWeekend
    ) {
      stopGeoWatch(true);
    }
  }
}
