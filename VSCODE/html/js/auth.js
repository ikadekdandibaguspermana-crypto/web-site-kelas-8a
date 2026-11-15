(function () {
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

  const firebaseAuth = firebase.auth();

  const loginGate = document.getElementById('loginGate');
  const gateLanding = document.getElementById('gateLanding');
  const loginBox = document.getElementById('loginBox');
  const gateCardMasuk = document.getElementById('gateCardMasuk');
  const gateCardFaq = document.getElementById('gateCardFaq');
  const gateCardPortofolio = document.getElementById('gateCardPortofolio');
  const gateBackBtn = document.getElementById('gateBackBtn');

  const loginTabs = document.querySelectorAll('.login-tab');

  const loginFormStudent = document.getElementById('loginFormStudent');
  const loginFormAdmin = document.getElementById('loginFormAdmin');
  const loginFormGuru = document.getElementById('loginFormGuru');
  const loginStaffChoices = document.getElementById('loginStaffChoices');

  const loginName = document.getElementById('loginName');
  const loginNis = document.getElementById('loginNis');
  // Student NIS is numeric only. Keep this scoped to the student field so staff
  // passwords and other login fields remain unchanged.
  if (loginNis) {
    loginNis.addEventListener('beforeinput', event => {
      if (event.inputType.startsWith('insert') && event.data && /[^0-9]/.test(event.data)) {
        event.preventDefault();
      }
    });
    loginNis.addEventListener('input', () => {
      const start = loginNis.selectionStart;
      const cleaned = loginNis.value.replace(/[^0-9]/g, '').slice(0, 24);
      if (cleaned !== loginNis.value) {
        loginNis.value = cleaned;
        if (start !== null) loginNis.setSelectionRange(Math.min(start, cleaned.length), Math.min(start, cleaned.length));
      }
    });
  }
  const loginAdminAccount = document.getElementById('loginAdminAccount');
  const loginAdminPass = document.getElementById('loginAdminPass');
  const loginGuruPass = document.getElementById('loginGuruPass');
  const loginTeacherType = document.getElementById('loginTeacherType');
  const loginTeacherId = document.getElementById('loginTeacherId');
  const teacherAccountAdmin = document.getElementById('teacherAccountAdmin');
  const teacherAccountSelect = document.getElementById('teacherAccountSelect');
  const teacherPasswordInput = document.getElementById('teacherPasswordInput');
  const saveTeacherAccount = document.getElementById('saveTeacherAccount');
  const teacherStudentPermission = document.getElementById('teacherStudentPermission');
  const saveTeacherPermission = document.getElementById('saveTeacherPermission');
  const teacherAccountStatus = document.getElementById('teacherAccountStatus');
  const classControlsTitle = document.getElementById('classControlsTitle');
  const classControlsDescription = document.getElementById('classControlsDescription');

  const loginSubmit = document.getElementById('loginSubmit');
  const loginError = document.getElementById('loginError');

  const loginTitle = document.getElementById('loginTitle');
  const loginSub = document.getElementById('loginSub');

  const classSelection = document.getElementById('classSelection');
  const adminClassControls = document.getElementById('adminClassControls');
  const adminClassSelect = document.getElementById('adminClassSelect');
  const gradeCards = document.querySelectorAll('.grade-card');

  const classListSection = document.getElementById('classListSection');
  const classList = document.getElementById('classList');

  const selectedGradeLabel =
    document.getElementById('selectionGradeLabel');

  const selectedClassInfo =
    document.getElementById('selectedClassInfo');

  const selectedClassName =
    document.getElementById('selectedClassName');

  const sessionBadge =
    document.getElementById('sessionBadge');

  const sessionName =
    document.getElementById('sessionName');

  const logoutBtn =
    document.getElementById('logoutBtn');

  const SESSION_KEY = 'aventra_session';
  const ADMIN_CLASS_KEY = 'aventra_active_class';

  let mode = 'student';

  let selectedGrade = null;
  let selectedClassId = null;

  window.setStudentClass = function (grade, classId) {
  selectedGrade = Number(grade);
  selectedClassId = String(classId);
  };

  function setAdminClassId(classId, notify = true) {
    const value = /^[7-9][A-J]$/.test(String(classId || ''))
      ? String(classId)
      : '';
    if (value) sessionStorage.setItem(ADMIN_CLASS_KEY, value);
    else sessionStorage.removeItem(ADMIN_CLASS_KEY);
    if (adminClassSelect) adminClassSelect.value = value;
    if (notify) {
      document.dispatchEvent(new CustomEvent('aventra:class-change', {
        detail: { classId: value || null }
      }));
    }
    return value || null;
  }

  const teacherDirectory = window.AVENTRA_TEACHER_DIRECTORY || { directory: [], classIds: [] };
  const allClassIds = teacherDirectory.classIds || [];
  function refillSelect(select, items, placeholder) {
    if (!select) return;
    select.replaceChildren(new Option(placeholder, ''));
    items.forEach(item => select.add(new Option(item.label, item.value)));
  }
  function populateTeacherLoginOptions() {
    if (!loginTeacherId) return;
    const type = loginTeacherType?.value || 'piket';
    const candidates = teacherDirectory.directory.filter(teacher => teacher.teacherTypes.includes(type));
    refillSelect(loginTeacherId, candidates.map(teacher => ({ label: teacher.name, value: teacher.id })), 'Pilih nama guru…');
    if (loginTeacherId.options.length === 2) loginTeacherId.selectedIndex = 1;
  }
  function populateClassControls(session) {
    if (!adminClassSelect) return;
    const isAdmin = session.role === 'admin';
    const classes = isAdmin ? allClassIds : (session.role === 'guru' ? session.assignedClasses || [] : []);
    refillSelect(adminClassSelect, classes.map(classId => ({ label: `Kelas ${classId}`, value: classId })), 'Pilih kelas…');
    if (classControlsTitle) classControlsTitle.textContent = isAdmin ? 'Pantau kelas' : 'Kelas tugas';
    if (classControlsDescription) classControlsDescription.textContent = isAdmin
      ? 'Pilih kelas untuk membuka roster dan data kelas.'
      : session.teacherType === 'piket'
        ? 'Pilih kelas yang sedang dipantau hari ini.'
        : 'Akses dibatasi ke kelas wali/guru wali yang ditugaskan.';
    const selected = sessionStorage.getItem(ADMIN_CLASS_KEY);
    const initialClass = classes.includes(selected) ? selected : (classes.includes(session.classId) ? session.classId : classes[0] || '');
    setAdminClassId(initialClass, false);
  }
  function fillTeacherAccountSelect() {
    if (!teacherAccountSelect) return;
    refillSelect(teacherAccountSelect, teacherDirectory.directory.map(teacher => ({ label: `${teacher.name} — ${teacher.teacherTypes.map(type => type === 'piket' ? 'Piket' : 'Wali/guru wali').join(', ')}`, value: teacher.id })), 'Pilih guru…');
  }
  populateTeacherLoginOptions();
  fillTeacherAccountSelect();
  loginTeacherType?.addEventListener('change', populateTeacherLoginOptions);

  if (adminClassSelect) {
    adminClassSelect.addEventListener('change', () => {
      setAdminClassId(adminClassSelect.value);
    });
  }

  async function callTeacherAdmin(action, extra = {}) {
    const session = getSession();
    const response = await fetch(`${API_BASE}/.netlify/functions/teacher-admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.token || ''}` },
      body: JSON.stringify({ action, ...extra })
    });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(result.error || 'Pengaturan akun guru gagal.');
    return result;
  }

  saveTeacherAccount?.addEventListener('click', async () => {
    teacherAccountStatus.textContent = '';
    const teacherId = teacherAccountSelect?.value || '';
    const password = teacherPasswordInput?.value || '';
    if (!teacherId || password.length < 8 || password.length > 128) {
      teacherAccountStatus.textContent = 'Pilih guru dan gunakan sandi 8–128 karakter.';
      return;
    }
    saveTeacherAccount.disabled = true;
    try {
      await callTeacherAdmin('set-password', { teacherId, password });
      teacherPasswordInput.value = '';
      teacherAccountStatus.textContent = 'Sandi tersimpan. Sampaikan sandi ini secara pribadi kepada guru tersebut.';
    } catch (error) {
      teacherAccountStatus.textContent = error.message;
    } finally {
      saveTeacherAccount.disabled = false;
    }
  });

  teacherAccountSelect?.addEventListener('change', async () => {
    if (teacherStudentPermission) teacherStudentPermission.checked = false;
    const teacherId = teacherAccountSelect.value;
    if (!teacherId || !teacherStudentPermission) return;
    try {
      const result = await callTeacherAdmin('list');
      const selected = result.teachers.find(teacher => teacher.id === teacherId);
      teacherStudentPermission.checked = selected?.canManageStudents === true;
    } catch (error) {
      teacherAccountStatus.textContent = error.message;
    }
  });

  saveTeacherPermission?.addEventListener('click', async () => {
    const teacherId = teacherAccountSelect?.value || '';
    if (!teacherId) {
      teacherAccountStatus.textContent = 'Pilih guru terlebih dahulu.';
      return;
    }
    saveTeacherPermission.disabled = true;
    try {
      await callTeacherAdmin('set-student-permission', {
        teacherId,
        enabled: teacherStudentPermission.checked
      });
      teacherAccountStatus.textContent = teacherStudentPermission.checked
        ? 'Izin kelola data murid diberikan.'
        : 'Izin kelola data murid dicabut.';
    } catch (error) {
      teacherAccountStatus.textContent = error.message;
    } finally {
      saveTeacherPermission.disabled = false;
    }
  });


  function renderClassButtons(grade) {
    classList.innerHTML = '';

    const letters = 'ABCDEFGHIJ'.split('');

    letters.forEach((letter) => {
      const classId = `${grade}${letter}`;

      const button = document.createElement('button');

      button.type = 'button';
      button.className = 'class-card';
      button.dataset.class = classId;

      button.innerHTML = `
        <span class="class-letter">${letter}</span>
        <span class="class-name">Kelas ${classId}</span>
      `;

      button.addEventListener('click', () => {
        selectedClassId = classId;

        selectedClassName.textContent = `Kelas ${classId}`;
        selectedClassInfo.hidden = false;

        document
          .querySelectorAll('.class-card')
          .forEach((card) => {
            card.classList.remove('active');
          });

        button.classList.add('active');
      });

      classList.appendChild(button);
    });
  }


  gradeCards.forEach((card) => {
    card.addEventListener('click', () => {
      selectedGrade = Number(card.dataset.grade);

      selectedClassId = null;

      selectedGradeLabel.textContent =
        `Kelas ${selectedGrade}`;

      classListSection.hidden = false;

      selectedClassInfo.hidden = true;

      renderClassButtons(selectedGrade);

      gradeCards.forEach((item) => {
        item.classList.remove('active');
      });

      card.classList.add('active');
    });
  });

  const IS_LOCAL_DEV = false;

  const API_BASE =
    'https://spensabcerdas.netlify.app';


  function getSession() {
    try {
      const raw =
        sessionStorage.getItem(SESSION_KEY);

      if (!raw) {
        return null;
      }

      const data = JSON.parse(raw);

      if (
        !data.token ||
        data.token === 'local-dev-token' ||
        !data.expiry ||
        Date.now() > data.expiry
      ) {
        sessionStorage.removeItem(SESSION_KEY);
        return null;
      }

      return data;

    } catch {
      return null;
    }
  }

  function saveSession({
    token,
    role,
    name,
    grade,
    classId,
    assignedClasses,
    teacherId,
    teacherType,
    studentId,
    accountId,
    firebaseUid,
    isPrincipal,
    canManageStudents,
    expiry: serverExpiry
  }) {

    const expiry =
      Number(serverExpiry) || (Date.now() + 12 * 60 * 60 * 1000);

    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({
        token,
        accountId: accountId ?? studentId ?? teacherId ?? (role === 'admin' ? 'admin' : null),
        role,
        name,

        grade:
          grade ??
          (
            classId
              ? Number(String(classId).charAt(0))
              : null
          ),

        classId:
          classId ?? null,

        assignedClasses:
          Array.isArray(assignedClasses)
            ? assignedClasses
            : [],

        teacherId:
          teacherId ?? null,

        teacherType:
          teacherType ?? null,

        studentId:
          studentId ?? null,

        firebaseUid:
          firebaseUid ?? null,

        isPrincipal: isPrincipal === true,

        canManageStudents: canManageStudents === true,

        expiry
      })
    );
  }

  function clearSession() {
    sessionStorage.removeItem(SESSION_KEY);
  }

  function showApp(session) {
    document.body.classList.remove('gate-pending');
    document.body.classList.add('main-attendance-only');
    document.body.dataset.role = session.role || '';
    const requestedSection = window.location.hash.slice(1);
    const availableSections = new Set(['absensi', 'struktur', 'pengumuman', 'jadwal']);
    const activeSection = availableSections.has(requestedSection) ? requestedSection : 'absensi';
    document.body.dataset.activeSection = activeSection;
    document.querySelectorAll('#navLinks a.active').forEach(link => link.classList.remove('active'));
    document.querySelector(`#navLinks a[href="#${activeSection}"]`)?.classList.add('active');

    loginGate.style.display = 'none';

    if (adminClassControls) adminClassControls.hidden = !['admin', 'guru'].includes(session.role);
    if (teacherAccountAdmin) teacherAccountAdmin.hidden = session.role !== 'admin';
    if (['admin', 'guru'].includes(session.role)) populateClassControls(session);

    sessionBadge.style.display = '';

    sessionName.textContent =
      session.name;

    document.dispatchEvent(
      new CustomEvent('aventra:login', {
        detail: session
      })
    );
    document.getElementById(activeSection)?.scrollIntoView({ block: 'start' });
  }

    function showLanding() {
    gateLanding.style.display = '';

    loginBox.style.display = 'none';
  }


  function showLoginBox() {
    gateLanding.style.display = 'none';

    loginBox.style.display = '';

    setMode('student');
  }


  function showLoginGate() {
    document.body.classList.add('gate-pending');
    document.body.classList.remove('main-attendance-only');
    delete document.body.dataset.role;
    delete document.body.dataset.activeSection;

    loginGate.style.display = '';

    sessionBadge.style.display = 'none';

    if (adminClassControls) adminClassControls.hidden = true;
    if (teacherAccountAdmin) teacherAccountAdmin.hidden = true;

    [loginName, loginNis, loginAdminPass, loginGuruPass].forEach((input) => {
      if (input) input.value = '';
    });
    loginError.textContent = '';
    loginSubmit.disabled = false;
    loginSubmit.textContent = 'Masuk';
    failCount = 0;
    lockUntil = 0;

    setMode('student');
    showLanding();
  }



  function setMode(newMode) {
    mode = newMode;

    if (classSelection) {
      classSelection.style.display = mode === 'student' ? '' : 'none';
    }

    loginFormStudent.style.display =
      mode === 'student'
        ? ''
        : 'none';

    loginFormAdmin.style.display =
      mode === 'admin'
        ? ''
        : 'none';

    loginFormGuru.style.display =
      mode === 'guru'
        ? ''
        : 'none';

    if (loginStaffChoices) {
      loginStaffChoices.style.display = mode === 'staff' ? '' : 'none';
    }
    loginSubmit.style.display = mode === 'staff' ? 'none' : '';

    loginError.textContent = '';

    loginTabs.forEach((tab) => {
      tab.classList.toggle(
        'active',
        tab.getAttribute('data-mode') === (mode === 'student' ? 'student' : 'guru')
      );
    });


    if (mode === 'admin') {

      loginTitle.textContent =
        'Masuk sebagai Admin';

      loginSub.textContent =
        'Masukkan password admin.';

    } else if (mode === 'staff') {
      loginTitle.textContent = 'Pilih jenis akses';
      loginSub.textContent = 'Lanjutkan sebagai Guru atau Admin.';

    } else if (mode === 'guru') {

      loginTitle.textContent =
        'Masuk sebagai Guru';

      loginSub.textContent =
        'Masukkan password guru.';

    } else {

      loginTitle.textContent =
        'Masuk ke Aventra Class';

      loginSub.textContent =
        'Masukkan nama, NIS, dan kelas yang terdaftar.';
    }
  }

  let failCount = 0;
  let lockUntil = 0;

  function fetchWithTimeout(url, options, ms = 20000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    return fetch(url, { ...options, signal: controller.signal })
      .finally(() => clearTimeout(timer));
  }
  async function doLogin() {

    if (mode === 'staff') return;
    if (loginSubmit.disabled) return;

    const waitMs = lockUntil - Date.now();
    if (waitMs > 0) {
      loginError.textContent =
        'Terlalu banyak percobaan. Coba lagi dalam ' + Math.ceil(waitMs / 1000) + ' detik.';
      return;
    }

    let success = false;
    loginError.textContent = '';

    loginSubmit.disabled = true;

    loginSubmit.textContent =
      'Memeriksa...';


    try {

      let data;


      if (IS_LOCAL_DEV) {

        await new Promise((resolve) =>
          setTimeout(resolve, 250)
        );


        if (mode === 'admin') {

          if (!loginAdminPass.value.trim()) {

            loginError.textContent =
              '[Mode lokal] Isi password apa saja untuk masuk sebagai Admin.';

            return;
          }

          data = {
            ok: true,
            token: 'local-dev-token',
            role: 'admin',
            accountId: `admin:${loginAdminAccount?.value || 'wiarsayana'}`,
            expiry: Date.now() + 12 * 60 * 60 * 1000,
            name: loginAdminAccount?.selectedOptions?.[0]?.textContent || 'Admin'
          };

        }



        else if (mode === 'guru') {

          if (!loginGuruPass.value.trim()) {

            loginError.textContent =
              '[Mode lokal] Isi password apa saja untuk masuk sebagai Guru.';

            return;
          }

          data = {

            ok: true,

            token:
              'local-dev-token',

            role:
              'guru',
            accountId: null,
            expiry: Date.now() + 12 * 60 * 60 * 1000,

            name:
              'Guru',

            assignedClasses:
              [],

            teacherId:
              null,

            classId:
              null
          };

        }



        else {

          if (
            !loginName.value.trim() ||
            !loginNis.value.trim()
          ) {

            loginError.textContent =
              '[Mode lokal] Isi nama dan NIS untuk masuk.';

            return;
          }

          data = {

            ok: true,

            token:
              'local-dev-token',

            role:
              'student',
            accountId: null,
            expiry: Date.now() + 12 * 60 * 60 * 1000,

            name:
              loginName.value.trim(),

            grade:
              selectedGrade,

            classId:
              selectedClassId
          };
        }


      }


      else if (mode === 'guru') {

        const res = await fetchWithTimeout(
          `${API_BASE}/.netlify/functions/login-guru`,
          {
            method: 'POST',

            headers: {
              'Content-Type':
                'application/json'
            },

            body: JSON.stringify({
              teacherId: loginTeacherId?.value || '',
              teacherType: loginTeacherType?.value || 'piket',
              password: loginGuruPass.value
            })
          }
        );


        data = await res.json();


        if (!res.ok || !data.ok) {

          loginError.textContent =
            data.error ||
            'Login gagal. Coba lagi.';

          return;
        }
      }


      else {


        if (mode === 'student' && !selectedClassId) {

          loginError.textContent =
            'Pilih tingkat dan kelas yang akan digunakan terlebih dahulu.';

          return;
        }


        const body =
          mode === 'admin'

            ? {
                type:
                  'admin',

                adminId:
                  loginAdminAccount?.value || '',

                password:
                  loginAdminPass.value
              }

            : {
                type:
                  'student',

                name:
                  loginName.value,

            nis:
                  loginNis.value,

                classId:
                  selectedClassId
              };


        const res = await fetchWithTimeout(
          `${API_BASE}/.netlify/functions/login`,
          {
            method: 'POST',

            headers: {
              'Content-Type':
                'application/json'
            },

            body:
              JSON.stringify(body)
          }
        );


        data = await res.json();


        if (!res.ok || !data.ok) {

          loginError.textContent =
            data.error ||
            'Login gagal. Coba lagi.';

          return;
        }
      }

      if (!data.firebaseCustomToken) {
        throw new Error('Token Firebase tidak diterima dari server.');
      }

      await firebaseAuth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);
      await firebaseAuth.signInWithCustomToken(
        data.firebaseCustomToken
      );

      if (data.role === 'admin') setAdminClassId(null, false);

      saveSession(data);

      showApp(data);
      success = true;


    } catch (err) {

      loginError.textContent =
        'Tidak bisa menghubungi server. Cek koneksi internet kamu.';

      console.error(
        '[auth] login error:',
        err
      );

          } finally {

      if (success) {
        failCount = 0;
      } else if (++failCount >= 5) {
        lockUntil = Date.now() + 30000;
        failCount = 0;
      }

      loginSubmit.disabled = false;

      loginSubmit.textContent =
        'Masuk';
    }
  }

  loginSubmit.addEventListener(
    'click',
    doLogin
  );

  [
    loginName,
    loginNis,
    loginAdminAccount,
    loginAdminPass,
    loginGuruPass,
    loginTeacherId
  ].forEach((el) => {

    el.addEventListener(
      'keydown',
      (e) => {

        if (e.key === 'Enter') {
          doLogin();
        }

      }
    );

  });

  loginTabs.forEach((tab) => {

    tab.addEventListener(
      'click',
      () => {

        const selectedMode = tab.getAttribute('data-mode');
        setMode(selectedMode === 'guru' ? 'staff' : 'student');

      }
    );

  });

  document.querySelectorAll('[data-staff-mode]').forEach((button) => {
    button.addEventListener('click', () => {
      setMode(button.getAttribute('data-staff-mode'));
    });
  });

  document.querySelectorAll('[data-back-staff]').forEach((button) => {
    button.addEventListener('click', () => setMode('staff'));
  });

  gateCardMasuk.addEventListener(
    'click',
    showLoginBox
  );


  gateCardFaq.addEventListener(
    'click',
    () => {
      location.href = 'faq.html';
    }
  );


  gateCardPortofolio.addEventListener(
    'click',
    () => {
      location.href = 'portofolio.html';
    }
  );


  gateBackBtn.addEventListener(
    'click',
    showLanding
  );
  logoutBtn.addEventListener(
    'click',
    async () => {

      document.dispatchEvent(
        new CustomEvent('aventra:logout')
      );

      clearSession();
      setAdminClassId(null, false);

      try {
        await firebaseAuth.signOut();
      } catch (err) {
        console.error('[auth] logout Firebase gagal:', err);
      }

      showLoginGate();

    }
  );

  async function restoreAppSession(user) {
    try {
      const idToken = await user.getIdToken();
      const response = await fetchWithTimeout(
        `${API_BASE}/.netlify/functions/session`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken })
        }
      );
      const data = await response.json();
      if (!response.ok || !data.ok || data.firebaseUid !== user.uid || !data.token) {
        throw new Error(data.error || 'Sesi tidak dapat dipulihkan.');
      }
      saveSession(data);
      showApp(data);
    } catch (err) {
      console.error('[auth] pemulihan sesi Firebase gagal:', err);
      clearSession();
      showLoginGate();
    }
  }

  const unsubscribeRestore = firebaseAuth.onAuthStateChanged((user) => {
    unsubscribeRestore();
    if (!user) {
      clearSession();
      showLoginGate();
      return;
    }
    restoreAppSession(user);
  }, (err) => {
    console.error('[auth] pemulihan sesi Firebase gagal:', err);
    clearSession();
    showLoginGate();
  });

  window.AventraAuth = {

    getSession,

    getToken: () =>
      (getSession() || {}).token || null,

    getApiBase: () => API_BASE,

    getRole: () =>
      (getSession() || {}).role || null,

    getSelectedClassId: () => {
      const session = getSession();
      if (session?.role === 'admin' || session?.role === 'guru') {
        const selected = sessionStorage.getItem(ADMIN_CLASS_KEY) || null;
        const allowed = session.role === 'admin' ? allClassIds : session.assignedClasses || [];
        return allowed.includes(selected) ? selected : null;
      }
      return session?.classId || null;
    },

    setAdminClassId,

    setMode
  };

})();
