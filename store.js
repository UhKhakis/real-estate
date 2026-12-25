// Where data lives.
//  - Opened inside Claude: a private database tied to the page, synced across devices.
//  - Opened on the website: behind an email and password, in a Firebase database (see config.js).
//  - No Firebase settings: this browser's localStorage only.
// All three keep the same shape: homes = {id: home}, meta = {assumptions, checklist, scan, goal}.
(function () {
  const KEY = 'rental-deals-v1';
  const state = { homes: {}, meta: {}, scans: {}, mode: 'loading', error: '', user: '' };
  let changed = () => {}, db = null, queue = Promise.resolve(), unsaved = 0;
  const WAITING = "You're offline or the connection is slow. Keep this page open and your changes will save when it's back.";

  const saveLocal = () => localStorage.setItem(KEY, JSON.stringify({ homes: state.homes, meta: state.meta }));
  const clean = o => JSON.parse(JSON.stringify(o));

  function openLocal() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
      state.homes = saved.homes || {}; state.meta = saved.meta || {};
      state.mode = 'local';
    } catch (e) {
      state.mode = 'error'; state.error = 'This browser is blocking storage, so nothing can be saved here.';
    }
    changed();
  }

  async function openShared() {
    db = await window.claude.use('db');
    if (!db) {
      state.mode = 'error'; state.error = "Your saved homes can't be reached in this view. Sign in to Claude and open the page again.";
      return changed();
    }
    listenAll('shared');
  }

  function listenAll(mode) {
    const got = { homes: false, meta: false, scans: false };
    const timer = setTimeout(() => {
      state.error = "Your saved homes haven't loaded yet. Check your connection. This page keeps trying.";
      changed();
    }, 10000);
    const listen = name => db.collection(name).limit(1000).onSnapshot(snap => {
      state[name] = Object.fromEntries(snap.docs.map(d => [d.id, d.data()]));
      if (!snap.metadata.fromCache) got[name] = true;
      if (got.homes && got.meta && got.scans) { clearTimeout(timer); state.mode = mode; state.error = ''; }
      changed();
    }, e => {
      clearTimeout(timer); state.mode = 'error';
      state.error = 'The connection to your saved homes was lost. Reopen the page to keep editing.';
      changed();
    });
    listen('homes'); listen('meta'); listen('scans');
  }

  // ---- Firebase: a real login, and a database only the signed-in owner can read ----
  const SDK = 'https://www.gstatic.com/firebasejs/13.4.0/firebase-';
  let auth = null, A = null, newScanKey = null;

  async function openFirebase(config) {
    let F, app, appSdk;
    try {
      const [a, authSdk, dbSdk] = await Promise.all(['app', 'auth', 'firestore'].map(n => import(`${SDK}${n}.js`)));
      appSdk = a; A = authSdk; F = dbSdk;
      app = appSdk.initializeApp(config);
    } catch (e) {
      state.mode = 'error'; state.error = "The sign-in service couldn't load. Check your connection or ad blocker, then reload.";
      return changed();
    }
    auth = A.getAuth(app);
    const store = F.getFirestore(app);
    if (window.FIREBASE_EMULATOR) {
      A.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
      F.connectFirestoreEmulator(store, '127.0.0.1', 8080);
    }
    let wasIn = false;
    A.onAuthStateChanged(auth, user => {
      if (!user) {
        // Reloading clears every trace of the account from the page.
        if (wasIn) return location.reload();
        state.mode = 'signin'; return changed();
      }
      wasIn = true; state.user = user.email; state.mode = 'loading'; changed();
      const at = path => `users/${user.uid}/${path}`;
      db = {
        collection: name => ({ limit: () => ({ onSnapshot: (next, fail) => F.onSnapshot(F.collection(store, at(name)), { includeMetadataChanges: true }, next, fail) }) }),
        doc: path => { const ref = F.doc(store, at(path)); return { set: v => F.setDoc(ref, v), delete: () => F.deleteDoc(ref) }; },
      };
      newScanKey = async () => {
        // A second app instance creates the scan's account without signing you out.
        const side = appSdk.initializeApp(config, 'scan-' + Date.now()), sideAuth = A.initializeAuth(side, { persistence: A.inMemoryPersistence });
        if (window.FIREBASE_EMULATOR) A.connectAuthEmulator(sideAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
        const rand = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
        const e = `scan-${rand(6)}@${config.projectId}.firebaseapp.com`, p = rand(24);
        let made;
        try { made = await A.createUserWithEmailAndPassword(sideAuth, e, p); }
        catch (err) { throw new Error(/admin-restricted|operation-not-allowed/.test(err.code) ? 'Sign-ups are off in Firebase. Turn them on, create the key, then turn them off again.' : "The scan key couldn't be created. Check your connection and try again."); }
        const old = state.meta.scanKey?.uid;
        try {
          await F.setDoc(F.doc(store, at('access/' + made.user.uid)), { created: Date.now() });
          await F.setDoc(F.doc(store, at('meta/scanKey')), { uid: made.user.uid, created: new Date().toLocaleDateString('en-CA') });
          if (old) await F.deleteDoc(F.doc(store, at('access/' + old)));
        } finally { appSdk.deleteApp(side); }
        return btoa(JSON.stringify({ o: user.uid, e, p }));
      };
      listenAll('account');
    });
  }

  const MESSAGES = {
    'auth/too-many-requests': 'Too many tries. Wait a few minutes or reset your password.',
    'auth/network-request-failed': "The sign-in service can't be reached. Check your connection.",
  };
  const explain = e => new Error(MESSAGES[e.code] || 'That email and password don\'t match. Try again or reset your password.');
  const signIn = (email, password) => A.signInWithEmailAndPassword(auth, email, password).catch(e => { throw explain(e); });
  const signOut = () => A.signOut(auth);
  const resetPassword = email => A.sendPasswordResetEmail(auth, email).catch(e => {
    throw new Error(MESSAGES[e.code] || "The reset email couldn't be sent. Check the address.");
  });

  const ready = () => ['shared', 'local', 'account'].includes(state.mode);

  // One write at a time, in order.
  function write(kind, id, value) {
    if (!ready()) return Promise.reject(new Error(state.error || 'Still loading your saved homes. Try again in a moment.'));
    const body = value === null ? null : clean(value);
    if (state.mode === 'local') {
      if (body === null) delete state[kind][id]; else state[kind][id] = body;
      try { saveLocal(); } catch (e) { return Promise.reject(new Error('This browser could not save the change.')); }
      changed();
      return Promise.resolve();
    }
    const send = () => {
      const ref = db.doc(kind + '/' + id);
      return body === null ? ref.delete() : ref.set(body);
    };
    // Firestore keeps its own ordered queue, and shows a change at once even while offline.
    const job = state.mode === 'account' ? send() : queue.then(send);
    if (state.mode !== 'account') queue = job.catch(() => {});
    unsaved++;
    const slow = setTimeout(() => { state.error = WAITING; changed(); }, 5000);
    const settle = () => {
      clearTimeout(slow); unsaved--;
      if (!unsaved && state.error === WAITING) { state.error = ''; changed(); }
    };
    job.then(settle, settle);
    return job.catch(() => { throw new Error("That change didn't save. Check your connection and try again."); });
  }

  window.Store = {
    state, ready, unsaved: () => unsaved > 0, signIn, signOut, resetPassword, createScanKey: () => newScanKey(),
    // Proves who is signed in to the address lookup service.
    token: () => auth.currentUser.getIdToken(),
    start(fn) {
      changed = fn;
      if (window.claude && window.claude.use) return openShared();
      return window.FIREBASE_CONFIG ? openFirebase(window.FIREBASE_CONFIG) : openLocal();
    },
    saveHome: (id, home) => write('homes', id, home),
    deleteHome: id => write('homes', id, null),
    saveMeta: (id, value) => write('meta', id, value),
  };
})();
