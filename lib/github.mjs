import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { buildFileTree, extractSkillDirs, parseSkillFrontmatter } from './frontmatter.mjs';
import { maskToken } from './token-store.mjs';

const execGh = promisify(execFile);
const fileSizeLimit = 512 * 1024;
const ghAuthTtl = 5 * 60_000;
const apiBase = 'https://api.github.com';
const skillTopics = new Set([
  'agent-skills', 'agent-skill', 'claude-skills', 'claude-code-skills',
  'antigravity-skills', 'antigravity-skill', 'codex-skills', 'skills',
]);

export const CATEGORIES = [
  { id: 'all', label: '全部', queryFragment: '' },
  { id: 'frontend', label: '前端 / UI', queryFragment: 'frontend' },
  { id: 'backend', label: '后端 / API', queryFragment: 'backend' },
  { id: 'testing', label: '测试 / QA', queryFragment: 'testing' },
  { id: 'devops', label: 'DevOps', queryFragment: 'devops' },
  { id: 'ai', label: 'AI / Agent', queryFragment: 'agent' },
  { id: 'collections', label: '精选合集', queryFragment: 'awesome' },
];

function requestError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

export function validateOwnerRepo(owner, repo) {
  for (const value of [owner, repo]) {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_.-]{1,100}$/.test(value) ||
        value === '.' || value === '..') {
      throw requestError(400, 'INVALID_REPOSITORY', 'Invalid repository owner or name.');
    }
  }
}

export function validateRepoPath(filePath) {
  const path = typeof filePath === 'string' ? filePath.replace(/^\/+/, '') : '';
  if (!path || path.length > 500 || /[\\\u0000-\u001f\u007f-\u009f]/.test(path) ||
      path.split('/').includes('..')) {
    throw requestError(400, 'INVALID_PATH', 'Invalid repository file path.');
  }
  return path;
}

function normalizeRepo(data) {
  const [owner, repo] = data.full_name.split('/');
  return {
    fullName: data.full_name,
    owner,
    repo,
    description: data.description ?? '',
    url: data.html_url ?? `https://github.com/${owner}/${repo}`,
    stars: data.stargazers_count ?? 0,
    forks: data.forks_count ?? 0,
    language: data.language ?? '',
    license: data.license?.spdx_id && data.license.spdx_id !== 'NOASSERTION' ? data.license.spdx_id : '',
    topics: data.topics ?? [],
    updatedAt: data.updated_at ?? null,
    defaultBranch: data.default_branch ?? null,
    avatarUrl: data.owner?.avatar_url ?? null,
  };
}

async function mapConcurrent(items, limit, callback) {
  const results = [];
  let nextIndex = 0;
  await Promise.all(Array.from({ length: Math.min(items.length, limit) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      results[index] = await callback(items[index]);
    }
  }));
  return results;
}

function buildCappedRepoTree(entries) {
  const limit = 600;
  const tree = buildFileTree(entries.slice(0, limit));
  let remaining = limit;
  let truncated = entries.length > limit;

  function cap(nodes) {
    for (let index = 0; index < nodes.length; index++) {
      if (!remaining) {
        nodes.length = index;
        truncated = true;
        break;
      }
      remaining--;
      if (nodes[index].children) cap(nodes[index].children);
    }
  }

  cap(tree);
  return { tree, truncated };
}

const githubErrors = {
  401: ['UNAUTHORIZED', 'GitHub rejected the credentials.'],
  403: ['FORBIDDEN', 'GitHub denied access.'],
  404: ['NOT_FOUND', 'GitHub resource was not found.'],
  422: ['VALIDATION_FAILED', 'GitHub could not process the request.'],
  429: ['RATE_LIMITED', 'GitHub rate limit exceeded.'],
};

export function createGitHubClient({
  tokenStore,
  fetchImpl = globalThis.fetch,
  execGhImpl = execGh,
  env = process.env,
  cacheTtlMs = 60_000,
  repoCacheTtlMs = 5 * 60_000,
} = {}) {
  const cache = new Map();
  let rateLimit = { limit: null, remaining: null, resetAt: null };
  let ghAuth;
  let userVerification;

  function cached(key, ttl, load) {
    const previous = cache.get(key);
    if (previous?.expires > Date.now()) return previous.value;
    cache.delete(key);
    const entry = { expires: Infinity, value: Promise.resolve().then(load) };
    cache.set(key, entry);
    if (cache.size > 100) cache.delete(cache.keys().next().value);
    entry.value.then(
      () => { entry.expires = Date.now() + ttl; },
      () => { if (cache.get(key) === entry) cache.delete(key); },
    );
    return entry.value;
  }

  async function probeGh() {
    const executables = ['gh', join(homedir(), '.local', 'bin', 'gh'), '/opt/homebrew/bin/gh', '/usr/local/bin/gh'];
    if (process.platform === 'win32') executables.push('gh.exe');
    for (const executable of executables) {
      try {
        const { stdout } = await execGhImpl(executable, ['auth', 'token'], {
          shell: false, timeout: 2500, env,
        });
        const token = stdout.trim();
        if (token) return token;
      } catch {
        // Try the next installation location.
      }
    }
    return '';
  }

  async function getAuth() {
    const stored = await tokenStore?.getToken();
    if (stored) return { source: 'token', token: stored };
    const fromEnv = env.GITHUB_TOKEN || env.GH_TOKEN;
    if (fromEnv) return { source: 'env', token: fromEnv };
    if (!ghAuth || ghAuth.expires <= Date.now()) {
      const record = { value: probeGh(), expires: Infinity };
      ghAuth = record;
      record.value.then(() => { record.expires = Date.now() + ghAuthTtl; });
    }
    const token = await ghAuth.value;
    return { source: token ? 'gh-cli' : 'anonymous', token };
  }

  async function githubGet(path, token, accept = 'application/vnd.github+json') {
    const headers = {
      Accept: accept,
      'User-Agent': 'agy-skillsearch/0.1.0',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    let response;
    try {
      response = await fetchImpl(apiBase + path, { headers, signal: AbortSignal.timeout(15_000) });
    } catch (error) {
      if (error.name === 'TimeoutError' || error.name === 'AbortError') {
        throw requestError(504, 'GITHUB_TIMEOUT', 'GitHub did not respond in time.');
      }
      throw requestError(502, 'GITHUB_UNAVAILABLE', 'Unable to reach GitHub.');
    }

    function numberHeader(name) {
      const value = response.headers.get(name);
      return value !== null && /^\d+$/.test(value) ? Number(value) : null;
    }

    const limit = numberHeader('x-ratelimit-limit');
    const remaining = numberHeader('x-ratelimit-remaining');
    const reset = numberHeader('x-ratelimit-reset');
    if (limit !== null || remaining !== null || reset !== null) {
      rateLimit = { limit, remaining, resetAt: reset === null ? null : reset * 1000 };
    }
    if (!response.ok) {
      const rateLimited = response.status === 403 &&
        (remaining === 0 || response.headers.has('retry-after'));
      const [code, message] = rateLimited ? githubErrors[429] :
        (githubErrors[response.status] ?? ['GITHUB_ERROR', `GitHub returned HTTP ${response.status}.`]);
      throw requestError(response.status, code, message);
    }
    return response.json();
  }

  async function getStatus({ verifyUser = false } = {}) {
    const { source, token } = await getAuth();
    if (verifyUser && token) {
      try {
        const user = await githubGet('/user', token);
        userVerification = { token, user, tokenInvalid: false };
      } catch (error) {
        if (error.status !== 401 && error.status !== 403) throw error;
        userVerification = { token, user: null, tokenInvalid: true };
      }
    }
    const verified = userVerification?.token === token ? userVerification : null;
    return {
      auth: {
        source,
        hasToken: Boolean(token),
        masked: maskToken(token),
        login: verified?.user?.login ?? null,
        avatarUrl: verified?.user?.avatar_url ?? null,
        tokenInvalid: verified?.tokenInvalid ?? false,
      },
      rateLimit,
      categories: CATEGORIES,
    };
  }

  async function verifyAndSaveToken(rawToken) {
    if (typeof rawToken !== 'string') {
      throw requestError(400, 'INVALID_TOKEN', 'Token must be a string.');
    }
    const token = rawToken.trim();
    let user = null;
    if (token) {
      try {
        user = await githubGet('/user', token);
      } catch (error) {
        if (error.status !== 401 && error.status !== 403) throw error;
        throw requestError(401, 'INVALID_TOKEN', 'GitHub rejected the token.');
      }
    }
    await tokenStore.setToken(token);
    userVerification = token ? { token, user, tokenInvalid: false } : undefined;
    cache.clear();
    return getStatus();
  }

  function repoPath(owner, repo) {
    return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  }

  function getRepo(owner, repo, token) {
    const path = repoPath(owner, repo);
    return cached(JSON.stringify([token, path]), repoCacheTtlMs, () => githubGet(path, token));
  }

  async function searchSkills({ query = '', category = 'all', sort = 'relevance', page = 1, perPage = 15 } = {}) {
    query = String(query).trim();
    page = Math.max(1, Math.min(1000, Math.trunc(Number(page)) || 1));
    perPage = Math.max(1, Math.min(100, Math.trunc(Number(perPage)) || 15));
    const categoryFragment = CATEGORIES.find(item => item.id === category)?.queryFragment ?? '';
    const { source, token } = await getAuth();
    const key = JSON.stringify([token, 'search', query, categoryFragment, sort, page, perPage]);
    const payload = await cached(key, cacheTtlMs, async () => {
      const terms = [query, categoryFragment].filter(Boolean).join(' ');
      const codeQuery = ['filename:SKILL.md', terms].filter(Boolean).join(' ');
      const repoQuery = terms
        ? (/\bskills?\b/i.test(terms) ? terms : `${terms} skill`)
        : 'topic:agent-skills stars:>=10';
      const searchParams = new URLSearchParams({ q: repoQuery, page, per_page: perPage });
      const sortByUpdated = sort === 'updated' || sort === 'recent';
      const defaultStars = !query && sort === 'relevance';
      if (sort === 'stars' || defaultStars || sortByUpdated) {
        searchParams.set('sort', sortByUpdated ? 'updated' : 'stars');
        searchParams.set('order', 'desc');
      }
      const repoRequest = githubGet('/search/repositories?' + searchParams, token);
      let codeResult;
      let repoResult;
      if (token) {
        const codeParams = new URLSearchParams({ q: codeQuery, page, per_page: perPage });
        [codeResult, repoResult] = await Promise.allSettled([
          githubGet('/search/code?' + codeParams, token, 'application/vnd.github.text-match+json'),
          repoRequest,
        ]);
      } else {
        repoResult = { status: 'fulfilled', value: await repoRequest };
      }
      const codeData = codeResult?.value;
      const repoData = repoResult.value;
      if (!codeData && !repoData) throw repoResult.reason;

      const repos = new Map();
      function addRepo(data) {
        const id = data.full_name.toLowerCase();
        if (!repos.has(id)) {
          repos.set(id, { ...normalizeRepo(data), matchedSkillPaths: [], matchSnippets: [] });
        }
        return repos.get(id);
      }

      for (const repo of repoData?.items ?? []) addRepo(repo);
      const codeOnly = new Set();
      for (const match of codeData?.items ?? []) {
        if (!match.repository?.full_name) continue;
        const id = match.repository.full_name.toLowerCase();
        if (!repos.has(id)) codeOnly.add(id);
        const repo = addRepo(match.repository);
        if (match.path && !repo.matchedSkillPaths.includes(match.path)) repo.matchedSkillPaths.push(match.path);
        for (const { fragment } of match.text_matches ?? []) {
          if (fragment && !repo.matchSnippets.includes(fragment)) repo.matchSnippets.push(fragment);
        }
      }

      await mapConcurrent([...codeOnly].slice(0, Math.min(perPage, 8)), 4, async id => {
        const result = repos.get(id);
        try {
          Object.assign(result, normalizeRepo(await getRepo(result.owner, result.repo, token)));
        } catch {
          // Search metadata still provides a result when enrichment fails.
        }
      });

      const keywords = [query, categoryFragment]
        .join(' ')
        .toLowerCase()
        .split(/\s+/)
        .filter(w => w && w !== 'skill' && w !== 'skills');
      const items = [...repos.values()];
      for (const repo of items) {
        const repoName = repo.repo.toLowerCase();
        const skillPathsText = repo.matchedSkillPaths.join(' ').toLowerCase();
        const metaText = [repo.owner, repo.description, ...repo.topics].join(' ').toLowerCase();
        const hasSkillTopic = repo.topics.some(t => skillTopics.has(String(t).toLowerCase()));
        repo.score =
          (repo.matchedSkillPaths.length ? 8 + Math.min(4, repo.matchedSkillPaths.length - 1) * 2 : 0) +
          (hasSkillTopic ? 6 : 0) +
          Math.log2(1 + repo.stars) * 0.9;
        for (const word of keywords) {
          if (repoName.includes(word) || skillPathsText.includes(word)) repo.score += 18;
          else if (metaText.includes(word)) repo.score += 5;
        }
      }
      items.sort((a, b) =>
        (sort === 'stars' ? b.stars - a.stars : 0) ||
        (sortByUpdated ? (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') : 0) ||
        b.score - a.score || a.fullName.localeCompare(b.fullName));

      const totalCount = Math.max(items.length, codeData?.total_count ?? 0, repoData?.total_count ?? 0);
      return {
        items: items.slice(0, perPage),
        page,
        perPage,
        totalCount,
        hasMore: page * perPage < Math.min(totalCount, 1000),
        searchMode: codeData ? 'hybrid' : 'repo-only',
        ...(token ? {} : { authHint: '配置 GitHub Token 或登录 gh CLI 后可启用代码级 SKILL.md 精准检索。' }),
        ...(codeResult?.status === 'rejected' ? { notice: 'GitHub 代码搜索暂不可用，当前仅展示仓库级匹配结果。' } : {}),
        ...(repoResult.status === 'rejected' ? { notice: 'GitHub 仓库搜索暂不可用，当前仅展示 SKILL.md 代码匹配结果。' } : {}),
      };
    });
    return {
      ...payload,
      auth: { source, hasToken: Boolean(token), masked: maskToken(token) },
      rateLimit,
    };
  }

  function readFile(owner, repo, path, ref, token) {
    const encodedPath = path.split('/').map(encodeURIComponent).join('/');
    const endpoint = repoPath(owner, repo) + '/contents/' + encodedPath +
      (ref ? '?' + new URLSearchParams({ ref }) : '');
    return cached(JSON.stringify([token, endpoint]), repoCacheTtlMs, async () => {
      const file = await githubGet(endpoint, token);
      if (Array.isArray(file) || file.type === 'dir') {
        throw requestError(400, 'IS_DIRECTORY', 'The requested path is a directory.');
      }
      const result = {
        path,
        ref: ref ?? null,
        size: file.size ?? 0,
        content: null,
        tooLarge: false,
        isBinary: false,
        htmlUrl: file.html_url ?? null,
        rawUrl: file.download_url ?? null,
      };
      if (result.size > fileSizeLimit) return { ...result, tooLarge: true };
      if (file.encoding !== 'base64' || typeof file.content !== 'string') {
        throw requestError(422, 'UNSUPPORTED_FILE', 'GitHub did not return base64 file contents.');
      }
      const buffer = Buffer.from(file.content, 'base64');
      result.size = file.size ?? buffer.length;
      if (buffer.length > fileSizeLimit) return { ...result, tooLarge: true };
      if (buffer.subarray(0, 8192).includes(0)) return { ...result, isBinary: true };
      result.content = buffer.toString('utf8');
      if (/\.mdx?$/i.test(path)) Object.assign(result, parseSkillFrontmatter(result.content));
      return result;
    });
  }

  async function readRepoFile(owner, repo, filePath, { ref } = {}) {
    validateOwnerRepo(owner, repo);
    const path = validateRepoPath(filePath);
    const { token } = await getAuth();
    const file = await readFile(owner, repo, path, ref, token);
    return { ...file, rateLimit };
  }

  async function inspectRepo(owner, repo, { ref } = {}) {
    validateOwnerRepo(owner, repo);
    const { token } = await getAuth();
    const result = await cached(JSON.stringify([token, 'inspection', owner, repo, ref]), repoCacheTtlMs, async () => {
      const repository = normalizeRepo(await getRepo(owner, repo, token));
      const treeRef = ref || repository.defaultBranch || 'HEAD';
      let tree;
      try {
        tree = await githubGet(repoPath(owner, repo) + '/git/trees/' + encodeURIComponent(treeRef) + '?recursive=1', token);
      } catch (error) {
        if (error.status !== 409) throw error;
        tree = { tree: [] };
      }
      const entries = tree.tree ?? [];
      const skills = extractSkillDirs(entries).map(skill => ({
        ...skill,
        frontmatter: {},
        hasFrontmatter: false,
        tree: buildFileTree(entries, { basePath: skill.skillDir }),
      }));
      await mapConcurrent(skills.slice(0, 8), 4, async skill => {
        try {
          const file = await readFile(owner, repo, skill.skillFilePath, treeRef, token);
          skill.frontmatter = file.frontmatter ?? {};
          skill.hasFrontmatter = file.hasFrontmatter ?? false;
        } catch (error) {
          skill.frontmatterError = error.message;
        }
      });
      const repoTree = buildCappedRepoTree(entries);
      return {
        ...repository,
        ref: treeRef,
        skills,
        tree: repoTree.tree,
        treeTruncated: Boolean(tree.truncated || repoTree.truncated),
      };
    });
    return { ...result, rateLimit };
  }

  return { getStatus, verifyAndSaveToken, searchSkills, inspectRepo, readRepoFile };
}
