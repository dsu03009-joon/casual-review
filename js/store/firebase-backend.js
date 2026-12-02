// Firebase Realtime Database backend. Loaded from Google's CDN, so no build step is needed.
export const FIREBASE_VERSION = '13.4.0';
const cdn = (name) => `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/${name}.js`;

export async function createFirebaseBackend(firebaseConfig) {
  const [{ initializeApp }, db, auth] = await Promise.all([
    import(cdn('firebase-app')),
    import(cdn('firebase-database')),
    import(cdn('firebase-auth')),
  ]);
  const app = initializeApp(firebaseConfig);
  await auth.signInAnonymously(auth.getAuth(app));
  const database = db.getDatabase(app);
  const r = (path) => db.ref(database, path);
  // onDisconnect fires once; it must be registered again after every reconnect
  const disconnectWrites = [];
  const reconnectListeners = new Set();
  let wasConnected = false;
  db.onValue(r('.info/connected'), (snap) => {
    const connected = snap.val() === true;
    if (connected) {
      for (const [path, value] of disconnectWrites) db.onDisconnect(r(path)).set(value);
      if (wasConnected === false) for (const cb of reconnectListeners) cb();
    }
    wasConnected = connected;
  });

  return {
    async get(path) {
      const snap = await db.get(r(path));
      return snap.exists() ? snap.val() : null;
    },
    async set(path, value) {
      await db.set(r(path), value ?? null);
    },
    async update(path, partial) {
      await db.update(r(path), partial);
    },
    async transact(path, fn) {
      const res = await db.runTransaction(r(path), (cur) => fn(cur ?? null), { applyLocally: false });
      return { committed: res.committed, value: res.snapshot.exists() ? res.snapshot.val() : null };
    },
    subscribe(path, cb) {
      return db.onValue(r(path), (snap) => cb(snap.exists() ? snap.val() : null));
    },
    markOnDisconnect(path, value) {
      disconnectWrites.push([path, value]);
      db.onDisconnect(r(path)).set(value);
    },
    onReconnect(cb) {
      reconnectListeners.add(cb);
      return () => reconnectListeners.delete(cb);
    },
  };
}
