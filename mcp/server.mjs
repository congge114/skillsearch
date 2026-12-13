import { randomBytes } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createSkillSearchService } from '../lib/service.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const uri = 'ui://skillsearch/explorer';
const mimeType = 'text/html;profile=mcp-app';
const resource = { uri, name: 'SkillSearch', mimeType };
const uiOnly = new Set(['settings', 'update_config', 'update_install', 'ai_config']);
const libraryFields = {
  fullName: 'string', skillPath: 'string', path: 'string',
  owner: 'string', repo: 'string', skillFilePath: 'string', name: 'string', skillName: 'string',
  description: 'string', ref: 'string', commitSha: 'string', stars: 'integer',
};
const definitions = [
  ['open', 'Open the SkillSearch explorer', { query: 'string', category: 'string', sort: 'string',
    owner: 'string', repo: 'string', ref: 'string', preferredPath: 'string', view: 'string' }],
  ['library', 'Read bookmarks and recent skills', {}],
  ['bookmarks_toggle', 'Toggle a bookmarked skill', libraryFields, ['owner', 'repo', 'skillFilePath']],
  ['recent', 'Record a recently viewed skill', libraryFields, ['owner', 'repo', 'skillFilePath']],
  ['recent_clear', 'Clear recent skills', {}],
  ['repo_skills_meta', 'Read metadata for up to ten skills', {
    owner: 'string', repo: 'string', ref: 'string', paths: 'array',
  }, ['owner', 'repo', 'paths']],
  ['ai_test', 'Test an AI connection without saving', {
    provider: 'string', baseUrl: 'string', model: 'string', apiKey: 'string', clearKey: 'boolean',
  }],
  ['workspace_recommend', 'Suggest search queries for a workspace', { workspaceUris: 'array' }],
  ['installed_diff', 'Compare an installed skill with a GitHub file', {
    skillPath: 'string', workspaceUris: 'array', owner: 'string', repo: 'string', ref: 'string',
    localSkillPath: 'string', localPath: 'string', remotePath: 'string', skillFilePath: 'string', path: 'string',
  }, ['skillPath', 'owner', 'repo']],
  ['status', 'Read GitHub connection status', { verifyUser: 'boolean' }],
  ['search', 'Search GitHub for skills', { query: 'string', q: 'string', category: 'string', sort: 'string', page: 'integer', perPage: 'integer', noTranslate: 'boolean', refresh: 'boolean' }],
  ['repo', 'Inspect a skill repository', { owner: 'string', repo: 'string', ref: 'string', preferredPath: 'string', pinCommit: 'boolean' }, ['owner', 'repo']],
  ['file', 'Read a repository file', { owner: 'string', repo: 'string', path: 'string', ref: 'string' }, ['owner', 'repo', 'path']],
  ['installed', 'List locally installed skills', { workspaceUris: 'array' }],
  ['installed_inspect', 'Inspect a locally installed skill directory and SKILL.md', { skillPath: 'string', workspaceUris: 'array' }, ['skillPath']],
  ['installed_file', 'Read a file inside a locally installed skill', { skillPath: 'string', path: 'string', workspaceUris: 'array' }, ['skillPath', 'path']],
  ['settings', 'Verify and save a GitHub token', { token: 'string' }, ['token']],
  ['update_status', 'Read update status', { check: 'boolean' }],
  ['update_check', 'Check the latest release', { force: 'boolean', repoOverride: 'string', repo: 'string' }],
  ['update_config', 'Read or update release settings', { updateRepo: 'string', autoCheckUpdates: 'boolean' }],
  ['update_install', 'Install a SkillSearch release', { expectedVersion: 'string', repoOverride: 'string', repo: 'string' }],
  ['ai_status', 'Read AI summary and translation configuration status', {}],
  ['ai_config', 'Update AI summary and translation configuration', { provider: 'string', baseUrl: 'string', model: 'string', apiKey: 'string', clearKey: 'boolean', autoSummary: 'boolean' }],
  ['ai_summarize', 'Generate a short Chinese AI summary for a SKILL.md', { frontmatter: 'object', summary: 'object', local: 'boolean', owner: 'string', repo: 'string', path: 'string', ref: 'string', skillName: 'string', description: 'string', content: 'string' }],
];
const tools = definitions.map(([id, description, fields, required = []]) => ({
  name: 'skillsearch_' + id, description, inputSchema: { type: 'object', required,
    properties: Object.fromEntries(Object.entries(uiOnly.has(id) ? { ...fields, _uiToken: 'string' } : fields).map(([key, type]) =>
      [key, type === 'array' ? { type, items: { type: 'string' } } : { type }])) },
  ...(uiOnly.has(id) && { _meta: { ui: { visibility: ['app'] } } }),
  ...(id === 'open' && {
    title: 'SkillSearch',
    _meta: {
      ui: { resourceUri: uri },
      'openai/ui': { entrypoints: [{ type: 'global' }, { type: 'thread' }] },
    },
  }),
}));

export function createMcpServer(options = {}) {
  const { actions, version } = createSkillSearchService({ ...options, standalone: false });
  const uiToken = randomBytes(16).toString('hex');
  function buildAppHtml() {
    const ui = name => read('sidecars/explorer/public/' + name);
    const script = source => '<script>' + source.replace(/<\/script/gi, '<\\/script') + '</script>';
    return ui('index.html')
      .replace('<script src="/preload.js"></script>', () => script(read('mcp/bridge.js')
        .replace("'__SKILLSEARCH_UI_TOKEN__'", JSON.stringify(uiToken))
        .replace("'__SKILLSEARCH_VERSION__'", () => JSON.stringify(version))))
      .replace('<link rel="stylesheet" href="/styles.css">', () => '<style>' + ui('styles.css') + '</style>')
      .replaceAll('/logo.svg', () => 'data:image/svg+xml;base64,' + Buffer.from(read('assets/logo.svg')).toString('base64'))
      .replace('<script src="/markdown.js"></script>', () => script(ui('markdown.js')))
      .replace('<script src="/app.js"></script>', () => script(ui('app.js')));
  }
  const handlers = { ...actions, open: args => ({ ...args, resourceUri: uri }) };
  async function handleMessage(msg) {
    const id = msg?.id ?? null;
    const reply = result => ({ jsonrpc: '2.0', id, result });
    const error = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
    if (msg?.jsonrpc !== '2.0' || typeof msg.method !== 'string') return error(-32600, 'Invalid request');
    if (!Object.hasOwn(msg, 'id')) return null;
    const params = msg.params ?? {};
    switch (msg.method) {
      case 'initialize': return reply({ protocolVersion: ['2025-03-26', '2025-06-18', '2025-11-25'].includes(params.protocolVersion)
        ? params.protocolVersion : '2025-11-25', capabilities: { tools: {}, resources: {},
          extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: [mimeType] } } }, serverInfo: { name: 'skillsearch', version } });
      case 'ping': return reply({});
      case 'resources/list': return reply({ resources: [resource] });
      case 'resources/templates/list': return reply({ resourceTemplates: [] });
      case 'resources/read': return params.uri === uri ? reply({
        contents: [{
          uri,
          mimeType,
          text: buildAppHtml(),
          _meta: { ui: { csp: { resourceDomains: ['https://avatars.githubusercontent.com'] } } },
        }],
      }) : error(-32002, 'Unknown resource');
      case 'tools/list': return reply({ tools });
      case 'tools/call': {
        if (!tools.some(tool => tool.name === params.name)) return error(-32602, 'Unknown tool');
        try {
          const action = params.name.slice('skillsearch_'.length);
          if (uiOnly.has(action) && params.arguments?._uiToken !== uiToken) {
            throw Object.assign(new Error('FORBIDDEN'), { status: 403, code: 'UI_ONLY_ACTION' });
          }
          const { _uiToken, ...args } = params.arguments ?? {};
          if (action === 'update_install') {
            delete args.repoOverride;
            delete args.repo;
          }
          const payload = await handlers[action](args);
          return reply({ structuredContent: payload, content: [{ type: 'text', text: JSON.stringify(payload) }] });
        } catch (cause) {
          const payload = { error: cause.message, code: cause.code, status: cause.status || 500 };
          return reply({ isError: true, structuredContent: payload, content: [{ type: 'text', text: JSON.stringify(payload) }] });
        }
      }
      default: return error(-32601, 'Method not found');
    }
  }
  return { handleMessage, buildAppHtml };
}

function isDirectRun() {
  if (!process.argv[1]) return false;
  const norm = p => {
    try { return realpathSync(p); } catch { return p; }
  };
  return norm(fileURLToPath(import.meta.url)) === norm(fileURLToPath(pathToFileURL(process.argv[1])));
}

if (isDirectRun()) {
  const server = createMcpServer();
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    if (line.trim()) void dispatch(line);
  }
  async function dispatch(line) {
    let msg, response;
    try {
      msg = JSON.parse(line);
      response = await server.handleMessage(msg);
    } catch (error) {
      response = { jsonrpc: '2.0', id: msg?.id ?? null, error: { code: msg === undefined ? -32700 : -32603, message: error.message } };
    }
    if (response) process.stdout.write(JSON.stringify(response) + '\n');
  }
}
