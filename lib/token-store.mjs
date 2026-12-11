import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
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
    const settings = getSettings();
    for (const [key, fallback] of Object.entries(defaults)) {
      if (Object.hasOwn(patch, key) && typeof patch[key] === typeof fallback) settings[key] = patch[key];
    }
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    chmodSync(dataDir, 0o700);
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
