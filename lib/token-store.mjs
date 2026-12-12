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
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    chmodSync(dataDir, 0o700);
    return withSettingsLock(dataDir, () => saveSettings(patch));
  }

  function saveSettings(patch) {
    const settings = getSettings();
    for (const [key, fallback] of Object.entries(defaults)) {
      if (Object.hasOwn(patch, key) && typeof patch[key] === typeof fallback) settings[key] = patch[key];
    }
    const temporaryPath = join(dataDir, `.settings-${randomUUID()}.tmp`);
    try {
      writeFileSync(temporaryPath, JSON.stringify(settings), { mode: 0o600, flag: 'wx' });
      renameSync(temporaryPath, settingsPath);
    } finally {
      rmSync(temporaryPath, { force: true });
    }
    return settings;
  }

  function getToken() { return getSettings().token; }

  function setToken(raw) { updateSettings({ token: raw.trim() }); }

  function getSummary() {
    const token = getToken();
    return { hasToken: Boolean(token), masked: maskToken(token) };
  }

  return { getToken, setToken, getSummary, getSettings, updateSettings };
}
