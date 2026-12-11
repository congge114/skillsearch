import { chmodSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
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

  function getToken() {
    try {
      const settings = JSON.parse(readFileSync(settingsPath, 'utf8'));
      return typeof settings?.token === 'string' ? settings.token : '';
    } catch {
      return '';
    }
  }

  function setToken(raw) {
    const token = raw.trim();
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    chmodSync(dataDir, 0o700);
    const temporaryPath = join(dataDir, `.settings-${randomUUID()}.tmp`);
    try {
      writeFileSync(temporaryPath, JSON.stringify({ token }), { mode: 0o600, flag: 'wx' });
      renameSync(temporaryPath, settingsPath);
    } finally {
      try {
        unlinkSync(temporaryPath);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
  }

  function getSummary() {
    const token = getToken();
    return { hasToken: Boolean(token), masked: maskToken(token) };
  }

  return { getToken, setToken, getSummary };
}
