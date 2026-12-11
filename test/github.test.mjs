import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildFileTree, extractSkillDirs, parseSkillFrontmatter } from '../lib/frontmatter.mjs';
import { createGitHubClient, validateOwnerRepo, validateRepoPath } from '../lib/github.mjs';
import { createTokenStore, maskToken, resolveDataDir } from '../lib/token-store.mjs';
import { startStandaloneServer } from '../sidecars/explorer/main.mjs';

const noGh = async () => { throw new Error('gh unavailable'); };
const apiResponse = (data, status = 200) => Response.json(data, {
  status,
  headers: {
    'X-RateLimit-Limit': '60',
    'X-RateLimit-Remaining': '59',
    'X-RateLimit-Reset': '1234',
  },
});
const repo = (fullName, stars = 0) => ({
  full_name: fullName, stargazers_count: stars, default_branch: 'main',
});
const gitFile = content => ({ type: 'file', encoding: 'base64', content: Buffer.from(content).toString('base64') });
const entries = [
  { path: 'skill.md', type: 'blob' },
  { path: 'kits/web/skill.md', type: 'blob' },
  { path: 'SKILL.md', type: 'blob', size: 25 },
  { path: 'kits/web/notes.txt', type: 'blob' },
  { path: 'extras/skill.md', type: 'blob' },
  { path: 'kits/web/SKILL.md', type: 'blob' },
  { path: 'empty', type: 'tree' },
  { path: 'kits/SKILL.md', type: 'tree' },
];

test('parses CRLF frontmatter, quoted strings, block scalars and simple lists', () => {
  const markdown = [
    '---', 'name: "Web skill"', "author: 'It''s me'", 'description: >-', '  First line', '  second line',
    '', '  Second paragraph', 'script: |', '  one', '  two',
    'tags: [a, "b, c"]', 'tools:', '  - npm', '  - node', '---', '# Body',
  ].join('\r\n');
  assert.deepEqual(parseSkillFrontmatter(markdown), {
    frontmatter: {
      name: 'Web skill', author: "It's me", description: 'First line second line\nSecond paragraph',
      script: 'one\ntwo\n', tags: ['a', 'b, c'], tools: ['npm', 'node'],
    },
    body: '# Body',
    hasFrontmatter: true,
  });
  assert.deepEqual(parseSkillFrontmatter('---\nname: unfinished'), {
    frontmatter: {}, body: '---\nname: unfinished', hasFrontmatter: false,
  });
  assert.equal(parseSkillFrontmatter('---\nx: |-\n  a\n---').frontmatter.x, 'a');
  assert.equal(parseSkillFrontmatter('---\nx: >\n  a\n  b\n---').frontmatter.x, 'a b\n');
});

test('finds skill directories and builds sorted trees scoped to a base path', () => {
  assert.deepEqual(extractSkillDirs(entries), [
    { skillFilePath: 'SKILL.md', skillDir: '', dirName: '' },
    { skillFilePath: 'extras/skill.md', skillDir: 'extras', dirName: 'extras' },
    { skillFilePath: 'kits/web/SKILL.md', skillDir: 'kits/web', dirName: 'web' },
  ]);
  const tree = buildFileTree(entries);
  assert.deepEqual(tree.map(node => node.name), ['empty', 'extras', 'kits', 'SKILL.md', 'skill.md']);
  assert.equal(tree[3].size, 25);
  assert.equal(tree[3].isSkillFile, true);
  assert.deepEqual(buildFileTree(entries, { basePath: 'kits/web/' }).map(node => [node.path, node.relPath]), [
    ['kits/web/SKILL.md', 'SKILL.md'], ['kits/web/notes.txt', 'notes.txt'], ['kits/web/skill.md', 'skill.md'],
  ]);
});

test('merges authenticated search matches, enriches code-only repos and caches ranked results', async () => {
  const calls = [];
  const client = createGitHubClient({
    env: { GH_TOKEN: 'secret-token' },
    fetchImpl: async (input, { headers, signal }) => {
      const url = new URL(input);
      calls.push(url.pathname);
      assert.equal(headers['User-Agent'], 'agy-skillsearch/0.1.0');
      assert.equal(headers['X-GitHub-Api-Version'], '2022-11-28');
      assert.equal(headers.Authorization, 'Bearer secret-token');
      assert.ok(signal instanceof AbortSignal);
      if (url.pathname === '/search/code') {
        assert.equal(headers.Accept, 'application/vnd.github.text-match+json');
        assert.match(url.searchParams.get('q'), /filename:SKILL\.md/);
        return apiResponse({ total_count: 3, items: [
          { path: 'SKILL.md', repository: repo('SAMPLE/Web'), text_matches: [{ fragment: 'Web skill' }] },
          { path: 'SKILL.md', repository: repo('sample/web'), text_matches: [{ fragment: 'Web skill' }] },
          { path: 'skills/web/SKILL.md', repository: repo('Other/Kit') },
        ] });
      }
      if (url.pathname === '/search/repositories') {
        return apiResponse({ total_count: 2, items: [repo('sample/web', 30), repo('demo/popular', 100)] });
      }
      assert.equal(url.pathname, '/repos/Other/Kit');
      return apiResponse(repo('Other/Kit', 12));
    },
  });
  const result = await client.searchSkills({ query: 'web' });
  assert.equal(result.searchMode, 'hybrid');
  assert.deepEqual(result.items.map(item => item.fullName), ['sample/web', 'Other/Kit', 'demo/popular']);
  assert.deepEqual(result.items[0].matchedSkillPaths, ['SKILL.md']);
  assert.deepEqual(result.items[0].matchSnippets, ['Web skill']);
  assert.equal(result.items[1].stars, 12);
  assert.deepEqual(await client.searchSkills({ query: 'web' }), result);
  assert.equal(calls.length, 3);
  assert.deepEqual((await client.getStatus()).rateLimit, { limit: 60, remaining: 59, resetAt: 1234000 });
});

test('uses repo-only search anonymously and falls back when authenticated code search fails', async () => {
  const seen = [];
  const fetchImpl = async (input, { headers }) => {
    const url = new URL(input);
    seen.push(url.pathname);
    if (url.pathname === '/search/code') return apiResponse({}, 403);
    const query = url.searchParams.get('q');
    assert.match(query, /topic:agent-skills/);
    if (seen.length === 1) assert.equal(headers.Authorization, undefined);
    return apiResponse({ items: [repo('example/skills')] });
  };
  const anonymous = createGitHubClient({ env: {}, execGhImpl: noGh, fetchImpl });
  const result = await anonymous.searchSkills();
  assert.deepEqual(seen, ['/search/repositories']);
  assert.equal(result.searchMode, 'repo-only');
  assert.ok(result.authHint);
  assert.equal((await anonymous.getStatus()).auth.source, 'anonymous');

  const authenticated = createGitHubClient({ env: { GITHUB_TOKEN: 'token' }, fetchImpl });
  const fallback = await authenticated.searchSkills();
  assert.equal(fallback.searchMode, 'repo-only');
  assert.equal(fallback.items[0].fullName, 'example/skills');
  assert.ok(fallback.notice);
});

test('inspects all skill directories, reads metadata at the selected ref and handles an empty repo', async () => {
  const client = createGitHubClient({
    env: {}, execGhImpl: noGh,
    fetchImpl: async input => {
      const url = new URL(input);
      if (url.pathname === '/repos/example/empty') return apiResponse(repo('example/empty'));
      if (url.pathname.startsWith('/repos/example/empty/git/trees/')) return apiResponse({}, 409);
      if (url.pathname === '/repos/example/skills') return apiResponse(repo('example/skills'));
      if (url.pathname === '/repos/example/skills/git/trees/topic%2Ftest') {
        assert.equal(url.searchParams.get('recursive'), '1');
        return apiResponse({ tree: entries, truncated: true });
      }
      assert.equal(url.searchParams.get('ref'), 'topic/test');
      const path = url.pathname.split('/contents/')[1];
      return apiResponse(gitFile(`---\nname: ${path}\n---\n# Skill`));
    },
  });
  const result = await client.inspectRepo('example', 'skills', { ref: 'topic/test' });
  assert.equal(result.ref, 'topic/test');
  assert.equal(result.treeTruncated, true);
  assert.deepEqual(result.skills.map(skill => skill.frontmatter.name), ['SKILL.md', 'extras/skill.md', 'kits/web/SKILL.md']);
  assert.ok(result.skills[2].tree.every(node => node.path.startsWith('kits/web/')));
  assert.deepEqual((await client.inspectRepo('example', 'empty')).skills, []);
});

test('rejects traversal before fetching and handles encoded paths, directories, large files and binaries', async () => {
  let calls = 0;
  const client = createGitHubClient({
    env: {}, execGhImpl: noGh,
    fetchImpl: async input => {
      calls++;
      const { pathname } = new URL(input);
      if (pathname.endsWith('/dir')) return apiResponse([]);
      if (pathname.endsWith('/big')) return apiResponse({ size: 512 * 1024 + 1 });
      if (pathname.endsWith('/binary')) return apiResponse(gitFile('data\0bytes'));
      assert.ok(pathname.endsWith('/sub/a%20b%25.mdx'));
      return apiResponse(gitFile('---\nname: example\n---\n# Text'));
    },
  });
  const invalid = { status: 400 };
  for (const path of ['', '/', '/safe/../secret', 'data\\file', 'line\nend', 'x'.repeat(501)]) {
    assert.throws(() => validateRepoPath(path), invalid);
    await assert.rejects(client.readRepoFile('example', 'skills', path), invalid);
  }
  assert.throws(() => validateOwnerRepo('..', 'skills'), invalid);
  await assert.rejects(client.inspectRepo('example', 'with/slash'), invalid);
  assert.equal(calls, 0);
  await assert.rejects(client.readRepoFile('example', 'skills', 'dir'), invalid);
  assert.equal((await client.readRepoFile('example', 'skills', 'big')).tooLarge, true);
  assert.equal((await client.readRepoFile('example', 'skills', 'binary')).isBinary, true);
  assert.equal((await client.readRepoFile('example', 'skills', '/sub/a b%.mdx')).frontmatter.name, 'example');
});

test('stores and clears masked tokens with private permissions and tolerates corrupted settings', t => {
  const dir = mkdtempSync(join(tmpdir(), 'skillsearch-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const dataDir = join(dir, 'data');
  assert.equal(resolveDataDir({ ANTIGRAVITY_EXECUTABLE_DATA_DIR: dataDir }), dataDir);
  const store = createTokenStore({ dataDir });
  const settings = join(dataDir, 'settings.json');
  assert.equal(store.getToken(), '');
  assert.equal(maskToken('12345678'), '••••');
  store.setToken('  abcdef012345  ');
  assert.equal(store.getToken(), 'abcdef012345');
  assert.deepEqual(store.getSummary(), { hasToken: true, masked: 'abcd••••2345' });
  if (process.platform !== 'win32') {
    assert.equal(statSync(dataDir).mode & 0o777, 0o700);
    assert.equal(statSync(settings).mode & 0o777, 0o600);
  }
  writeFileSync(settings, '{');
  assert.equal(store.getToken(), '');
  store.setToken('');
  assert.deepEqual(store.getSummary(), { hasToken: false, masked: '' });
});

test('serves standalone HTTP routes and verifies settings before persisting them', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'skillsearch-http-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const tokenStore = createTokenStore({ dataDir });
  const githubClient = createGitHubClient({
    tokenStore, env: {}, execGhImpl: noGh,
    fetchImpl: async (input, { headers }) => {
      const { pathname } = new URL(input);
      if (pathname === '/user') {
        return headers.Authorization === 'Bearer accepted-token'
          ? apiResponse({ login: 'example', avatar_url: 'https://avatars.githubusercontent.com/u/1' })
          : apiResponse({}, 403);
      }
      if (pathname === '/search/repositories') return apiResponse({ items: [repo('example/skills')] });
      if (pathname === '/repos/example/skills') return apiResponse(repo('example/skills'));
      if (pathname.endsWith('/git/trees/main')) return apiResponse({ tree: [] });
      if (pathname.endsWith('/contents/SKILL.md')) return apiResponse(gitFile('# Example'));
      assert.fail(pathname);
    },
  });
  const server = await startStandaloneServer({ githubClient, port: 0 });
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  assert.equal(server.address().address, '127.0.0.1');
  const request = (path, options) => fetch(`http://127.0.0.1:${server.address().port}${path}`, options);
  const save = token => request('/api/settings', { method: 'POST', body: JSON.stringify({ token }) });

  const index = await request('/');
  assert.ok(index.status === 200 || index.status === 404);
  assert.match(index.headers.get('content-security-policy'), /script-src 'self'/);
  await index.text();
  const preload = await request('/preload.js');
  assert.match(await preload.text(), /standalone: true/);
  const logo = await request('/logo.svg');
  assert.equal(logo.headers.get('content-type'), 'image/svg+xml');
  await logo.text();
  assert.equal((await (await request('/api/status')).json()).auth.source, 'anonymous');
  assert.equal((await (await request('/api/search?q=skills')).json()).items[0].fullName, 'example/skills');
  assert.deepEqual((await (await request('/api/repo?owner=example&repo=skills')).json()).skills, []);
  assert.equal((await (await request('/api/file?owner=example&repo=skills&path=SKILL.md')).json()).content, '# Example');

  const invalidPath = await request('/api/file?owner=example&repo=skills&path=..%2Fsecret');
  assert.equal(invalidPath.status, 400);
  assert.equal((await invalidPath.json()).code, 'INVALID_PATH');
  const invalidToken = await save('bad-token');
  assert.equal(invalidToken.status, 401);
  assert.equal((await invalidToken.json()).code, 'INVALID_TOKEN');
  assert.equal(tokenStore.getToken(), '');
  const accepted = await save('accepted-token');
  assert.equal(accepted.status, 200);
  const { auth } = await accepted.json();
  assert.equal(auth.login, 'example');
  assert.equal(auth.source, 'token');
  assert.equal(auth.masked, 'acce••••oken');
  assert.equal((await (await save('')).json()).auth.hasToken, false);
  const wrongMethod = await request('/api/settings');
  assert.equal(wrongMethod.status, 405);
  await wrongMethod.text();
});
