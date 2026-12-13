import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { analyzeScriptSignals, analyzeSkillStructure, buildFileTree, extractSkillDirs, parseSkillFrontmatter } from './frontmatter.mjs';
import { containsCjk, translateQueryHeuristic } from './query-translator.mjs';
import { maskToken } from './token-store.mjs';

const execGh = promisify(execFile);
const fileSizeLimit = 512 * 1024;
const ghAuthTtl = 5 * 60_000;
const apiBase = 'https://api.github.com';
const skillTopics = new Set([
  'agent-skills', 'agent-skill', 'claude-skills', 'claude-code-skills',
  'antigravity-skills', 'antigravity-skill', 'codex-skills', 'skills',
]);

const TRENDING_DAYS = {
  'trending-day': 1,
  'trending-week': 7,
  'trending-month': 30,
};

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
  version,
  tokenStore,
  fetchImpl = globalThis.fetch,
  execGhImpl = execGh,
  env = process.env,
  cacheTtlMs = 60_000,
  repoCacheTtlMs = 5 * 60_000,
  translateQuery,
} = {}) {
  const cache = new Map();
  const searchSessions = new Map();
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

  async function githubGet(path, token, accept = 'application/vnd.github+json', timeoutMs = 15_000) {
    const headers = {
      Accept: accept,
      'User-Agent': 'agy-skillsearch/' + (version || '0.1.0'),
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    let response;
    try {
      response = await fetchImpl(apiBase + path, { headers, signal: AbortSignal.timeout(timeoutMs) });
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
    searchSessions.clear();
    return getStatus();
  }

  function repoPath(owner, repo) {
    return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  }

  function getRepo(owner, repo, token, timeoutMs) {
    const path = repoPath(owner, repo);
    return cached(JSON.stringify([token, path]), repoCacheTtlMs, () => githubGet(path, token, undefined, timeoutMs));
  }

  async function runSearchSession({ query, categoryFragment, sort, page, perPage, source, token, refresh = false }) {
    const trendingDays = TRENDING_DAYS[sort] || 0;
    const sinceDate = trendingDays ? new Date(Date.now() - trendingDays * 86_400_000).toISOString().slice(0, 10) : '';
    const key = JSON.stringify([token, 'session', query, categoryFragment, sort, sinceDate, perPage]);
    let session = refresh ? null : searchSessions.get(key);
    searchSessions.delete(key);
    if (!session || session.expires <= Date.now()) {
      session = {
        pages: [], buffer: [], seenIds: new Set(), nextPage: 1, shownCount: 0,
        repoMore: true, codeMore: Boolean(token) && !trendingDays, repoTotalCount: null, codeTotalCount: null,
        codeAvailable: false, notice: '', pending: Promise.resolve(),
      };
    }
    session.expires = Date.now() + cacheTtlMs;
    searchSessions.set(key, session);
    if (searchSessions.size > 30) searchSessions.delete(searchSessions.keys().next().value);

    async function fetchRound(budget) {
      const currentPage = session.nextPage;
      const terms = [query, categoryFragment].filter(Boolean).join(' ');
      const codeQuery = ['filename:SKILL.md', terms].filter(Boolean).join(' ');
      const baseRepoQuery = terms
        ? (/\bskills?\b/i.test(terms) ? terms : `${terms} skill`)
        : (trendingDays ? 'topic:agent-skills' : 'topic:agent-skills stars:>=10');
      const repoQuery = sinceDate ? `${baseRepoQuery} created:>=${sinceDate}` : baseRepoQuery;
      const searchParams = new URLSearchParams({ q: repoQuery, page: currentPage, per_page: perPage });
      const sortByUpdated = sort === 'updated' || sort === 'recent';
      const sortByStars = sort === 'stars' || Boolean(trendingDays) || (!query && sort === 'relevance');
      if (sortByStars || sortByUpdated) {
        searchParams.set('sort', sortByUpdated ? 'updated' : 'stars');
        searchParams.set('order', 'desc');
      }
      const codeParams = new URLSearchParams({ q: codeQuery, page: currentPage, per_page: perPage });
      const [repoResult, codeResult] = await Promise.allSettled([
        session.repoMore ? githubGet('/search/repositories?' + searchParams, token) : null,
        session.codeMore ? githubGet('/search/code?' + codeParams, token, 'application/vnd.github.text-match+json') : null,
      ]);
      const codeData = codeResult.value;
      const repoData = repoResult.value;
      if (!codeData && !repoData) throw repoResult.reason ?? codeResult.reason;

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

      const limit = Math.min(budget.items, !query && !categoryFragment ? 4 : 6);
      const candidates = [...codeOnly].filter(id => !session.seenIds.has(id)).slice(0, limit);
      if (candidates.length && budget.ms > 0) {
        budget.items -= candidates.length;
        const started = Date.now();
        let timer;
        const metadata = new Map();
        await Promise.race([
          mapConcurrent(candidates, 6, async id => {
            const result = repos.get(id);
            try {
              metadata.set(id, normalizeRepo(await getRepo(result.owner, result.repo, token, 1800)));
            } catch {
              // Keep the original search metadata.
            }
          }),
          new Promise(resolve => { timer = setTimeout(resolve, budget.ms); }),
        ]);
        clearTimeout(timer);
        budget.ms -= Date.now() - started;
        for (const [id, data] of metadata) Object.assign(repos.get(id), data);
      }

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
        (sort === 'stars' || trendingDays ? b.stars - a.stars : 0) ||
        (sortByUpdated ? (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') : 0) ||
        b.score - a.score || a.fullName.localeCompare(b.fullName));

      for (const item of items) {
        const id = item.fullName.toLowerCase();
        if (session.seenIds.has(id)) continue;
        session.seenIds.add(id);
        session.buffer.push(item);
      }
      const hasNext = data => data?.items?.length >= perPage &&
        currentPage * perPage < Math.min(data.total_count ?? 1000, 1000);
      session.repoMore = hasNext(repoData);
      session.codeMore = hasNext(codeData);
      session.repoTotalCount = repoData?.total_count ?? session.repoTotalCount;
      session.codeTotalCount = codeData?.total_count ?? session.codeTotalCount;
      if (codeData) session.codeAvailable = true;
      if (codeResult.status === 'rejected') {
        session.notice = 'GitHub 代码搜索暂不可用，当前仅展示仓库级匹配结果。';
      }
      if (repoResult.status === 'rejected') {
        session.notice = 'GitHub 仓库搜索暂不可用，当前仅展示 SKILL.md 代码匹配结果。';
      }
      session.nextPage++;
    }

    function snapshot(items, pageNumber) {
      return {
        items, page: pageNumber, perPage, shownCount: session.shownCount,
        repoTotalCount: session.repoTotalCount, codeTotalCount: session.codeTotalCount,
        totalCount: Math.max(session.seenIds.size, session.repoTotalCount ?? 0, session.codeTotalCount ?? 0),
        hasMore: Boolean(session.buffer.length || session.repoMore || session.codeMore),
        searchMode: session.codeAvailable ? 'hybrid' : 'repo-only',
        ...(token ? {} : { authHint: '配置 GitHub Token 或登录 gh CLI 后可启用代码级 SKILL.md 精准检索。' }),
        ...(session.notice ? { notice: session.notice } : {}),
      };
    }

    const request = session.pending.then(async () => {
      if (page - session.pages.length > 5) throw requestError(400, 'PAGE_JUMP_TOO_LARGE', '请逐页浏览，单次最多向后跳转 5 页。');
      while (session.pages.length < page) {
        if (session.pages.at(-1)?.hasMore === false) return snapshot([], page);
        const budget = { ms: 1800, items: Math.min(perPage, !query && !categoryFragment ? 4 : 6) };
        for (let round = 0; round < 2 && session.buffer.length < perPage &&
            (session.repoMore || session.codeMore); round++) {
          await fetchRound(budget);
        }
        const items = session.buffer.splice(0, perPage);
        session.shownCount += items.length;
        session.pages.push(snapshot(items, session.pages.length + 1));
      }
      return session.pages[page - 1];
    });
    session.pending = request.catch(() => {});
    const payload = await request;
    return {
      ...payload,
      auth: { source, hasToken: Boolean(token), masked: maskToken(token) },
      rateLimit,
    };
  }

  async function searchSkills({ query = '', category = 'all', sort = 'relevance', page = 1, perPage = 15, noTranslate = false, refresh = false } = {}) {
    const rawQuery = String(query).trim();
    perPage = Math.max(1, Math.min(100, Math.trunc(Number(perPage)) || 15));
    page = Math.max(1, Math.min(Math.ceil(1000 / perPage), Math.trunc(Number(page)) || 1));
    const categoryFragment = CATEGORIES.find(item => item.id === category)?.queryFragment ?? '';
    const { source, token } = await getAuth();

    let effectiveQuery = rawQuery;
    let translation = null;
    if (rawQuery && !noTranslate && containsCjk(rawQuery)) {
      const tr = translateQuery ? await translateQuery(rawQuery) : translateQueryHeuristic(rawQuery);
      if (tr?.changed && tr.translated) {
        effectiveQuery = tr.translated;
        translation = tr;
      }
    }

    const run = q => runSearchSession({ query: q, categoryFragment, sort, page, perPage, source, token, refresh });
    let result = await run(effectiveQuery);

    if (translation && page === 1 && result.items.length === 0 && translation.fallbackQuery && translation.fallbackQuery !== effectiveQuery) {
      effectiveQuery = translation.fallbackQuery;
      result = await run(effectiveQuery);
    }

    if (translation) {
      return {
        ...result,
        queryTranslation: {
          original: rawQuery,
          effective: effectiveQuery,
          method: translation.method || 'dictionary',
          reason: translation.reason || '',
          suggestedCategory: translation.suggestedCategory || null,
        },
      };
    }
    return result;
  }

  function readFile(owner, repo, path, ref, token, timeoutMs) {
    const encodedPath = path.split('/').map(encodeURIComponent).join('/');
    const endpoint = repoPath(owner, repo) + '/contents/' + encodedPath +
      (ref ? '?' + new URLSearchParams({ ref }) : '');
    return cached(JSON.stringify([token, endpoint]), repoCacheTtlMs, async () => {
      const file = await githubGet(endpoint, token, undefined, timeoutMs);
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
      result.signals = analyzeScriptSignals(result.content, path).signals;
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

  async function readSkillMetaBatch(owner, repo, paths, { ref } = {}) {
    validateOwnerRepo(owner, repo);
    if (!Array.isArray(paths)) throw requestError(400, 'INVALID_PATH', 'Expected an array of paths.');
    const clean = paths.slice(0, 10).map(validateRepoPath);
    const { token } = await getAuth();
    const items = await mapConcurrent(clean, 4, async path => {
      try {
        const file = await readFile(owner, repo, path, ref, token);
        if (file.content === null) throw new Error('File is binary or too large.');
        return { path, frontmatter: file.frontmatter ?? {}, hasFrontmatter: file.hasFrontmatter ?? false };
      } catch (error) {
        return { path, frontmatter: {}, hasFrontmatter: false, error: error.message };
      }
    });
    return { items, rateLimit };
  }

  async function inspectRepo(owner, repo, { ref, preferredPath, pinCommit = false } = {}) {
    validateOwnerRepo(owner, repo);
    const { token } = await getAuth();
    const target = preferredPath ? validateRepoPath(preferredPath) : '';
    const result = await cached(JSON.stringify([token, 'inspection', owner, repo, ref, target, pinCommit]), repoCacheTtlMs, async () => {
      const repository = normalizeRepo(await getRepo(owner, repo, token));
      const treeRef = ref || repository.defaultBranch || 'HEAD';
      const validSha = value => typeof value === 'string' && /^[0-9a-f]{40}$/i.test(value);
      let commitSha = validSha(ref) ? ref.toLowerCase() : '';
      if (!commitSha && pinCommit) {
        const endpoint = repoPath(owner, repo) + '/commits/' + encodeURIComponent(treeRef);
        try {
          const data = await cached(JSON.stringify([token, endpoint]), repoCacheTtlMs,
            () => githubGet(endpoint, token, undefined, 2500));
          if (validSha(data.sha)) commitSha = data.sha;
        } catch {
          // A branch inspection can still succeed without commit metadata.
        }
      }
      const fileRef = commitSha || treeRef;
      let tree;
      try {
        tree = await githubGet(repoPath(owner, repo) + '/git/trees/' + encodeURIComponent(fileRef) + '?recursive=1', token);
      } catch (error) {
        if (error.status !== 409) throw error;
        tree = { tree: [] };
      }
      const entries = tree.tree ?? [];
      const skills = extractSkillDirs(entries).map(skill => ({
        ...skill,
        summary: analyzeSkillStructure(entries, skill.skillDir),
        frontmatter: {},
        hasFrontmatter: false,
        tree: buildFileTree(entries, { basePath: skill.skillDir }),
      }));
      const matchedSkill = target ? skills.find(s => s.skillFilePath === target || s.skillDir === target) : null;
      const primary = (target && entries.some(entry => entry.type === 'blob' && entry.path === target) ? target : '') ||
        matchedSkill?.skillFilePath ||
        skills[0]?.skillFilePath;
      const skillByPath = new Map(skills.map(skill => [skill.skillFilePath, skill]));
      const paths = [...new Set([primary, ...skillByPath.keys()].filter(Boolean))].slice(0, 4);
      let initialFile = null;
      await mapConcurrent(paths, 4, async path => {
        const skill = skillByPath.get(path);
        try {
          const file = await readFile(owner, repo, path, fileRef, token, path === primary ? undefined : 4000);
          if (path === primary) initialFile = file;
          if (skill) {
            skill.frontmatter = file.frontmatter ?? {};
            skill.hasFrontmatter = file.hasFrontmatter ?? false;
          }
        } catch (error) {
          if (skill) skill.frontmatterError = error.message;
        }
      });
      const repoTree = buildCappedRepoTree(entries);
      return {
        ...repository,
        ref: treeRef,
        commitSha,
        shortSha: commitSha.slice(0, 7),
        apiTreeTruncated: Boolean(tree.truncated),
        displayTreeTruncated: Boolean(repoTree.truncated),
        initialFile,
        repoSummary: analyzeSkillStructure(entries),
        skills,
        tree: repoTree.tree,
        treeTruncated: Boolean(tree.truncated || repoTree.truncated),
      };
    });
    return { ...result, rateLimit };
  }

  return { getStatus, verifyAndSaveToken, searchSkills, inspectRepo, readRepoFile, readSkillMetaBatch };
}
