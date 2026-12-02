// A JSON tree with the backend interface, shared by the memory and localStorage backends.

const split = (path) => String(path).split('/').filter(Boolean);
const clone = (v) => (v === undefined ? null : structuredClone(v));

function read(root, path) {
  let node = root;
  for (const key of split(path)) {
    if (node === null || typeof node !== 'object' || !(key in node)) return null;
    node = node[key];
  }
  return clone(node);
}

function prune(root, keys) {
  // remove empty parents left behind by a delete
  for (let i = keys.length - 1; i > 0; i--) {
    let parent = root;
    for (const k of keys.slice(0, i)) parent = parent?.[k];
    if (parent && typeof parent === 'object' && Object.keys(parent).length === 0) {
      let gp = root;
      for (const k of keys.slice(0, i - 1)) gp = gp[k];
      delete gp[keys[i - 1]];
    }
  }
}

function write(root, path, value) {
  const keys = split(path);
  if (keys.length === 0) throw new Error('cannot write the root');
  let node = root;
  for (const key of keys.slice(0, -1)) {
    if (node[key] === null || typeof node[key] !== 'object') node[key] = {};
    node = node[key];
  }
  const last = keys[keys.length - 1];
  if (value === null || value === undefined) {
    delete node[last];
    prune(root, keys);
  } else {
    node[last] = clone(value);
  }
}

const related = (a, b) => {
  const pa = split(a).join('/');
  const pb = split(b).join('/');
  return pa === pb || pa.startsWith(pb + '/') || pb.startsWith(pa + '/') || pa === '' || pb === '';
};

export function createTreeBackend({ load = () => ({}), save = () => {} } = {}) {
  let root = load() ?? {};
  const subs = new Set();
  let queue = Promise.resolve();

  const notify = (changedPath) => {
    for (const s of subs) if (related(s.path, changedPath)) s.cb(read(root, s.path));
  };
  const commit = (path) => {
    save(root);
    notify(path);
  };

  return {
    async get(path) {
      return read(root, path);
    },
    async set(path, value) {
      write(root, path, value);
      commit(path);
    },
    async update(path, partial) {
      for (const [k, v] of Object.entries(partial)) write(root, `${path}/${k}`, v);
      commit(path);
    },
    transact(path, fn) {
      const run = async () => {
        const next = fn(read(root, path));
        if (next === undefined) return { committed: false, value: read(root, path) };
        write(root, path, next);
        commit(path);
        return { committed: true, value: read(root, path) };
      };
      const p = queue.then(run, run);
      queue = p.catch(() => {});
      return p;
    },
    subscribe(path, cb) {
      const s = { path, cb };
      subs.add(s);
      cb(read(root, path));
      return () => subs.delete(s);
    },
    markOnDisconnect() {},
    onReconnect() {
      return () => {};
    },
    // used by the localStorage backend when another tab changes the data
    _replaceRoot(newRoot) {
      root = newRoot ?? {};
      notify('');
    },
  };
}
