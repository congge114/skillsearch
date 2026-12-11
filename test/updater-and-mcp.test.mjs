import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createUpdater, compareVersions, parseGitHubRepo } from '../lib/updater.mjs';
import { createTokenStore } from '../lib/token-store.mjs';
import { inspectInstalledSkill, readInstalledSkillFile, scanInstalledSkills } from '../lib/installed-skills.mjs';
import { createMcpServer } from '../mcp/server.mjs';

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'skillsearch-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function write(dir, file, content) {
  const path = join(dir, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}
test('versions and repository references', () => {
  assert.equal(compareVersions('v1.10.0', '1.2'), 1);
  assert.equal(compareVersions('1.2', '1.2.0+build'), 0);
  assert.equal(compareVersions('1.2.0-rc.1', '1.2'), -1);
  assert.equal(compareVersions('1-rc.10', '1-rc.2'), 1);
  for (const repo of ['org/app', 'https://github.com/org/app.git', { url: 'git+https://github.com/org/app.git' }]) {
    assert.equal(parseGitHubRepo(repo), 'org/app');
  }
  assert.equal(parseGitHubRepo('https://example.org/org/app'), '');
});
test('settings retain the token and update configuration across writes', t => {
  const dir = temp(t), store = createTokenStore({ dataDir: dir });
  store.setToken(' first ');
  store.updateSettings({ updateRepo: 'org/app', autoCheckUpdates: false, unknown: true });
  assert.equal(store.getToken(), 'first');
  store.setToken(' next ');
  assert.deepEqual(store.getSettings(), {
    token: 'next',
    updateRepo: 'org/app',
    autoCheckUpdates: false,
    lastUpdateCheckAt: 0,
    aiProvider: 'openai',
    aiBaseUrl: '',
    aiModel: '',
    aiApiKey: '',
    aiAutoSummary: false,
  });
  assert.equal(statSync(join(dir, 'settings.json')).mode & 0o777, 0o600);
});

test('release status, repository precedence, authorization and cache', async t => {
  const dir = temp(t), tokenStore = createTokenStore({ dataDir: dir });
  const env = {};
  let calls = 0, tag = 'v2.0';
  const updater = createUpdater({ currentVersion: '1', tokenStore, pluginDir: dir, env, getAuth: () => ({ token: 'test' }),
    fetchImpl: async (url, options) => {
      calls++;
      assert.equal(url, 'https://api.github.com/repos/user/app/releases/latest');
      assert.equal(options.headers.Authorization, 'Bearer test');
      return tag ? Response.json({ tag_name: tag }) : new Response(null, { status: 404 });
    } });
  assert.equal((await updater.checkForUpdates()).status, 'unconfigured');
  write(dir, 'package.json', JSON.stringify({ repository: 'pkg/app' }));
  assert.equal(updater.getUpdateConfig().updateRepo, 'pkg/app');
  write(dir, 'plugin.json', JSON.stringify({ updateRepo: 'plugin/app' }));
  assert.equal(updater.getUpdateConfig().updateRepo, 'plugin/app');
  env.SKILLSEARCH_UPDATE_REPO = 'env/app';
  assert.equal(updater.getUpdateConfig().updateRepo, 'env/app');
  updater.setUpdateConfig({ updateRepo: 'user/app' });
  assert.equal((await updater.checkForUpdates()).status, 'available');
  assert.equal((await updater.getStatus({ check: true })).latestVersion, '2.0');
  assert.equal(calls, 1);
  tag = '1';
  assert.equal((await updater.checkForUpdates()).status, 'up-to-date');
  tag = '';
  assert.equal((await updater.checkForUpdates()).status, 'no-release');
});

test('update verifies the archive, swaps installs, and rolls back on a secondary failure', async t => {
  const dir = temp(t), target = join(dir, 'primary'), secondary = join(dir, 'secondary');
  write(target, 'old', 'original');
  const tokenStore = createTokenStore({ dataDir: join(dir, 'settings') });
  tokenStore.updateSettings({ updateRepo: 'org/app' });
  const bytes = Buffer.from('archive');
  let checksum = '0'.repeat(64), extracted = 0;
  const base = 'https://github.com/org/app/releases/download/v2/';
  const asset = name => ({ name, browser_download_url: base + name });
  const options = { currentVersion: '1', tokenStore, targetDirs: [target, secondary], pluginDir: target,
    fetchImpl: async url => {
      if (url === base + 'SHA256SUMS') return new Response(checksum + '  release.tar.gz\n');
      if (url === base + 'release.tar.gz') return new Response(bytes);
      return Response.json({ tag_name: 'v2', assets: [asset('release.tar.gz'), asset('SHA256SUMS')] });
    },
    extractTarImpl: (archive, destination) => {
      assert.deepEqual(readFileSync(archive), bytes);
      extracted++;
      write(destination, 'wrapper/plugin.json', JSON.stringify({ name: 'skillsearch', version: '2' }));
      write(destination, 'wrapper/lib/github.mjs', '');
      write(destination, 'wrapper/sidecars/explorer/main.mjs', '');
    } };
  const link = join(dir, 'link');
  symlinkSync(target, link);
  await assert.rejects(createUpdater({ ...options, targetDirs: [link] }).installUpdate(), { code: 'SYMLINK_DEV_INSTALL', status: 409 });
  const updater = createUpdater(options);
  await assert.rejects(updater.installUpdate(), { code: 'CHECKSUM_MISMATCH' });
  assert.equal(extracted, 0);
  checksum = createHash('sha256').update(bytes).digest('hex');
  writeFileSync(secondary, 'invalid target');
  await assert.rejects(updater.installUpdate(), { code: 'INVALID_TARGET' });
  assert.equal(readFileSync(join(target, 'old'), 'utf8'), 'original');
  rmSync(secondary);
  mkdirSync(secondary);
  assert.equal((await updater.installUpdate({ expectedVersion: 'v2' })).status, 'installed');
  for (const path of [target, secondary]) assert.equal(JSON.parse(readFileSync(join(path, 'plugin.json'))).version, '2');
});

test('scanner covers default hosts, both workspace roots and explicit overrides', async t => {
  const home = temp(t);
  for (const dir of ['.gemini/config/skills', '.codex/skills', '.claude/skills', '.agents/skills', '.agent/skills']) {
    write(home, dir + '/demo/SKILL.md', '---\nname: demo\n---\n');
  }
  const opts = { env: { HOME: home }, workspaceUris: [home] };
  const result = await scanInstalledSkills(opts);
  assert.deepEqual(result.skills.map(s => s.host).sort(), ['antigravity', 'claude', 'codex', 'workspace', 'workspace']);
  const explicit = await scanInstalledSkills({ ...opts, globalDir: join(home, 'missing'),
    extraGlobalDirs: [{ dir: join(home, '.codex/skills'), host: 'codex' }] });
  assert.equal(explicit.skills.length, 3);
});

test('MCP initialization, bundled resource, sidebar tool and API dispatch', async () => {
  const server = createMcpServer({ version: '1.2.3', githubClient: {
    searchSkills: args => ({ query: args.query }), getStatus: () => ({ connected: true }),
  }, updater: { checkForUpdates: () => ({ status: 'available' }) } });
  const call = async (method, params) => (await server.handleMessage({ jsonrpc: '2.0', id: 1, method, params })).result;
  const tool = async (name, args) => (await call('tools/call', { name: 'skillsearch_' + name, arguments: args })).structuredContent;
  assert.ok((await call('initialize')).capabilities.extensions['io.modelcontextprotocol/ui']);
  assert.equal(await server.handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  const [resource] = (await call('resources/list')).resources;
  assert.equal(resource.mimeType, 'text/html;profile=mcp-app');
  assert.deepEqual(await call('resources/templates/list'), { resourceTemplates: [] });
  const html = (await call('resources/read', { uri: resource.uri })).contents[0].text;
  for (const needle of ['ui/initialize', '1.2.3', '<style>', 'data:image/svg+xml;base64,', 'skillsearch:tool-input']) assert.ok(html.includes(needle));
  assert.doesNotMatch(html, /<script src=|href="\/styles.css"|src="\/logo.svg"/);
  const open = (await call('tools/list')).tools.find(item => item.name === 'skillsearch_open');
  assert.equal(open.title, 'SkillSearch');
  assert.equal(open._meta.ui.resourceUri, resource.uri);
  assert.deepEqual(open._meta['openai/ui'].entrypoints, [{ type: 'global' }, { type: 'thread' }]);
  assert.deepEqual(await tool('open', {}), { resourceUri: resource.uri });
  assert.deepEqual(await tool('search', { q: 'demo' }), { query: 'demo' });
  assert.equal((await tool('status')).version, '1.2.3');
  assert.equal((await tool('update_check')).status, 'available');
});

test('inspectInstalledSkill reads local SKILL.md and blocks path traversal', async t => {
  const home = temp(t);
  const skillDir = join(home, '.codex/skills/my-helper');
  write(home, '.codex/skills/my-helper/SKILL.md', '---\nname: my-helper\ndescription: Local helper skill\n---\n# Usage\nRun helper.');
  write(home, '.codex/skills/my-helper/scripts/run.sh', '#!/bin/sh\necho ok\n');
  write(home, 'secret.txt', 'top-secret');

  const detail = await inspectInstalledSkill({ skillPath: skillDir, env: { HOME: home } });
  assert.equal(detail.local, true);
  assert.equal(detail.fullName, 'my-helper');
  assert.equal(detail.initialFile.path, 'SKILL.md');
  assert.equal(detail.repoSummary.hasScripts, true);

  const script = await readInstalledSkillFile({ skillPath: skillDir, filePath: 'scripts/run.sh', env: { HOME: home } });
  assert.match(script.content, /echo ok/);

  await assert.rejects(
    readInstalledSkillFile({ skillPath: skillDir, filePath: '../../../secret.txt', env: { HOME: home } }),
    err => err.code === 'INVALID_PATH' && err.status === 400
  );
  await assert.rejects(
    inspectInstalledSkill({ skillPath: home, env: { HOME: home } }),
    err => err.code === 'INSTALLED_SKILL_NOT_FOUND' && err.status === 404
  );
});
