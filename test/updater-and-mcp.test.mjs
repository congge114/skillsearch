import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { createAiService } from '../lib/ai.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { Worker } from 'node:worker_threads';
import { dirname, join } from 'node:path';
import { createUpdater, compareVersions, parseGitHubRepo } from '../lib/updater.mjs';
import { createTokenStore } from '../lib/token-store.mjs';
import { detectWorkspaceStack, inspectInstalledSkill, readInstalledSkillFile, scanInstalledSkills } from '../lib/installed-skills.mjs';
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

test('concurrent settings patches preserve fields written by another writer', async t => {
  const dir = temp(t);
  const store = createTokenStore({ dataDir: dir });
  const source = new URL('../lib/token-store.mjs', import.meta.url).href;
  const start = new Int32Array(new SharedArrayBuffer(4));
  const patches = [{ aiModel: 'demo' }, { updateRepo: 'demo/repo' }];
  const workers = patches.map(patch => {
    const script = new URL('data:text/javascript,' + encodeURIComponent(`
      import { parentPort, workerData } from 'node:worker_threads';
      import { createTokenStore } from ${JSON.stringify(source)};
      const { dir, start, patch } = workerData;
      const store = createTokenStore({ dataDir: dir });
      parentPort.postMessage('ready');
      for (let round = 1; round <= 12; round++) {
        while (Atomics.load(start, 0) < round) Atomics.wait(start, 0, round - 1);
        store.updateSettings(patch);
        parentPort.postMessage(round);
      }
    `));
    return new Worker(script, { workerData: { dir, start, patch } });
  });
  t.after(() => Promise.all(workers.map(worker => worker.terminate())));
  await Promise.all(workers.map(worker => once(worker, 'message')));
  for (let round = 1; round <= 12; round++) {
    store.updateSettings({ aiModel: '', updateRepo: '' });
    const completed = workers.map(worker => once(worker, 'message'));
    Atomics.store(start, 0, round);
    Atomics.notify(start, 0);
    await Promise.all(completed);
    assert.equal(store.getSettings().aiModel, 'demo');
    assert.equal(store.getSettings().updateRepo, 'demo/repo');
  }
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
  let bundleVersion = '2', incomplete = true;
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
      write(destination, 'wrapper/plugin.json', JSON.stringify({ name: 'skillsearch', version: bundleVersion }));
      write(destination, 'wrapper/lib/github.mjs', '');
      write(destination, 'wrapper/sidecars/explorer/main.mjs', '');
      if (!incomplete) {
        for (const path of ['lib/ai.mjs', 'lib/frontmatter.mjs', 'lib/installed-skills.mjs', 'lib/query-translator.mjs',
          'lib/token-store.mjs', 'lib/updater.mjs', 'mcp/bridge.js', 'skills/skillsearch/SKILL.md',
          'package.json', 'lib/service.mjs', 'scripts/cli.mjs', 'mcp/server.mjs', 'sidecars/explorer/sidecar.json',
          'sidecars/explorer/public/index.html', 'sidecars/explorer/public/app.js',
          'sidecars/explorer/public/styles.css', 'sidecars/explorer/public/markdown.js', 'assets/logo.svg']) {
          write(destination, 'wrapper/' + path, '');
        }
      }
    } };
  const dev = join(dir, 'dev');
  mkdirSync(join(dev, '.git'), { recursive: true });
  await assert.rejects(createUpdater({ ...options, targetDirs: [dev] }).installUpdate(), { code: 'GIT_DEV_INSTALL', status: 409 });
  const unsigned = createUpdater({ ...options, fetchImpl: async () =>
    Response.json({ tag_name: 'v2', assets: [asset('release.tar.gz')] }) });
  await assert.rejects(unsigned.installUpdate(), { code: 'MISSING_CHECKSUM', status: 400 });
  const link = join(dir, 'link');
  symlinkSync(target, link);
  await assert.rejects(createUpdater({ ...options, targetDirs: [link] }).installUpdate(), { code: 'SYMLINK_DEV_INSTALL', status: 409 });
  const updater = createUpdater(options);
  await assert.rejects(updater.installUpdate(), { code: 'CHECKSUM_MISMATCH' });
  assert.equal(extracted, 0);
  checksum = createHash('sha256').update(bytes).digest('hex');
  await assert.rejects(updater.installUpdate(), { code: 'INVALID_BUNDLE' });
  assert.equal(readFileSync(join(target, 'old'), 'utf8'), 'original');
  incomplete = false;
  bundleVersion = '1';
  await assert.rejects(updater.installUpdate(), { code: 'INVALID_BUNDLE' });
  assert.equal(readFileSync(join(target, 'old'), 'utf8'), 'original');
  bundleVersion = '2';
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
  const input = { query: 'foo', category: 'all', sort: 'stars', owner: 'org', repo: 'demo',
    ref: 'main', preferredPath: 'SKILL.md', view: 'repo' };
  assert.deepEqual(Object.keys(open.inputSchema.properties).sort(), Object.keys(input).sort());
  assert.deepEqual(await tool('open', input), { ...input, resourceUri: resource.uri });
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

test('library is private, normalized, bounded and independent from settings', t => {
  const dataDir = temp(t), store = createTokenStore({ dataDir });
  const entry = { owner: ' Org ', repo: 'App', skillFilePath: 'SKILL.md', name: ' Demo ' };
  assert.deepEqual(store.getLibrary(), { bookmarks: [], recent: [] });
  assert.equal(store.toggleBookmark(entry).bookmarked, true);
  assert.equal(store.getLibrary().bookmarks[0].id, 'org/app::skill.md');
  assert.equal(store.toggleBookmark({ ...entry, repo: 'app' }).bookmarked, false);
  assert.throws(() => store.recordRecent({ ...entry, skillFilePath: '../secret' }));
  assert.throws(() => store.toggleBookmark({ ...entry, owner: 'a/b' }));
  for (let i = 0; i < 21; i++) store.recordRecent({ ...entry, repo: String(i) });
  const { recent } = store.recordRecent({ ...entry, repo: '1' });
  assert.equal(recent.length, 20);
  assert.equal(recent[0].name, 'Demo');
  assert.equal(recent[0].repo, '1');
  assert.equal(statSync(join(dataDir, 'library.json')).mode & 0o777, 0o600);
  assert.deepEqual(store.clearRecent(), { recent: [] });
  assert.deepEqual(createTokenStore({ dataDir }).getLibrary().recent, []);
});

test('installed provenance, workspace recommendations and verified MCP diff', async t => {
  const home = temp(t), env = { HOME: home };
  const skillPath = join(home, '.codex/skills/demo');
  write(skillPath, 'SKILL.md', 'old');
  write(skillPath, 'script.js', 'fetch(url)');
  write(skillPath, '.skillsearch-source.json', JSON.stringify({
    owner: 'org', repo: 'app', skillFilePath: 'demo/SKILL.md', commitSha: 'a'.repeat(40),
  }));
  write(home, '.codex/skills/other/SKILL.md', '---\nrepository: https://github.com/org/other.git\n---\n');
  const { byRepo } = await scanInstalledSkills({ env });
  assert.equal(byRepo['org/app'][0].sourceSkillPath, 'demo/SKILL.md');
  assert.equal(byRepo['org/app'][0].commitSha, 'a'.repeat(40));
  assert.equal(byRepo['org/other'][0].sourceRepo, 'org/other');
  assert.equal((await readInstalledSkillFile({ env, skillPath, filePath: 'script.js' })).signals[0].kind, 'network');
  write(home, 'package.json', JSON.stringify({ dependencies: { react: '*' } }));
  write(home, 'playwright.config.ts', '');
  write(home, 'Dockerfile', '');
  const stack = await detectWorkspaceStack({ workspaceUris: [home, home, 'relative', 'https://example.com'] });
  assert.equal(stack.workspaceCount, 1);
  for (const id of ['react', 'playwright', 'docker']) assert.ok(stack.recommendations.some(item => item.id === id));
  let reads = 0;
  const server = createMcpServer({ env, githubClient: { readRepoFile: async (owner, repo, path) => {
    reads++;
    assert.equal(path, 'demo/SKILL.md');
    return { content: 'new' };
  } } });
  const diff = async dir => (await server.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: { name: 'skillsearch_installed_diff', arguments: {
      skillPath: dir, owner: 'org', repo: 'app', remotePath: 'demo/SKILL.md',
    } } })).result.structuredContent;
  assert.equal((await diff(home)).code, 'INSTALLED_SKILL_NOT_FOUND');
  assert.equal((await diff(skillPath)).added, 1);
  assert.equal(reads, 1);
});

test('AI keys stay scoped to provider and endpoint, including IPv6 loopback', async () => {
  const settings = {};
  let failure;
  const ai = createAiService({
    env: {}, tokenStore: { getSettings: () => settings, updateSettings: patch => Object.assign(settings, patch) },
    fetchImpl: async () => { throw failure; },
  });
  ai.setAiConfig({ provider: 'openai', baseUrl: 'https://example.org/v1/', apiKey: 'test' });
  ai.setAiConfig({ baseUrl: 'https://example.org/v1' });
  assert.equal(settings.aiApiKey, 'test');
  ai.setAiConfig({ baseUrl: 'http://[::1]:8080/v1', apiKey: ' ' });
  assert.equal(settings.aiApiKey, '');
  for (const name of ['TimeoutError', 'AbortError']) {
    failure = Object.assign(new Error(), { name });
    await assert.rejects(ai.testConnection(), { status: 504, code: 'AI_TIMEOUT' });
  }
  failure = new TypeError('network');
  await assert.rejects(ai.testConnection(), { status: 502, code: 'AI_UNAVAILABLE' });
  ai.setAiConfig({ apiKey: 'replacement' });
  ai.setAiConfig({ provider: 'gemini' });
  assert.equal(settings.aiApiKey, '');
});

test('MCP gates write tools and strips UI credentials and install overrides', async () => {
  const server = createMcpServer({ aiService: { setAiConfig: args => args }, updater: { installUpdate: args => args } });
  const token = server.buildAppHtml().match(/const uiToken = "([a-f0-9]{32})"/)[1];
  for (const name of ['skillsearch_update_install', 'skillsearch_ai_config']) {
    const call = args => server.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
    const denied = await call({});
    assert.equal(denied.result.structuredContent.status, 403);
    assert.equal(denied.result.structuredContent.code, 'UI_ONLY_ACTION');
    const allowed = await call({ _uiToken: token, repoOverride: 'org/foo', repo: 'org/bar' });
    assert.ok(!allowed.result.isError);
    assert.ok(!('_uiToken' in allowed.result.structuredContent));
    if (name === 'skillsearch_update_install') assert.equal(allowed.result.structuredContent.repoOverride, undefined);
  }
});

const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('bridge unwraps early tool input once and cancels pending calls', async () => {
  let receive, sent;
  const window = {
    parent: { postMessage: msg => { sent = msg; } },
    addEventListener: (_, fn) => { receive = fn; }, dispatchEvent() {},
  };
  runInNewContext(source('mcp/bridge.js'), { window, document: { documentElement: {} },
    URL, DOMException, CustomEvent: class {}, setTimeout, clearTimeout });
  const send = data => receive({ source: window.parent, data: { jsonrpc: '2.0', ...data } });
  send({ id: sent.id, result: {} });
  send({ method: 'ui/notifications/tool-input', params: { arguments: { query: 'react' } } });
  assert.equal(window.sidecar.consumeToolInput().query, 'react');
  assert.equal(window.sidecar.consumeToolInput(), undefined);
  const controller = new AbortController();
  const request = window.sidecar.fetch('/api/ai/config', { signal: controller.signal });
  await new Promise(resolve => setImmediate(resolve));
  controller.abort();
  await assert.rejects(request, { name: 'AbortError' });
  assert.equal(sent.params.arguments._uiToken, '__SKILLSEARCH_UI_TOKEN__');
});

test('empty markdown heading terminates and stays out of the TOC', () => {
  const node = () => ({ textContent: '', appendChild() {} });
  const context = { window: {}, document: { createElement: node, createDocumentFragment: node }, toc: [] };
  runInNewContext(source('sidecars/explorer/public/markdown.js') +
    "\nwindow.SkillSearchMarkdown.renderMarkdownToFragment('# ', { toc });", context, { timeout: 1000 });
  assert.equal(context.toc.length, 0);
});

test('CLI refresh flag preserves the positional query', () => {
  const cli = source('scripts/cli.mjs');
  const parse = runInNewContext('(' + cli.slice(cli.indexOf('function parseArgs'), cli.indexOf('function splitRepo')) + ')');
  const { positional, flags } = parse(['search', '--refresh', 'react']);
  assert.deepEqual([...positional], ['search', 'react']);
  assert.equal(flags.refresh, true);
});

test('custom Codex home preserves valid source refs during inspection', async t => {
  const home = temp(t);
  const env = { HOME: home, CODEX_HOME: join(home, 'custom') };
  const skillPath = join(env.CODEX_HOME, 'skills', 'demo');
  write(skillPath, 'SKILL.md', '---\nname: demo\n---\n');
  for (const ref of ['feature/demo', 'bad ref', 'a..b', 'x'.repeat(257)]) {
    write(skillPath, '.skillsearch-source.json', JSON.stringify({ ref }));
    const detail = await inspectInstalledSkill({ skillPath, env });
    assert.equal(detail.sourceRef, ref === 'feature/demo' ? ref : '');
  }
});
