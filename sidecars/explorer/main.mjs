import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createGitHubClient } from '../../lib/github.mjs';
import { createTokenStore, resolveDataDir } from '../../lib/token-store.mjs';

const csp = "default-src 'self'; img-src 'self' https://avatars.githubusercontent.com data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-src 'none'; child-src 'none'";
const assets = new Map([
  ['/', ['./public/index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['./public/styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['./public/app.js', 'text/javascript; charset=utf-8']],
  ['/markdown.js', ['./public/markdown.js', 'text/javascript; charset=utf-8']],
  ['/logo.svg', ['../../assets/logo.svg', 'image/svg+xml']],
]);
const apiRoutes = new Map([
  ['/api/status', 'GET'],
  ['/api/search', 'GET'],
  ['/api/repo', 'GET'],
  ['/api/file', 'GET'],
  ['/api/settings', 'POST'],
]);
const preload = `window.sidecar = {
  conversationId: '',
  standalone: true,
  fetch: window.fetch.bind(window),
  getWorkspaceUris: async () => [],
  onWorkspaceChange: () => () => {},
  agent: null,
  ui: null
};`;

function errorResult(status, code, message) {
  return { status, body: { error: message, code } };
}

function fromError(error) {
  if (Number.isInteger(error.status) && error.status >= 400 && error.status < 600) {
    return errorResult(error.status, error.code ?? 'REQUEST_FAILED', error.message);
  }
  return errorResult(500, 'INTERNAL_ERROR', 'Internal server error.');
}

export function createServerHandlers({
  env = process.env,
  standalone = false,
  tokenStore = createTokenStore({ dataDir: resolveDataDir(env) }),
  githubClient = createGitHubClient({ tokenStore, env }),
} = {}) {
  const version = env.SKILLSEARCH_VERSION || '0.1.0';
  const handlers = {
    '/api/status': async data => ({
      ...(await githubClient.getStatus({
        verifyUser: data.verifyUser === true || data.verifyUser === 'true' || data.verifyUser === '1',
      })),
      version,
      standalone,
    }),
    '/api/search': data => githubClient.searchSkills({
      ...data,
      query: data.query ?? data.q ?? '',
    }),
    '/api/repo': data => githubClient.inspectRepo(data.owner, data.repo, { ref: data.ref }),
    '/api/file': data => githubClient.readRepoFile(data.owner, data.repo, data.path, { ref: data.ref }),
    '/api/settings': data => githubClient.verifyAndSaveToken(data.token),
  };

  async function api(path, data = {}) {
    try {
      return { status: 200, body: await handlers[path](data) };
    } catch (error) {
      return fromError(error);
    }
  }

  async function page(path) {
    const [relativePath, contentType] = assets.get(path);
    const headers = path === '/' ? { 'Content-Security-Policy': csp } : {};
    try {
      return { status: 200, body: await readFile(new URL(relativePath, import.meta.url), 'utf8'), contentType, headers };
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return { ...errorResult(404, 'NOT_FOUND', 'Asset not found.'), headers };
    }
  }

  return { api, page };
}

function writeResult(response, { status, body, contentType = 'application/json', headers }) {
  response.writeHead(status, { 'Content-Type': contentType, ...headers });
  response.end(typeof body === 'string' ? body : JSON.stringify(body));
}

async function readSettings(request) {
  if (request.headers.origin && request.headers.origin !== `http://${request.headers.host}`) {
    return errorResult(403, 'FORBIDDEN', 'Settings require a same-origin request.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 16 * 1024) {
      request.resume();
      return errorResult(413, 'PAYLOAD_TOO_LARGE', 'Settings body is too large.');
    }
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new TypeError();
    return { data };
  } catch {
    return errorResult(400, 'INVALID_JSON', 'Expected a JSON object.');
  }
}

export async function startStandaloneServer(options = {}) {
  const { env = process.env, port = env.SKILLSEARCH_PORT || 4399 } = options;
  const handlers = createServerHandlers({ ...options, standalone: true });
  const server = createServer(async (request, response) => {
    try {
      if (request.headers.host && !/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(request.headers.host)) {
        writeResult(response, errorResult(403, 'FORBIDDEN', 'Use the loopback address.'));
        return;
      }
      const url = new URL(request.url, 'http://127.0.0.1');
      const path = url.pathname;
      const method = apiRoutes.get(path) ?? (assets.has(path) || path === '/preload.js' ? 'GET' : null);
      let result;
      if (!method) {
        result = errorResult(404, 'NOT_FOUND', 'Route not found.');
      } else if (request.method !== method) {
        result = { ...errorResult(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.'), headers: { Allow: method } };
      } else if (path === '/preload.js') {
        result = { status: 200, body: preload, contentType: 'text/javascript; charset=utf-8' };
      } else if (assets.has(path)) {
        result = await handlers.page(path);
      } else if (method === 'POST') {
        const settings = await readSettings(request);
        result = settings.data ? await handlers.api(path, settings.data) : settings;
      } else {
        result = await handlers.api(path, Object.fromEntries(url.searchParams));
      }
      writeResult(response, result);
    } catch (error) {
      writeResult(response, fromError(error));
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(Number(port), '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  return server;
}

async function startSidecar() {
  const { SidecarApp, Response = globalThis.Response } = await import('sidecar_sdk');
  const app = new SidecarApp();
  const handlers = createServerHandlers();

  function toResponse({ body, status, contentType = 'application/json', headers }) {
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      contentType,
      status,
      headers,
    });
  }

  for (const path of assets.keys()) {
    app.page(path, async () => toResponse(await handlers.page(path)));
  }
  for (const [path, method] of apiRoutes) {
    app.api(path, async data => {
      const result = await handlers.api(path, data);
      return result.status === 200 ? result.body : toResponse(result);
    }, method);
  }
  await app.run();
}

function isDirectRun() {
  if (!process.argv[1]) return false;
  const norm = p => {
    try { return realpathSync(p); } catch { return p; }
  };
  return norm(fileURLToPath(import.meta.url)) === norm(fileURLToPath(pathToFileURL(process.argv[1])));
}

if (isDirectRun()) {
  const { ANTIGRAVITY_SIDECAR_WEB_PORT, ANTIGRAVITY_LS_ADDRESS, ANTIGRAVITY_CSRF_TOKEN } = process.env;
  if (!process.argv.includes('--standalone') &&
      ANTIGRAVITY_SIDECAR_WEB_PORT && ANTIGRAVITY_LS_ADDRESS && ANTIGRAVITY_CSRF_TOKEN) {
    await startSidecar();
  } else {
    const server = await startStandaloneServer();
    console.log(`Skillsearch listening at http://127.0.0.1:${server.address().port}`);
  }
}
