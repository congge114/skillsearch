(() => {
  'use strict';
  const version = '__SKILLSEARCH_VERSION__';
  const pending = new Map();
  const routes = new Map(['status', 'search', 'repo', 'file', 'installed', 'installed/inspect', 'installed/file', 'settings',
    'library', 'bookmarks/toggle', 'recent', 'recent/clear', 'repo/skills_meta', 'ai/test', 'workspace/recommend', 'installed/diff',
    'update/status', 'update/check', 'update/config', 'update/install',
    'ai/status', 'ai/config', 'ai/summarize'].map(path =>
    ['/api/' + path, 'skillsearch_' + path.replaceAll('/', '_')]));
  let id = 0;
  let origin = '*';
  const post = message => window.parent.postMessage({ jsonrpc: '2.0', ...message }, origin);
  function rpc(method, params) {
    return new Promise((resolve, reject) => {
      const key = ++id;
      const timer = setTimeout(() => {
        pending.delete(key);
        reject(new Error('Host request timed out'));
      }, 120000);
      pending.set(key, { resolve, reject, timer });
      post({ id: key, method, params });
    });
  }
  let workspaceUris = [];
  const listeners = new Set();
  function applyContext(context = {}) {
    const folders = context.workspaceUris ?? context.workspaceFolders;
    if (Array.isArray(folders)) {
      workspaceUris = folders.map(folder => typeof folder === 'string' ? folder : folder?.uri ?? folder?.path)
        .filter(uri => typeof uri === 'string' && uri.trim());
      window.sidecar.workspaceSupported = workspaceUris.length > 0;
      for (const listener of listeners) listener([...workspaceUris]);
    }
    const root = document.documentElement;
    if (['light', 'dark'].includes(context.theme)) {
      root.dataset.theme = context.theme;
      root.style.colorScheme = context.theme;
    }
    for (const [name, value] of Object.entries(context.styles?.variables || {})) {
      if (name.startsWith('--') && typeof value === 'string') root.style.setProperty(name, value);
    }
  }
  window.addEventListener('message', event => {
    const msg = event.data;
    if (event.source !== window.parent || (origin !== '*' && event.origin !== origin) || msg?.jsonrpc !== '2.0') return;
    const call = pending.get(msg.id);
    if (call && ('result' in msg || 'error' in msg)) {
      if (event.origin && event.origin !== 'null') origin = event.origin;
      clearTimeout(call.timer);
      pending.delete(msg.id);
      if (msg.error) call.reject(new Error(msg.error.message));
      else call.resolve(msg.result);
    } else if (msg.method === 'ui/notifications/host-context-changed') applyContext(msg.params);
    else if (msg.method === 'ui/notifications/tool-input') {
      window.dispatchEvent(new CustomEvent('skillsearch:tool-input', { detail: msg.params }));
    }
  });
  const ready = rpc('ui/initialize', {
    protocolVersion: '2025-11-25', appInfo: { name: 'SkillSearch', version }, appCapabilities: {},
  }).then(result => {
    if (result?.hostInfo?.name) window.sidecar.hostName = String(result.hostInfo.name);
    applyContext(result?.hostContext);
    post({ method: 'ui/notifications/initialized', params: {} });
  });
  ready.catch(() => {});
  window.sidecar = {
    host: 'mcp-app',
    hostName: 'mcp',
    conversationId: 'mcp',
    workspaceSupported: false,
    getWorkspaceUris: async () => { await ready; return [...workspaceUris]; },
    onWorkspaceChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async fetch(url, options = {}) {
      const address = new URL(url, 'https://skillsearch.local');
      const name = routes.get(address.pathname);
      try {
        if (!name) return { ok: false, status: 404, json: async () => ({ error: 'Unknown route' }) };
        await ready;
        const args = Object.fromEntries(address.searchParams);
        for (const key of ['force', 'verifyUser', 'check', 'noTranslate', 'refresh', 'pinCommit']) {
          if (key in args) args[key] = ['true', '1'].includes(args[key]);
        }
        for (const key of ['page', 'perPage']) if (key in args) args[key] = Number(args[key]);
        if (args.workspaceUris) args.workspaceUris = JSON.parse(args.workspaceUris);
        Object.assign(args, typeof options.body === 'string' ? JSON.parse(options.body) : options.body);
        const result = await rpc('tools/call', { name, arguments: args });
        const payload = result.structuredContent ?? JSON.parse(result.content[0].text);
        return { ok: !result.isError, status: result.isError ? payload.status || 500 : 200, json: async () => payload };
      } catch (error) {
        return { ok: false, status: 502, json: async () => ({ error: error.message }) };
      }
    },
    agent: { async sendMessage(prompt) {
      await ready;
      return rpc('ui/message', { role: 'user', content: [{ type: 'text', text: prompt }] });
    } },
  };
})();
