import { chmodSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function resolveDataDir(env = process.env) {
  return env.ANTIGRAVITY_EXECUTABLE_DATA_DIR ||
    join(homedir(), '.gemini', 'antigravity', 'plugin_data', 'skillsearch');
}

export function maskToken(token) {
  if (!token) return '';
  if (token.length <= 8) return '••••';
  return token.slice(0, 4) + '••••' + token.slice(-4);
}

// Each writer owns its ticket. Announce before choosing a sequence number so
// simultaneous writers can break ties by ID without deleting another writer's lock.
function withSettingsLock(dataDir, write) {
  const dir = join(dataDir, '.writers');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const id = process.pid + '-' + randomUUID();
  const pending = 'pending.' + id;
  let path = join(dir, pending);
  writeFileSync(path, '', { flag: 'wx', mode: 0o600 });
  try {
    const tickets = readdirSync(dir);
    const sequence = Math.max(0, ...tickets.map(name => Number(name.split('.')[0]) || 0)) + 1;
    const ticket = String(sequence).padStart(16, '0') + '.' + id;
    const readyPath = join(dir, ticket);
    renameSync(path, readyPath);
    path = readyPath;
    const deadline = Date.now() + 5000;
    const timer = new Int32Array(new SharedArrayBuffer(4));
    while (readdirSync(dir).some(name => {
      if (!name.startsWith('pending.') && name >= ticket) return false;
      const pid = Number(name.split('.')[1]?.split('-')[0]);
      if (!Number.isSafeInteger(pid) || pid <= 0) return false;
      try { process.kill(pid, 0); } catch (err) {
        if (err.code === 'ESRCH') {
          rmSync(join(dir, name), { force: true });
          return false;
        }
      }
      return true;
    })) {
      if (Date.now() >= deadline) throw new Error('Settings busy. Retry saving.');
      Atomics.wait(timer, 0, 0, 5);
    }
    return write();
  } finally {
    rmSync(path, { force: true });
  }
}

function atomicWriteJson(dataDir, filename, value) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  chmodSync(dataDir, 0o700);
  return withSettingsLock(dataDir, () => {
    // Resolve updates inside the lock so concurrent writers see the latest state.
    const data = typeof value === 'function' ? value() : value;
    const tmp = join(dataDir, '.' + filename + '-' + randomUUID() + '.tmp');
    try {
      writeFileSync(tmp, JSON.stringify(data), { mode: 0o600, flag: 'wx' });
      renameSync(tmp, join(dataDir, filename));
      return data;
    } finally {
      rmSync(tmp, { force: true });
    }
  });
}

function libraryEntry(entry) {
  const clean = key => typeof entry?.[key] === 'string' ? entry[key].trim() : '';
  const owner = clean('owner'), repo = clean('repo'), skillFilePath = clean('skillFilePath');
  if (![owner, repo].every(part => /^[\w.-]{1,100}$/.test(part) && !/^\.\.?$/.test(part)) ||
      !skillFilePath || skillFilePath.length > 500 || /[\\\x00-\x1f\x7f-\x9f]/.test(skillFilePath) ||
      skillFilePath.split('/').some(part => !part || part === '.' || part === '..')) {
    throw Object.assign(new Error('Invalid library entry.'), { status: 400, code: 'INVALID_ENTRY' });
  }
  const fullName = owner + '/' + repo;
  const item = { id: (fullName + '::' + skillFilePath).toLowerCase(), owner, repo, fullName, skillFilePath };
  for (const [key, limit] of Object.entries({ name: 160, skillName: 160, description: 500, ref: 256, commitSha: 40 })) {
    if (clean(key)) item[key] = clean(key).slice(0, limit);
  }
  if (Number.isSafeInteger(entry.stars)) item.stars = entry.stars;
  return item;
}

export function createTokenStore({ dataDir = resolveDataDir() } = {}) {
  const settingsPath = join(dataDir, 'settings.json');

  const defaults = {
    token: '',
    updateRepo: '',
    autoCheckUpdates: true,
    lastUpdateCheckAt: 0,
    aiProvider: 'openai',
    aiBaseUrl: '',
    aiModel: '',
    aiApiKey: '',
    aiAutoSummary: false,
  };

  function getSettings() {
    try {
      const settings = JSON.parse(readFileSync(settingsPath, 'utf8'));
      return Object.fromEntries(Object.entries(defaults).map(([key, fallback]) =>
        [key, typeof settings?.[key] === typeof fallback ? settings[key] : fallback]));
    } catch {
      return { ...defaults };
    }
  }

  function updateSettings(patch) {
    return atomicWriteJson(dataDir, 'settings.json', () => {
      const settings = getSettings();
      for (const [key, fallback] of Object.entries(defaults)) {
        if (Object.hasOwn(patch, key) && typeof patch[key] === typeof fallback) settings[key] = patch[key];
      }
      return settings;
    });
  }

  function getLibrary() {
    try {
      const { bookmarks, recent } = JSON.parse(readFileSync(join(dataDir, 'library.json'), 'utf8'));
      return {
        bookmarks: Array.isArray(bookmarks) ? bookmarks.slice(0, 100) : [],
        recent: Array.isArray(recent) ? recent.slice(0, 20) : [],
      };
    } catch {
      return { bookmarks: [], recent: [] };
    }
  }

  function updateLibrary(change) {
    return atomicWriteJson(dataDir, 'library.json', () => change(getLibrary()));
  }

  function toggleBookmark(entry) {
    const item = libraryEntry(entry);
    const { bookmarks } = updateLibrary(library => {
      const others = library.bookmarks.filter(row => row.id !== item.id);
      if (others.length === library.bookmarks.length) others.unshift(item);
      return { ...library, bookmarks: others.slice(0, 100) };
    });
    return { bookmarked: bookmarks[0]?.id === item.id, bookmarks };
  }

  function recordRecent(entry) {
    const item = libraryEntry(entry);
    const { recent } = updateLibrary(library => ({
      ...library, recent: [item, ...library.recent.filter(row => row.id !== item.id)].slice(0, 20),
    }));
    return { recent };
  }

  function clearRecent() {
    updateLibrary(library => ({ ...library, recent: [] }));
    return { recent: [] };
  }

  function getToken() { return getSettings().token; }

  function setToken(raw) { updateSettings({ token: raw.trim() }); }

  function getSummary() {
    const token = getToken();
    return { hasToken: Boolean(token), masked: maskToken(token) };
  }

  return { getToken, setToken, getSummary, getSettings, updateSettings, getLibrary, toggleBookmark, recordRecent, clearRecent };
}
