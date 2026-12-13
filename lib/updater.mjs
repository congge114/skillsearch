import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('../', import.meta.url));
const maxDownload = 25 * 1024 * 1024;
const requiredReleaseFiles = [
  'lib/ai.mjs', 'lib/frontmatter.mjs', 'lib/installed-skills.mjs', 'lib/query-translator.mjs',
  'lib/token-store.mjs', 'lib/updater.mjs', 'mcp/bridge.js', 'skills/skillsearch/SKILL.md',
  'package.json', 'lib/github.mjs', 'lib/service.mjs', 'mcp/server.mjs',
  'scripts/cli.mjs', 'sidecars/explorer/main.mjs', 'sidecars/explorer/sidecar.json',
  'sidecars/explorer/public/index.html', 'sidecars/explorer/public/app.js',
  'sidecars/explorer/public/styles.css', 'sidecars/explorer/public/markdown.js', 'assets/logo.svg',
];
const fail = (message, code, status = 400) => Object.assign(new Error(message), { code, status });
const isGitRepo = dir => Boolean(info(join(dir, '.git')));
const info = path => lstatSync(path, { throwIfNoEntry: false });

function versionParts(value) {
  const match = /^v?(\d+(?:\.\d+)*)(?:-([\w.-]+))?(?:\+[\w.-]+)?$/i.exec(String(value).trim());
  if (!match) throw fail('Invalid version', 'INVALID_VERSION');
  return [match[1].split('.').map(BigInt), match[2]?.split('.')];
}

export function compareVersions(a, b) {
  const [left, preA] = versionParts(a);
  const [right, preB] = versionParts(b);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const x = left[i] ?? 0n, y = right[i] ?? 0n;
    if (x !== y) return x > y ? 1 : -1;
  }
  if (!preA || !preB) return Number(!preA) - Number(!preB);
  for (let i = 0; i < Math.min(preA.length, preB.length); i++) {
    const x = preA[i], y = preB[i];
    if (x === y) continue;
    const numericX = /^\d+$/.test(x), numericY = /^\d+$/.test(y);
    if (numericX !== numericY) return numericX ? -1 : 1;
    if (numericX && BigInt(x) === BigInt(y)) continue;
    return (numericX ? BigInt(x) > BigInt(y) : x > y) ? 1 : -1;
  }
  return Math.sign(preA.length - preB.length);
}

export function parseGitHubRepo(input) {
  const value = (typeof input === 'string' ? input : input?.url || '').trim()
    .replace(/^(?:git\+)?https:\/\/github\.com\/|^git@github\.com:/i, '').replace(/\/$/, '').replace(/\.git$/i, '');
  return /^[\w-]+\/[\w.-]+$/.test(value) && !['.', '..'].includes(value.split('/')[1]) ? value : '';
}

function manifest(dir, name) {
  try { return JSON.parse(readFileSync(join(dir, name), 'utf8')); } catch { return {}; }
}

function extractTar(archive, dest) {
  // Bound expansion before asking tar to enumerate and unpack the archive.
  gunzipSync(readFileSync(archive), { maxOutputLength: 128 * 1024 * 1024 });
  const list = flags => execFileSync('tar', [flags, archive], { encoding: 'utf8' }).trimEnd().split('\n');
  if (list('-tzf').some(path => path.startsWith('/') || path.split('/').includes('..')) ||
      list('-tvzf').some(line => !/^[-d]/.test(line))) throw fail('Unsafe archive entry', 'INVALID_ARCHIVE');
  execFileSync('tar', ['-xzf', archive, '-C', dest, '--no-same-owner', '--no-same-permissions']);
}

function defaultTargetDirs(pluginDir, env = process.env) {
  const home = env.HOME || env.USERPROFILE || homedir();
  const codexHome = env.CODEX_HOME ? resolve(env.CODEX_HOME) : join(home, '.codex');
  return [
    pluginDir,
    join(home, '.gemini', 'config', 'plugins', 'skillsearch'),
    join(codexHome, 'plugins', 'local', 'skillsearch-marketplace', 'plugins', 'skillsearch'),
    join(home, '.claude', 'plugins', 'skillsearch'),
  ];
}

export function createUpdater({ currentVersion, tokenStore, getAuth, fetchImpl = globalThis.fetch,
  env = process.env, pluginDir = root, targetDirs, checkTtlMs = 6 * 3600_000,
  extractTarImpl = extractTar }) {
  const targets = [...new Set((targetDirs ?? defaultTargetDirs(pluginDir, env)).map(path => resolve(path)))];
  const cache = new Map();
  let installing = false;
  let installedState = null;

  function installMode() {
    return info(targets[0])?.isSymbolicLink() ? 'symlink' : isGitRepo(targets[0]) ? 'git' : 'copy';
  }

  function getUpdateConfig() {
    const settings = tokenStore.getSettings();
    const plugin = manifest(pluginDir, 'plugin.json');
    return {
      autoCheckUpdates: settings.autoCheckUpdates,
      lastUpdateCheckAt: settings.lastUpdateCheckAt,
      currentVersion,
      installMode: installMode(),
      updateRepo: parseGitHubRepo(settings.updateRepo || env.SKILLSEARCH_UPDATE_REPO ||
        plugin.updateRepo || plugin.repository || manifest(pluginDir, 'package.json').repository),
    };
  }

  function setUpdateConfig({ updateRepo, autoCheckUpdates } = {}) {
    if (updateRepo && !parseGitHubRepo(updateRepo)) throw fail('Invalid GitHub repository', 'INVALID_REPO');
    tokenStore.updateSettings({ updateRepo: updateRepo === undefined ? undefined : parseGitHubRepo(updateRepo), autoCheckUpdates });
    cache.clear();
    const cfg = getUpdateConfig();
    return { ...cfg, status: cfg.updateRepo ? 'unchecked' : 'unconfigured', updateAvailable: false };
  }

  async function request(url, timeout, accept) {
    const address = new URL(url);
    if (address.protocol !== 'https:' || address.username || address.password ||
      !['api.github.com', 'github.com', 'codeload.github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'].includes(address.hostname)) {
      throw fail('Invalid release URL', 'INVALID_URL');
    }
    const auth = await getAuth?.();
    const token = typeof auth === 'string' ? auth : auth?.token;
    const headers = { Accept: accept, 'User-Agent': 'agy-skillsearch/' + (currentVersion || '0.1.0') };
    if (token && address.origin === 'https://api.github.com') headers.Authorization = 'Bearer ' + token;
    return fetchImpl(url, { method: 'GET', headers, signal: AbortSignal.timeout(timeout) });
  }

  async function latest(repo, force) {
    const cached = cache.get(repo);
    if (!force && cached && Date.now() - cached.time < checkTtlMs) return cached;
    const res = await request('https://api.github.com/repos/' + repo + '/releases/latest', 12000, 'application/vnd.github+json');
    if (!res.ok && res.status !== 404) throw fail('GitHub release check failed', 'RELEASE_CHECK_FAILED', res.status);
    const release = res.status === 404 ? null : await res.json();
    const latestVersion = release?.tag_name?.replace(/^v/i, '') || '';
    const status = release ? (compareVersions(latestVersion, currentVersion) > 0 ? 'available' : 'up-to-date') : 'no-release';
    const time = Date.now();
    const entry = {
      release,
      time,
      result: {
        repo,
        updateRepo: repo,
        currentVersion,
        latestVersion,
        status,
        updateAvailable: status === 'available',
        releaseName: release?.name || '',
        releaseNotes: release?.body || '',
        releaseUrl: release?.html_url || '',
        publishedAt: release?.published_at || '',
        checkedAt: time,
        installMode: installMode(),
        autoCheckUpdates: tokenStore.getSettings().autoCheckUpdates,
      },
    };
    tokenStore.updateSettings({ lastUpdateCheckAt: time });
    cache.set(repo, entry);
    return entry;
  }

  async function checkForUpdates({ force = true, repoOverride } = {}) {
    const cfg = getUpdateConfig();
    const repo = parseGitHubRepo(repoOverride ?? cfg.updateRepo);
    return repo
      ? (await latest(repo, force)).result
      : { ...cfg, status: 'unconfigured', updateAvailable: false, repo: '' };
  }

  async function getStatus({ check = false } = {}) {
    const config = getUpdateConfig();
    if (installedState) return { ...config, ...installedState };
    let result = cache.get(config.updateRepo)?.result;
    if (check && config.autoCheckUpdates && config.updateRepo) {
      try {
        result = await checkForUpdates({ force: false });
      } catch (error) {
        result = { status: 'error', error: error.message, updateAvailable: false };
      }
    }
    return { ...getUpdateConfig(), status: config.updateRepo ? 'unchecked' : 'unconfigured', updateAvailable: false, ...result };
  }

  async function download(url, limit) {
    const res = await request(url, 45000, 'application/octet-stream');
    if (!res.ok) throw fail('Release download failed', 'DOWNLOAD_FAILED', res.status);
    const chunks = [];
    let length = 0;
    if (Number(res.headers?.get('content-length')) > limit) {
      await res.body?.cancel();
      throw fail('Download too large', 'DOWNLOAD_TOO_LARGE');
    }
    for await (const chunk of res.body) {
      length += chunk.length;
      if (length > limit) throw fail('Download too large', 'DOWNLOAD_TOO_LARGE');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  async function installUpdate({ expectedVersion, repoOverride } = {}) {
    if (installing) throw fail('Update already running', 'UPDATE_BUSY', 409);
    if (!targets.length) throw fail('Missing update target', 'MISSING_TARGET');
    if (info(targets[0])?.isSymbolicLink()) throw fail('Development install uses a symlink', 'SYMLINK_DEV_INSTALL', 409);
    if (isGitRepo(targets[0])) throw fail('Development install is a Git repository', 'GIT_DEV_INSTALL', 409);
    installing = true;
    let temp;
    const changes = [];
    try {
      const repo = parseGitHubRepo(repoOverride ?? getUpdateConfig().updateRepo);
      if (!repo) throw fail('Configure an update repository', 'UNCONFIGURED');
      const { result, release } = await latest(repo, true);
      if (result.status !== 'available' || (expectedVersion && compareVersions(expectedVersion, result.latestVersion))) {
        throw fail('Release version changed or unavailable', 'VERSION_CONFLICT', 409);
      }
      const assets = release.assets || [];
      const asset = assets.find(item => /\.tar\.gz$/i.test(item.name));
      const assetUrl = item => item.url || item.browser_download_url;
      const filename = asset?.name || basename(new URL(release.tarball_url).pathname);
      const sums = assets.find(item => item.name === filename + '.sha256') || assets.find(item => item.name === 'SHA256SUMS');
      if (!sums) throw fail('Release checksum is required', 'MISSING_CHECKSUM', 400);
      const bytes = await download(asset ? assetUrl(asset) : release.tarball_url, maxDownload);
      const lines = (await download(assetUrl(sums), 1024 * 1024)).toString().trim().split(/\r?\n/);
      const digest = createHash('sha256').update(bytes).digest('hex');
      const verified = lines.some(line => {
        const match = /^([\da-f]{64})(?:\s+\*?(?:\.\/)?(.+))?$/i.exec(line.trim());
        return match?.[1].toLowerCase() === digest && (match[2] === filename || (!match[2] && sums.name === filename + '.sha256'));
      });
      if (!verified) throw fail('Release checksum mismatch', 'CHECKSUM_MISMATCH');
      temp = mkdtempSync(join(tmpdir(), 'skillsearch-'));
      const archive = join(temp, 'release.tar.gz'), extracted = join(temp, 'extracted');
      writeFileSync(archive, bytes);
      mkdirSync(extracted);
      await extractTarImpl(archive, extracted);
      const entries = readdirSync(extracted, { withFileTypes: true });
      const source = entries.length === 1 && entries[0].isDirectory() ? join(extracted, entries[0].name) : extracted;
      const bundle = manifest(source, 'plugin.json');
      if (bundle?.name !== 'skillsearch' || typeof bundle.version !== 'string' ||
          !requiredReleaseFiles.every(path => info(join(source, path))?.isFile())) {
        throw fail('Invalid SkillSearch bundle', 'INVALID_BUNDLE');
      }
      if (compareVersions(bundle.version, result.latestVersion) !== 0) {
        throw fail('Bundle version does not match the release tag', 'INVALID_BUNDLE');
      }
      const installs = new Map(targets.map(target => [target, source]));
      if (targetDirs == null) {
        const home = env.HOME || env.USERPROFILE || homedir();
        const codexHome = env.CODEX_HOME ? resolve(env.CODEX_HOME) : join(home, '.codex');
        for (const base of [codexHome, join(home, '.claude')]) {
          const target = join(base, 'skills', 'skillsearch');
          if (!installs.has(target) && info(target)?.isDirectory()) installs.set(target, join(source, 'skills', 'skillsearch'));
        }
      }
      for (const [target, bundleDir] of installs) {
        const existing = info(target);
        if (target !== targets[0] && (!existing || existing.isSymbolicLink() || (existing.isDirectory() && isGitRepo(target)))) continue;
        if (existing && !existing.isDirectory()) throw fail('Invalid install directory', 'INVALID_TARGET');
        const stage = mkdtempSync(join(dirname(target), '.skillsearch-stage-'));
        const change = { target, stage, backup: target + '.' + randomUUID() + '.bak' };
        changes.push(change);
        cpSync(bundleDir, stage, { recursive: true });
        if (existing) {
          renameSync(target, change.backup);
          change.saved = true;
        }
        renameSync(stage, target);
        change.swapped = true;
      }
    } catch (error) {
      for (const change of changes.reverse()) {
        if (change.swapped) rmSync(change.target, { recursive: true, force: true });
        if (change.saved) renameSync(change.backup, change.target);
      }
      throw error;
    } finally {
      installing = false;
      for (const change of changes) rmSync(change.stage, { recursive: true, force: true });
      if (temp) rmSync(temp, { recursive: true, force: true });
    }
    for (const change of changes) if (change.saved) rmSync(change.backup, { recursive: true, force: true });
    const installedVersion = manifest(targets[0], 'plugin.json').version || expectedVersion || '';
    installedState = { status: 'installed', version: installedVersion, installedVersion, latestVersion: installedVersion, updateAvailable: false, restartRequired: true };
    return { ok: true, ...getUpdateConfig(), ...installedState };
  }
  return { getUpdateConfig, setUpdateConfig, getStatus, checkForUpdates, installUpdate };
}
