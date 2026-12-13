(() => {
  'use strict';

  const renderMarkdownToFragment =
    window.SkillSearchMarkdown?.renderMarkdownToFragment ||
    (text => {
      const pre = document.createElement('pre');
      pre.textContent = String(text ?? '');
      return pre;
    });

  const DEFAULT_CATEGORIES = [
    { id: 'all', label: '全部' },
    { id: 'frontend', label: '前端 / UI' },
    { id: 'backend', label: '后端 / API' },
    { id: 'testing', label: '测试 / QA' },
    { id: 'devops', label: 'DevOps' },
    { id: 'ai', label: 'AI / Agent' },
    { id: 'collections', label: '精选合集' },
  ];

  const HOT_QUERIES = ['playwright', 'react', 'design', 'testing', 'git', 'mcp'];

  const $ = id => document.getElementById(id);

  const els = {
    app: $('app'),
    workspace: $('workspace'),
    paneList: $('pane-list'),
    authBtn: $('auth-btn'),
    authDot: $('auth-dot'),
    authLabel: $('auth-label'),
    updatePillBtn: $('update-pill-btn'),
    updatePillLabel: $('update-pill-label'),
    searchForm: $('search-form'),
    searchInput: $('search-input'),
    clearBtn: $('clear-btn'),
    categoryList: $('category-list'),
    installedToggleBtn: $('installed-toggle-btn'),
    installedCount: $('installed-count'),
    installedDrawer: $('installed-drawer'),
    refreshBtn: $('refresh-btn'),
    sortSelect: $('sort-select'),
    listBanner: $('list-banner'),
    listTranslationBar: $('list-translation-bar'),
    listInlineError: $('list-inline-error'),
    resultSummary: $('result-summary'),
    modeBadge: $('mode-badge'),
    listRefreshBar: $('list-refresh-bar'),
    listLoading: $('list-loading'),
    listError: $('list-error'),
    listErrorMsg: $('list-error-msg'),
    listErrorSub: $('list-error-sub'),
    retrySearchBtn: $('retry-search-btn'),
    errorTokenBtn: $('error-token-btn'),
    resetFilterBtn: $('reset-filter-btn'),
    listEmpty: $('list-empty'),
    hotChipsEmpty: $('hot-chips-empty'),
    hotChipsPlaceholder: $('hot-chips-placeholder'),
    results: $('results'),
    pagination: $('pagination'),
    prevPageBtn: $('prev-page-btn'),
    nextPageBtn: $('next-page-btn'),
    pageInfo: $('page-info'),
    inspectorMobileRepo: $('inspector-mobile-repo'),
    inspectorEmpty: $('inspector-empty'),
    inspectorLoading: $('inspector-loading'),
    inspectorError: $('inspector-error'),
    inspectorErrorMsg: $('inspector-error-msg'),
    retryRepoBtn: $('retry-repo-btn'),
    inspectorContent: $('inspector-content'),
    backBtn: $('back-btn'),
    repoLink: $('repo-link'),
    repoRef: $('repo-ref'),
    repoDesc: $('repo-desc'),
    repoSafetyStrip: $('repo-safety-strip'),
    repoStats: $('repo-stats'),
    sendAgentBtn: $('send-agent-btn'),
    aiSummaryBtn: $('ai-summary-btn'),
    copyPromptBtn: $('copy-prompt-btn'),
    copySkillBtn: $('copy-skill-btn'),
    skillsSection: $('skills-section'),
    skillsToolbar: $('skills-toolbar'),
    skillFilterInput: $('skill-filter-input'),
    skillsCount: $('skills-count'),
    skillsStrip: $('skills-strip'),
    treePanel: $('tree-panel'),
    treeScopeGroup: $('tree-scope-group'),
    scopeSkillBtn: $('scope-skill-btn'),
    scopeRepoBtn: $('scope-repo-btn'),
    toggleTreeBtn: $('toggle-tree-btn'),
    treeNote: $('tree-note'),
    fileTree: $('file-tree'),
    filePath: $('file-path'),
    fileSize: $('file-size'),
    mdModeGroup: $('md-mode-group'),
    modeRenderedBtn: $('mode-rendered-btn'),
    modeRawBtn: $('mode-raw-btn'),
    copyFileBtn: $('copy-file-btn'),
    fileGithubLink: $('file-github-link'),
    fileLoading: $('file-loading'),
    fileError: $('file-error'),
    fileErrorMsg: $('file-error-msg'),
    aiSummaryCard: $('ai-summary-card'),
    frontmatterCard: $('frontmatter-card'),
    filePreview: $('file-preview'),
    settingsDialog: $('settings-dialog'),
    dialogCloseBtn: $('dialog-close-btn'),
    cancelDialogBtn: $('cancel-dialog-btn'),
    authDetails: $('auth-details'),
    tokenForm: $('token-form'),
    tokenInput: $('token-input'),
    tokenFeedback: $('token-feedback'),
    clearTokenBtn: $('clear-token-btn'),
    saveTokenBtn: $('save-token-btn'),
    aiConfigDetails: $('ai-config-details'),
    aiConfigBadge: $('ai-config-badge'),
    aiStatusText: $('ai-status-text'),
    aiConfigForm: $('ai-config-form'),
    aiProviderSelect: $('ai-provider-select'),
    aiBaseUrlInput: $('ai-base-url-input'),
    aiModelInput: $('ai-model-input'),
    aiKeyInput: $('ai-key-input'),
    aiAutoSummaryCheck: $('ai-auto-summary-check'),
    aiFeedback: $('ai-feedback'),
    clearAiKeyBtn: $('clear-ai-key-btn'),
    saveAiConfigBtn: $('save-ai-config-btn'),
    updateVersionBadge: $('update-version-badge'),
    updateStatusText: $('update-status-text'),
    updateReleaseLink: $('update-release-link'),
    updateNotesBox: $('update-notes-box'),
    updateConfigForm: $('update-config-form'),
    updateRepoInput: $('update-repo-input'),
    autoUpdateCheck: $('auto-update-check'),
    updateFeedback: $('update-feedback'),
    saveUpdateConfigBtn: $('save-update-config-btn'),
    checkUpdateBtn: $('check-update-btn'),
    installUpdateBtn: $('install-update-btn'),
    toast: $('toast'),
  };

  const state = {
    status: null,
    aiStatus: null,
    updateInfo: null,
    installed: { skills: [], byName: {} },
    query: '',
    noTranslate: false,
    queryTranslation: null,
    category: 'all',
    sort: 'relevance',
    page: 1,
    perPage: 15,
    items: [],
    hasMore: false,
    isSearching: false,
    autoSelectedInitial: false,
    selectedRepoKey: '',
    selectedRepoRef: '',
    selectedPreferredPath: '',
    repoDetail: null,
    activeSkillIndex: 0,
    skillFilter: '',
    treeScope: 'skill', // 'skill' | 'repo'
    activeFilePath: '',
    fileDetail: null,
    mdMode: 'rendered', // 'rendered' | 'raw'
    workspaceUris: [],
    searchSeq: 0,
    repoSeq: 0,
    fileSeq: 0,
    aiSummarySeq: 0,
    toastTimer: null,
  };

  // ---------- Theme sync (host CSS vars + OS prefers-color-scheme) ----------
  const darkMedia = window.matchMedia('(prefers-color-scheme: dark)');

  function syncTheme() {
    const inlineBg = document.documentElement.style.getPropertyValue('--background').trim();
    if (!inlineBg) {
      document.documentElement.dataset.theme = darkMedia.matches ? 'dark' : 'light';
      return;
    }
    const probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;visibility:hidden;color:var(--background)';
    document.documentElement.appendChild(probe);
    const rgb = getComputedStyle(probe).color;
    probe.remove();
    const nums = (rgb.match(/[\d.]+/g) || []).map(Number);
    if (nums.length < 3) return;
    const scale = rgb.startsWith('color(') ? 1 : 255;
    const [r, g, b] = nums.slice(0, 3).map(v => v / scale);
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    document.documentElement.dataset.theme = lum < 0.5 ? 'dark' : 'light';
  }

  syncTheme();
  darkMedia.addEventListener('change', syncTheme);
  new MutationObserver(syncTheme).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['style'],
  });

  // Track Antigravity workspace URIs when running inside sidecar host
  if (window.sidecar?.getWorkspaceUris) {
    window.sidecar.getWorkspaceUris().then(uris => {
      if (Array.isArray(uris)) {
        state.workspaceUris = uris;
        void loadInstalledSkills();
      }
    }).catch(() => {});
    window.sidecar.onWorkspaceChange?.(uris => {
      if (Array.isArray(uris)) {
        state.workspaceUris = uris;
        void loadInstalledSkills();
      }
    });
  }

  // ---------- Helpers ----------
  function isWideWorkspace() {
    return (els.workspace?.clientWidth || window.innerWidth) >= 680;
  }

  function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.remove('hidden');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 2600);
  }

  async function copyText(text, successMsg) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMsg);
    } catch {
      showToast('复制失败，请手动选中复制');
    }
  }

  async function apiFetch(url, options = {}) {
    const fetcher = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : fetch;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 25_000) : null;
    try {
      const reqOptions = controller && !options.signal ? { ...options, signal: controller.signal } : options;
      const res = await fetcher(url, reqOptions);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data.error || `请求失败 (${res.status})`);
        err.status = res.status;
        err.code = data.code || '';
        throw err;
      }
      return data;
    } catch (error) {
      if (error?.name === 'AbortError') {
        const timeoutErr = new Error('请求超时，请检查网络连接或重试。');
        timeoutErr.status = 504;
        timeoutErr.code = 'CLIENT_TIMEOUT';
        throw timeoutErr;
      }
      throw error;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  function postJson(url, body) {
    return apiFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  function parseDirectRepoInput(raw) {
    const text = String(raw ?? '').trim();
    if (!text || /\s/.test(text)) return null;

    const urlMatch = /^https?:\/\/github\.com\/([A-Za-z0-9_.-]{1,100})\/([A-Za-z0-9_.-]{1,100})(?:\/(tree|blob)\/([^/]+)(?:\/(.+))?)?\/?$/i.exec(text.split(/[?#]/)[0]);
    const shortMatch = urlMatch ? null : /^([A-Za-z0-9_.-]{1,100})\/([A-Za-z0-9_.-]{1,100})$/.exec(text);
    const match = urlMatch || shortMatch;
    if (!match) return null;

    const owner = match[1];
    const repo = match[2].replace(/\.git$/i, '');
    if (owner === '.' || owner === '..' || repo === '.' || repo === '..') return null;
    try {
      const ref = decodeURIComponent(match[4] || '');
      const preferredPath = decodeURIComponent(match[5] || '').replace(/\/+$/, '');
      if ([ref, preferredPath].some(value => value && (/[\\\x00-\x1f]/.test(value) ||
          value.split('/').some(part => !part || part === '.' || part === '..')))) return null;
      return { owner, repo, ref, preferredPath, kind: match[3]?.toLowerCase() };
    } catch { return null; }
  }

  function formatNumber(n) {
    const num = Number(n) || 0;
    if (num >= 1000) return `${(num / 1000).toFixed(1)}k`;
    return String(num);
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  }

  function formatRelativeDate(iso) {
    if (!iso) return '';
    const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
    if (!Number.isFinite(diffSec)) return '';
    if (diffSec < 3600) return `${Math.max(1, Math.floor(diffSec / 60))} 分钟前`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
    const days = Math.floor(diffSec / 86400);
    if (days < 30) return `${days} 天前`;
    if (days < 365) return `${Math.floor(days / 30)} 个月前`;
    return `${Math.floor(days / 365)} 年前`;
  }

  function formatResetTime(resetAt) {
    if (!resetAt) return '';
    const d = new Date(resetAt);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function sourceLabel(source) {
    switch (source) {
      case 'token': return '手动 Token';
      case 'env': return '环境变量 Token';
      case 'gh-cli': return 'gh CLI';
      default: return '匿名模式';
    }
  }

  function button(label, handler, className = 'btn btn-secondary xs') {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = className;
    el.textContent = label;
    el.addEventListener('click', handler);
    return el;
  }

  function visible(id, show) {
    $(id)?.classList.toggle('hidden', !show);
  }

  function hostLabel(skill) {
    if (skill.scope === 'workspace' || skill.host === 'workspace') return '当前项目';
    const host = String(skill.host || skill.hostName || '').toLowerCase();
    const name = { antigravity: 'Antigravity', gemini: 'Antigravity', codex: 'Codex', claude: 'Claude' }[host];
    return name ? name + ' · 全局' : '全局';
  }

  function matchInstalledSkill(repoFullName, candidateNames, skillFilePath = '') {
    const key = repoFullName?.toLowerCase();
    const names = candidateNames.filter(Boolean).map(n => n.toLowerCase());
    const hits = [state.installed.byRepo?.[key]].flat().filter(Boolean);
    const byName = skill => [skill.name, skill.dirName].some(n => n && names.includes(n.toLowerCase()));
    const confirmed = state.installed.skills.filter(skill =>
      hits.length && (String(skill.sourceRepo || '').toLowerCase() === key ||
        hits.some(h => (h.skillPath || h) === skill.skillPath)));
    const match = skillFilePath
      ? confirmed.find(skill => skill.sourceSkillPath?.toLowerCase() === skillFilePath.toLowerCase()) ||
        confirmed.find(skill => !skill.sourceSkillPath && byName(skill))
      : confirmed.find(byName) || confirmed[0] || hits.find(h => h.skillPath);
    const local = match || state.installed.skills.find(byName);
    if (match || (!skillFilePath && hits.length)) {
      const host = local || (typeof hits[0] === 'string' ? { host: hits[0] } : hits[0]);
      return { confirmed: true, local, label: '已安装 · ' + hostLabel(host) };
    }
    return local ? { sameName: true, local, label: '本地同名 · 点击查看' } : null;
  }

  let installedHost = '';
  function showDrawer(name) {
    for (const id of ['library', 'installed']) {
      visible(id + '-drawer', id === name);
      $(id + '-toggle-btn')?.setAttribute('aria-expanded', String(id === name));
    }
  }

  function toggleDrawer(name) {
    showDrawer($(name + '-drawer')?.classList.contains('hidden') ? name : '');
  }

  function extractRepoCandidateNames(item) {
    const names = [item.repo];
    for (const p of item.matchedSkillPaths || []) {
      const parts = String(p).split('/').filter(Boolean);
      if (parts.length >= 2) names.push(parts[parts.length - 2]);
    }
    return names;
  }

  function formatSnippet(raw) {
    const clean = String(raw || '').replace(/\s+/g, ' ').trim();
    return clean.length > 150 ? `${clean.slice(0, 150)}…` : clean;
  }

  // ---------- Installed Skills ----------
  async function loadInstalledSkills() {
    try {
      const params = new URLSearchParams();
      if (state.workspaceUris.length) {
        params.set('workspaceUris', JSON.stringify(state.workspaceUris));
      }
      const queryStr = params.toString();
      const data = await apiFetch(`/api/installed${queryStr ? `?${queryStr}` : ''}`);
      state.installed = {
        skills: Array.isArray(data.skills) ? data.skills : [],
        byRepo: data.byRepo || {},
        byName: data.byName && typeof data.byName === 'object' ? data.byName : {},
      };
      renderInstalledControls();
      if (state.items.length) renderResults();
      if (state.repoDetail) {
        renderSafetyStrip(state.repoDetail);
        renderSkillsSection(state.repoDetail.skills || []);
      }
    } catch {
      // Non-critical optional enhancement.
    }
  }

  function renderInstalledControls() {
    const list = state.installed.skills || [];
    els.installedCount.textContent = String(list.length);
    els.installedToggleBtn.classList.remove('hidden');
    const hosts = [...new Set(list.map(hostLabel))];
    if (list.length <= 4 || !hosts.includes(installedHost)) installedHost = '';
    visible('installed-host-filters', list.length > 4);
    $('installed-host-filters')?.replaceChildren(...['', ...hosts].map(host => {
      const chip = button(host || '全部', () => {
        installedHost = host;
        renderInstalledControls();
      });
      chip.setAttribute('aria-pressed', String(installedHost === host));
      return chip;
    }));
    const needle = $('installed-search-input')?.value.trim().toLowerCase() || '';
    const frag = document.createDocumentFragment();
    for (const skill of list) {
      if (installedHost && hostLabel(skill) !== installedHost) continue;
      if (![skill.name, skill.dirName, skill.description, skill.skillPath].join(' ').toLowerCase().includes(needle)) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'installed-drawer-item';
      btn.title = `${skill.skillPath}${skill.description ? `\n${skill.description}` : ''}`;

      const name = document.createElement('span');
      name.className = 'installed-drawer-name';
      name.textContent = skill.name || skill.dirName;

      const scope = document.createElement('span');
      scope.className = 'installed-scope-tag';
      scope.textContent = hostLabel(skill);

      btn.append(name, scope);
      btn.addEventListener('click', () => {
        els.installedDrawer.classList.add('hidden');
        els.installedToggleBtn.setAttribute('aria-expanded', 'false');
        void openInstalledSkill(skill);
      });
      frag.appendChild(btn);
    }
    $('installed-list')?.replaceChildren(frag.childNodes.length ? frag : '暂无匹配的 Skill');
  }

  // ---------- Status / Categories / Hot Chips ----------
  function renderStatusPill(status) {
    if (!status) return;
    const { auth, rateLimit } = status;
    const dotState = auth.tokenInvalid ? 'err' : auth.hasToken ? 'ok' : 'warn';
    els.authDot.dataset.state = dotState;

    const parts = [];
    if (auth.tokenInvalid) {
      parts.push('Token 失效');
    } else if (auth.login) {
      parts.push(`${sourceLabel(auth.source)} · ${auth.login}`);
    } else {
      parts.push(sourceLabel(auth.source));
    }
    if (rateLimit?.remaining != null && rateLimit?.limit != null) {
      parts.push(`${rateLimit.remaining}/${rateLimit.limit}`);
    }
    els.authLabel.textContent = parts.join('  ');
  }

  function syncCategorySelection(catId) {
    for (const node of els.categoryList.querySelectorAll('.cat-chip')) {
      node.setAttribute('aria-selected', String(node.dataset.cat === catId));
    }
  }

  function renderCategories(categories) {
    els.categoryList.replaceChildren();
    for (const cat of categories) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'tab';
      btn.className = 'cat-chip';
      btn.dataset.cat = cat.id;
      btn.setAttribute('aria-selected', String(cat.id === state.category));
      btn.textContent = cat.label;
      btn.addEventListener('click', () => {
        if (state.category === cat.id) return;
        const prevCategory = state.category;
        const prevPage = state.page;
        state.category = cat.id;
        state.page = 1;
        syncCategorySelection(cat.id);
        goBackToList();
        void runSearch({ preserveExisting: true, rollback: { category: prevCategory, page: prevPage } });
      });
      els.categoryList.appendChild(btn);
    }
  }

  function triggerQuickSearch(term) {
    goBackToList();
    els.searchInput.value = term;
    els.clearBtn.classList.toggle('hidden', !term);
    state.query = term;
    state.noTranslate = false;
    state.page = 1;
    void runSearch({ preserveExisting: true });
  }

  function renderHotChips(container) {
    if (!container) return;
    const frag = document.createDocumentFragment();
    for (const term of HOT_QUERIES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hot-chip';
      btn.textContent = term;
      btn.addEventListener('click', () => triggerQuickSearch(term));
      frag.appendChild(btn);
    }
    container.replaceChildren(frag);
  }

  // ---------- Search ----------
  const TRENDING_LABELS = {
    'trending-day': '本日新热',
    'trending-week': '本周新热',
    'trending-month': '本月新热',
  };

  function buildResultSummaryText(data) {
    const shown = data.shownCount || state.items.length;
    const repoTotal = data.repoTotalCount;
    const codeTotal = data.codeTotalCount;
    const trendingLabel = TRENDING_LABELS[state.sort] || '';

    if (!state.query) {
      const prefix = trendingLabel ? `${trendingLabel} Agent Skills` : '热门 Agent Skills';
      if (repoTotal != null && repoTotal > 0) {
        return `${prefix} · 已展示 ${shown} 个（仓库约 ${formatNumber(repoTotal)}）`;
      }
      return `${prefix} · 已展示 ${shown} 个仓库`;
    }

    const extras = [];
    if (codeTotal != null && codeTotal > 0) extras.push(`代码命中约 ${formatNumber(codeTotal)}`);
    if (repoTotal != null && repoTotal > 0) extras.push(`仓库约 ${formatNumber(repoTotal)}`);
    const suffix = extras.length ? `（${extras.join(' / ')}）` : '';
    const scopePart = trendingLabel ? ` · ${trendingLabel}` : '';
    return `“${state.query}”${scopePart} · 已展示 ${shown} 个仓库${suffix}`;
  }

  function renderInlineSearchError(message, showTokenAction, onRetry) {
    els.listInlineError.replaceChildren();
    const span = document.createElement('span');
    span.textContent = message;
    els.listInlineError.appendChild(span);

    const actions = document.createElement('div');
    actions.className = 'inspector-actions';

    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn btn-secondary xs';
    retry.textContent = '重试';
    retry.addEventListener('click', onRetry);
    actions.appendChild(retry);

    if (showTokenAction) {
      const cfg = document.createElement('button');
      cfg.type = 'button';
      cfg.className = 'btn btn-ghost xs';
      cfg.textContent = '配置 Token';
      cfg.addEventListener('click', openSettingsDialog);
      actions.appendChild(cfg);
    }

    els.listInlineError.appendChild(actions);
    els.listInlineError.classList.remove('hidden');
  }

  async function runSearch({ preserveExisting = false, rollback = null, refresh = false } = {}) {
    clearTimeout(arrowTimer);
    saveExplore();
    const seq = ++state.searchSeq;
    const keepList = preserveExisting && state.items.length > 0;
    state.isSearching = true;
    els.refreshBtn.disabled = true;
    els.refreshBtn.classList.add('is-spinning');

    els.listError.classList.add('hidden');
    els.listInlineError.classList.add('hidden');
    els.listEmpty.classList.add('hidden');

    if (keepList) {
      els.listRefreshBar.textContent = refresh
        ? '正在手动刷新最新结果…'
        : state.page > 1
          ? `正在加载第 ${state.page} 页…`
          : '正在更新结果…';
      els.listRefreshBar.classList.remove('hidden');
      els.results.classList.add('is-refreshing');
      els.prevPageBtn.disabled = true;
      els.nextPageBtn.disabled = true;
    } else {
      els.listRefreshBar.classList.add('hidden');
      els.listLoading.classList.remove('hidden');
      els.results.replaceChildren();
      els.pagination.classList.add('hidden');
    }

    const params = new URLSearchParams({
      q: state.query,
      category: state.category,
      sort: state.sort,
      page: String(state.page),
      perPage: String(state.perPage),
    });
    if (state.noTranslate) params.set('noTranslate', '1');
    if (refresh) params.set('refresh', '1');

    try {
      const data = await apiFetch(`/api/search?${params}`);
      if (seq !== state.searchSeq) return;
      state.isSearching = false;
      els.refreshBtn.disabled = false;
      els.refreshBtn.classList.remove('is-spinning');
      els.listLoading.classList.add('hidden');
      els.listRefreshBar.classList.add('hidden');
      els.results.classList.remove('is-refreshing');

      if (data.auth || data.rateLimit) {
        state.status = {
          ...(state.status || { categories: DEFAULT_CATEGORIES }),
          auth: { ...(state.status?.auth || {}), ...(data.auth || {}) },
          rateLimit: data.rateLimit || state.status?.rateLimit || null,
        };
        renderStatusPill(state.status);
      }

      state.items = data.items || [];
      state.hasMore = Boolean(data.hasMore);
      state.queryTranslation = data.queryTranslation || null;

      renderBanner(data.notice || data.authHint || '', Boolean(data.authHint));
      renderTranslationBar(state.queryTranslation);
      els.modeBadge.textContent = TRENDING_LABELS[state.sort] || (data.searchMode === 'hybrid' ? '代码 + 仓库混合检索' : '仓库检索');
      els.modeBadge.classList.remove('hidden');
      els.resultSummary.textContent = buildResultSummaryText(data);

      if (refresh) showToast('已刷新最新结果');

      if (!state.items.length) {
        els.results.replaceChildren();
        els.pagination.classList.add('hidden');
        const periods = [['trending-day'], ['trending-week', '放宽至本周热门'],
          ['trending-month', '放宽至本月热门'], ['stars', '查看全部热门']];
        const next = TRENDING_LABELS[state.sort] ? periods.slice(periods.findIndex(([sort]) => sort === state.sort) + 1) : [];
        $('empty-widen-actions')?.replaceChildren(...next.map(([sort, label]) => button(label, () => {
          els.sortSelect.value = sort;
          els.sortSelect.dispatchEvent(new Event('change'));
        })));
        els.listEmpty.classList.remove('hidden');
        return;
      }

      renderResults();
      renderPagination();
      els.paneList.scrollTop = 0;

      // Auto-select first result on wide viewports on initial boot so right pane isn't blank
      if (!state.autoSelectedInitial && !state.selectedRepoKey && isWideWorkspace()) {
        state.autoSelectedInitial = true;
        const first = state.items[0];
        if (first) {
          void openRepo(first.owner, first.repo, first.matchedSkillPaths?.[0] || '');
        }
      }
    } catch (error) {
      if (seq !== state.searchSeq) return;
      state.isSearching = false;
      els.refreshBtn.disabled = false;
      els.refreshBtn.classList.remove('is-spinning');
      els.listLoading.classList.add('hidden');
      els.listRefreshBar.classList.add('hidden');
      els.results.classList.remove('is-refreshing');

      const attemptedState = {
        page: state.page,
        category: state.category,
        sort: state.sort,
      };
      if (keepList && rollback) {
        if (rollback.page != null) state.page = rollback.page;
        if (rollback.category != null) {
          state.category = rollback.category;
          syncCategorySelection(state.category);
        }
        if (rollback.sort != null) {
          state.sort = rollback.sort;
          els.sortSelect.value = state.sort;
        }
      }

      const needToken = error.status === 401 || error.status === 403 || error.status === 429;
      const errHeadline = error.code === 'RATE_LIMITED'
        ? 'GitHub API 请求频率已达上限'
        : '搜索 GitHub Skill 失败';

      if (keepList) {
        renderPagination();
        renderInlineSearchError(`${errHeadline}：${error.message}`, needToken, () => {
          state.page = attemptedState.page;
          state.category = attemptedState.category;
          state.sort = attemptedState.sort;
          els.sortSelect.value = state.sort;
          syncCategorySelection(state.category);
          void runSearch({ preserveExisting: true, rollback });
        });
      } else {
        els.listError.classList.remove('hidden');
        els.listErrorMsg.textContent = errHeadline;
        els.listErrorSub.textContent = error.message;
        els.errorTokenBtn.classList.toggle('hidden', !needToken);
      }
    }
  }

  function renderTranslationBar(tr) {
    els.listTranslationBar.replaceChildren();
    if (!tr || !tr.effective) {
      els.listTranslationBar.classList.add('hidden');
      return;
    }
    const textWrap = document.createElement('span');
    const sourceTag = tr.method === 'ai' ? 'AI 语义转英文检索：' : '中文需求已转英文检索：';
    textWrap.appendChild(document.createTextNode(sourceTag));
    const code = document.createElement('code');
    code.textContent = tr.effective;
    textWrap.appendChild(code);
    if (tr.reason) {
      textWrap.appendChild(document.createTextNode(`（${tr.reason}）`));
    }
    els.listTranslationBar.appendChild(textWrap);

    const actions = document.createElement('div');
    actions.className = 'translation-actions';

    const rawBtn = document.createElement('button');
    rawBtn.type = 'button';
    rawBtn.className = 'btn btn-ghost xs';
    rawBtn.textContent = '改用原词搜';
    rawBtn.addEventListener('click', () => {
      state.noTranslate = true;
      state.page = 1;
      void runSearch({ preserveExisting: true });
    });
    actions.appendChild(rawBtn);
    if (tr.suggestedCategory && tr.suggestedCategory !== state.category) {
      const category = (state.status?.categories || DEFAULT_CATEGORIES).find(c => c.id === tr.suggestedCategory);
      if (category) actions.append(button('切换到「' + category.label + '」分类', () => {
        state.category = category.id;
        syncCategorySelection(category.id);
        state.page = 1;
        void runSearch({ preserveExisting: true });
      }));
    }

    if (tr.method !== 'ai' && !state.aiStatus?.configured) {
      const cfgBtn = document.createElement('button');
      cfgBtn.type = 'button';
      cfgBtn.className = 'btn btn-secondary xs';
      cfgBtn.textContent = '配置 AI 更精准';
      cfgBtn.addEventListener('click', () => {
        openSettingsDialog();
        els.aiConfigDetails.open = true;
      });
      actions.appendChild(cfgBtn);
    }

    els.listTranslationBar.appendChild(actions);
    els.listTranslationBar.classList.remove('hidden');
  }

  function renderBanner(message, showConfigAction) {
    els.listBanner.replaceChildren();
    if (!message) {
      els.listBanner.classList.add('hidden');
      return;
    }
    const span = document.createElement('span');
    span.textContent = message;
    els.listBanner.appendChild(span);
    if (showConfigAction) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-secondary xs';
      btn.textContent = '配置 Token';
      btn.addEventListener('click', openSettingsDialog);
      els.listBanner.appendChild(btn);
    }
    els.listBanner.classList.remove('hidden');
  }

  function renderResults() {
    const frag = document.createDocumentFragment();
    for (const item of state.items) {
      const row = document.createElement('div');
      row.className = 'repo-row';
      row.role = 'listitem';
      row.tabIndex = 0;
      row.dataset.repo = item.fullName;
      if (state.selectedRepoKey === item.fullName) row.setAttribute('aria-current', 'true');

      const head = document.createElement('div');
      head.className = 'repo-row-head';

      const nameWrap = document.createElement('div');
      nameWrap.className = 'repo-name-wrap';

      const name = document.createElement('span');
      name.className = 'repo-name';
      name.textContent = item.fullName;
      nameWrap.appendChild(name);

      const match = matchInstalledSkill(item.fullName, extractRepoCandidateNames(item));
      if (match) {
        const badge = match.local ? button(match.label, event => {
          event.stopPropagation();
          void openInstalledSkill(match.local);
        }) : document.createElement('span');
        badge.className = 'installed-badge';
        badge.textContent = match.label;
        nameWrap.appendChild(badge);
      }

      const stars = document.createElement('span');
      stars.className = 'repo-stars';
      stars.textContent = `★ ${formatNumber(item.stars)}`;

      head.append(nameWrap, stars);
      row.appendChild(head);

      if (item.description) {
        const desc = document.createElement('p');
        desc.className = 'repo-desc-line';
        desc.textContent = item.description;
        row.appendChild(desc);
      }

      if (item.matchSnippets?.length) {
        const snippetText = formatSnippet(item.matchSnippets[0]);
        if (snippetText) {
          const snippet = document.createElement('p');
          snippet.className = 'repo-snippet';
          snippet.textContent = snippetText;
          snippet.title = item.matchSnippets[0];
          row.appendChild(snippet);
        }
      }

      const foot = document.createElement('div');
      foot.className = 'repo-foot';
      if (item.language) {
        const lang = document.createElement('span');
        lang.textContent = item.language;
        foot.appendChild(lang);
      }
      if (item.license) {
        const lic = document.createElement('span');
        lic.textContent = item.license;
        foot.appendChild(lic);
      }
      if (item.updatedAt) {
        const upd = document.createElement('span');
        upd.textContent = `更新于 ${formatRelativeDate(item.updatedAt)}`;
        foot.appendChild(upd);
      }
      if (foot.childNodes.length) row.appendChild(foot);

      if (item.matchedSkillPaths?.length) {
        const hits = document.createElement('div');
        hits.className = 'skill-hit-list';
        for (const skillPath of item.matchedSkillPaths.slice(0, 3)) {
          const pill = document.createElement('button');
          pill.type = 'button';
          pill.className = 'skill-hit-pill';
          pill.textContent = skillPath;
          pill.title = `直接预览 ${skillPath}`;
          pill.addEventListener('click', event => {
            event.stopPropagation();
            void openRepo(item.owner, item.repo, skillPath);
          });
          hits.appendChild(pill);
        }
        if (item.matchedSkillPaths.length > 3) {
          const more = document.createElement('span');
          more.className = 'file-size';
          more.textContent = `+${item.matchedSkillPaths.length - 3}`;
          hits.appendChild(more);
        }
        row.appendChild(hits);
      }

      const activate = () => void openRepo(item.owner, item.repo, item.matchedSkillPaths?.[0] || '');
      row.addEventListener('click', activate);
      row.addEventListener('keydown', event => {
        if (event.target !== row) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          activate();
        }
      });

      frag.appendChild(row);
    }
    els.results.replaceChildren(frag);
  }

  function renderPagination() {
    const show = state.page > 1 || state.hasMore;
    els.pagination.classList.toggle('hidden', !show);
    if (!show) return;
    els.prevPageBtn.disabled = state.isSearching || state.page <= 1;
    els.nextPageBtn.disabled = state.isSearching || !state.hasMore;
    els.pageInfo.textContent = `第 ${state.page} 页`;
  }

  // ---------- Repo Inspection ----------
  const repoCache = new Map();
  const fileCache = new Map();
  const fileNavStack = [];
  let listScroll = 0;
  let listFocus = '';
  let arrowTimer;
  let cacheGeneration = 0;

  function remember(cache, key, value, max) {
    cache.delete(key);
    cache.set(key, value);
    if (cache.size > max) cache.delete(cache.keys().next().value);
    return value;
  }

  function saveExplore() {
    const { query, category, sort, page, selectedRepoKey } = state;
    try {
      sessionStorage.setItem('skillsearch:explore', JSON.stringify({ query, category, sort, page, selectedRepoKey }));
    } catch { /* Host storage can be disabled. */ }
  }

  function restoreExplore() {
    try {
      const saved = JSON.parse(sessionStorage.getItem('skillsearch:explore'));
      if (!saved || typeof saved.query !== 'string') return;
      state.query = els.searchInput.value = saved.query;
      els.clearBtn.classList.toggle('hidden', !saved.query);
      if (DEFAULT_CATEGORIES.some(c => c.id === saved.category)) state.category = saved.category;
      if ([...els.sortSelect.options].some(o => o.value === saved.sort)) state.sort = els.sortSelect.value = saved.sort;
      if (Number.isSafeInteger(saved.page) && saved.page > 0) state.page = saved.page;
      const key = saved.selectedRepoKey;
      if (typeof key === 'string' && parseDirectRepoInput(key)) state.selectedRepoKey = key;
      else if (typeof key === 'string' && key.startsWith('local:')) state.selectedRepoKey = key;
    } catch { /* Ignore inaccessible or malformed state. */ }
  }

  function enterDetail(key) {
    clearTimeout(arrowTimer);
    if (els.app.dataset.view !== 'detail' || isWideWorkspace()) {
      listScroll = els.paneList.scrollTop;
      listFocus = key.startsWith('local:') ? document.activeElement?.closest('.repo-row')?.dataset.repo || state.selectedRepoKey : key;
    }
    state.fileSeq++;
    fileNavStack.length = 0;
    state.selectedRepoKey = key;
    saveExplore();
  }

  function resetFileViewerState() {
    for (const id of ['toc-details', 'script-signals-bar', 'diff-panel']) visible(id, false);
    updateFileNav();
    state.fileDetail = null;
    state.aiSummarySeq++;
    els.aiSummaryBtn.disabled = false;
    els.fileLoading.classList.add('hidden');
    els.copyFileBtn.disabled = true;
    els.fileGithubLink.classList.add('hidden');
    els.fileGithubLink.removeAttribute('href');
    els.mdModeGroup.classList.add('hidden');
    els.aiSummaryCard.classList.add('hidden');
    els.aiSummaryCard.replaceChildren();
    els.frontmatterCard.classList.add('hidden');
    els.frontmatterCard.replaceChildren();
    els.fileError.classList.add('hidden');
    els.filePreview.replaceChildren();
    els.fileSize.textContent = '';
  }

  async function openInstalledSkill(skill) {
    if (!skill?.skillPath) return;
    const key = `local:${skill.skillPath}`;
    enterDetail(key);
    state.selectedRepoRef = '';
    state.selectedPreferredPath = '';
    state.repoDetail = null;
    state.activeFilePath = '';
    state.skillFilter = '';
    els.skillFilterInput.value = '';
    resetFileViewerState();

    els.app.dataset.view = 'detail';
    els.inspectorMobileRepo.textContent = skill.name || skill.dirName || skill.skillPath;
    for (const row of els.results.querySelectorAll('.repo-row')) {
      row.setAttribute('aria-current', 'false');
    }

    const seq = ++state.repoSeq;
    els.inspectorEmpty.classList.add('hidden');
    els.inspectorError.classList.add('hidden');
    els.inspectorContent.classList.add('hidden');
    els.inspectorLoading.classList.remove('hidden');

    try {
      const params = new URLSearchParams({ skillPath: skill.skillPath });
      if (state.workspaceUris.length) params.set('workspaceUris', JSON.stringify(state.workspaceUris));
      const detail = await apiFetch(`/api/installed/inspect?${params}`);
      if (seq !== state.repoSeq) return;

      state.repoDetail = detail;
      els.inspectorLoading.classList.add('hidden');
      els.inspectorContent.classList.remove('hidden');
      els.inspectorMobileRepo.textContent = detail.fullName;

      renderRepoHeader(detail);
      state.activeSkillIndex = 0;
      state.treeScope = 'repo';
      renderSafetyStrip(detail);
      syncAgentActionButtons(detail);
      renderSkillsSection([]);
      renderTreeScopeButtons();
      renderFileTree();

      const initialFile = detail.initialFile?.path || findFirstFile(detail.tree);
      if (initialFile) {
        if (detail.initialFile && detail.initialFile.path === initialFile) {
          applyLoadedFile(detail.initialFile);
        } else {
          await openFile(initialFile);
        }
        // Always show a concise explanation card when inspecting an installed skill
        if (els.aiSummaryCard.classList.contains('hidden')) {
          void requestAiSummary({ silentToggle: true });
        }
      } else {
        els.filePath.textContent = '空目录';
        resetFileViewerState();
      }
    } catch (error) {
      if (seq !== state.repoSeq) return;
      els.inspectorLoading.classList.add('hidden');
      els.inspectorError.classList.remove('hidden');
      els.inspectorErrorMsg.textContent = error.message || '读取本地已安装 Skill 失败';
    }
  }

  async function openRepo(owner, repo, preferredSkillPath = '', ref = '', kind = '') {
    const key = `${owner}/${repo}`;
    const cacheKey = [key, ref, preferredSkillPath].join('|');
    const cached = repoCache.get(cacheKey);
    const generation = cacheGeneration;
    enterDetail(key);
    state.selectedRepoRef = ref;
    state.selectedPreferredPath = preferredSkillPath;
    state.repoDetail = null;
    state.activeFilePath = '';
    state.skillFilter = '';
    els.skillFilterInput.value = '';
    resetFileViewerState();

    els.app.dataset.view = 'detail';
    els.inspectorMobileRepo.textContent = key;
    for (const row of els.results.querySelectorAll('.repo-row')) {
      row.setAttribute('aria-current', String(row.dataset.repo === key));
    }

    const seq = ++state.repoSeq;
    els.inspectorEmpty.classList.add('hidden');
    els.inspectorError.classList.add('hidden');
    els.inspectorContent.classList.add('hidden');
    els.inspectorLoading.classList.toggle('hidden', !!cached);

    try {
      let detail = cached;
      let tries = 0;
      while (!detail && tries++ < 4) {
        const params = new URLSearchParams({ owner, repo, pinCommit: '1' });
        if (ref) params.set('ref', ref);
        if (preferredSkillPath) params.set('preferredPath', preferredSkillPath);
        try {
          detail = await apiFetch(`/api/repo?${params}`);
        } catch (error) {
          // GitHub URLs do not delimit branch names containing slashes.
          if (seq !== state.repoSeq) return;
          if (!kind || error.status !== 404 || !preferredSkillPath || tries >= 4) throw error;
          const [part, ...rest] = preferredSkillPath.split('/');
          if (!rest.length && kind === 'blob') throw error;
          ref += '/' + part;
          preferredSkillPath = rest.join('/');
        }
        if (seq !== state.repoSeq) return;
      }
      if (generation === cacheGeneration) remember(repoCache, cacheKey, detail, 25);
      if (kind && detail.ref?.startsWith(ref + '/')) {
        const suffix = detail.ref.slice(ref.length + 1);
        if (preferredSkillPath === suffix || preferredSkillPath.startsWith(suffix + '/')) {
          preferredSkillPath = preferredSkillPath.slice(suffix.length + 1);
        }
      }
      state.selectedRepoRef = detail.ref || ref;
      state.selectedPreferredPath = preferredSkillPath;
      state.repoDetail = detail;
      if (detail.rateLimit && state.status) {
        state.status = { ...state.status, rateLimit: detail.rateLimit };
        renderStatusPill(state.status);
      }

      els.inspectorLoading.classList.add('hidden');
      els.inspectorContent.classList.remove('hidden');
      els.inspectorMobileRepo.textContent = detail.fullName;

      renderRepoHeader(detail);

      const skills = detail.skills || [];
      if (kind === 'tree' && preferredSkillPath) {
        const nested = skills.find(s => s.skillFilePath.startsWith(preferredSkillPath + '/'));
        preferredSkillPath = nested?.skillFilePath || '';
      }
      let initialSkillIndex = 0;
      if (preferredSkillPath) {
        const idx = skills.findIndex(s =>
          s.skillFilePath === preferredSkillPath ||
          (s.skillDir && (preferredSkillPath === s.skillDir || preferredSkillPath.startsWith(`${s.skillDir}/`)))
        );
        if (idx >= 0) initialSkillIndex = idx;
      }
      state.activeSkillIndex = initialSkillIndex;
      state.treeScope = skills.length > 0 && skills[initialSkillIndex]?.skillDir ? 'skill' : 'repo';

      renderSafetyStrip(detail);
      syncAgentActionButtons(detail);
      renderSkillsSection(skills);
      recordRecent();
      renderTreeScopeButtons();
      renderFileTree();

      const preferredIsSkillDir = Boolean(
        preferredSkillPath &&
        skills[initialSkillIndex]?.skillDir === preferredSkillPath
      );
      const initialFile =
        (preferredSkillPath && !preferredIsSkillDir ? preferredSkillPath : '') ||
        skills[initialSkillIndex]?.skillFilePath ||
        findFirstFile(detail.tree);

      if (initialFile) {
        if (detail.initialFile && detail.initialFile.path === initialFile) {
          applyLoadedFile(detail.initialFile);
        } else {
          await openFile(initialFile);
        }
      } else {
        els.filePath.textContent = '空仓库';
        resetFileViewerState();
        const p = document.createElement('p');
        p.className = 'state-desc';
        p.textContent = '该仓库当前没有可预览的文件。';
        els.filePreview.appendChild(p);
      }
    } catch (error) {
      if (seq !== state.repoSeq) return;
      els.inspectorLoading.classList.add('hidden');
      els.inspectorError.classList.remove('hidden');
      els.inspectorErrorMsg.textContent = error.message || '加载仓库详情失败';
    }
  }

  function findFirstFile(nodes) {
    if (!Array.isArray(nodes)) return '';
    const readme = nodes.find(n => n.type === 'file' && /^readme\.md$/i.test(n.name));
    if (readme) return readme.path;
    for (const node of nodes) {
      if (node.type === 'file') return node.path;
    }
    for (const node of nodes) {
      if (node.children) {
        const nested = findFirstFile(node.children);
        if (nested) return nested;
      }
    }
    return '';
  }

  function renderRepoHeader(detail) {
    els.repoLink.textContent = detail.fullName;
    if (detail.url) {
      els.repoLink.href = detail.url;
      els.repoLink.style.pointerEvents = '';
    } else {
      els.repoLink.removeAttribute('href');
      els.repoLink.style.pointerEvents = 'none';
    }
    els.repoRef.textContent = detail.shortSha ? `${detail.ref} · @${detail.shortSha}` : detail.ref || detail.defaultBranch || 'main';
    els.repoDesc.textContent = detail.description || (detail.local ? '本地已安装 Skill，下方展示解释摘要与 SKILL.md 正文。' : '该仓库暂无简介。');

    els.repoStats.replaceChildren();
    const stats = detail.local
      ? [detail.skillPath]
      : [
          `★ ${formatNumber(detail.stars)}`,
          `Fork ${formatNumber(detail.forks)}`,
          `${detail.skills?.length || 0} 个 Skill`,
        ];
    if (!detail.local && detail.license) stats.push(detail.license);
    if (!detail.local && detail.updatedAt) stats.push(`更新于 ${formatRelativeDate(detail.updatedAt)}`);
    for (const text of stats) {
      const span = document.createElement('span');
      span.textContent = text;
      els.repoStats.appendChild(span);
    }
  }

  function getActiveSkill(detail = state.repoDetail) {
    if (!detail?.skills?.length) return null;
    return detail.skills[state.activeSkillIndex] || null;
  }

  function currentMatch(detail) {
    const skill = getActiveSkill(detail);
    return !detail.local && matchInstalledSkill(detail.fullName,
      [skill?.frontmatter?.name, skill?.dirName, detail.repo], skill?.skillFilePath);
  }

  function isScript(node) {
    return node.isScript || /\.(sh|bash|zsh|py|[cm]?js|ts|rb|ps1|bat|cmd|pl)$/i.test(node.path) ||
      (/(?:^|\/)scripts\//i.test(node.path) && !/\.(?:md|mdx|txt|json|yaml|yml|toml|lock|csv|svg|png|jpe?g|webp|gif|pdf)$/i.test(node.path));
  }

  function jumpScript(detail, skill, summary) {
    const prefix = skill?.skillDir ? skill.skillDir + '/' : '';
    const fromSummary = (summary?.scriptFiles || []).map(p => prefix + p);
    const fromTree = [];
    function collect(nodes) {
      for (const node of nodes || []) {
        if (node.children) collect(node.children);
        else if (isScript(node)) fromTree.push(node.path);
      }
    }
    collect(skill?.tree || detail.tree);
    const scripts = [...new Set([...fromSummary, ...fromTree])];
    if (!scripts.length) {
      showToast('当前文件清单未包含脚本路径');
      return;
    }
    const currentIdx = scripts.indexOf(state.activeFilePath);
    const nextIdx = currentIdx >= 0 ? (currentIdx + 1) % scripts.length : 0;
    const target = scripts[nextIdx];
    if (scripts.length > 1) showToast(`查看脚本 ${nextIdx + 1}/${scripts.length}：${target}`);
    void openFile(target);
  }

  function renderSafetyStrip(detail) {
    els.repoSafetyStrip.replaceChildren();
    const activeSkill = getActiveSkill(detail);
    const summary = activeSkill?.summary || detail.repoSummary;
    const chips = [];

    if (!activeSkill) {
      chips.push({ text: '未检测到 SKILL.md（仅支持仓库审查）', tone: 'warn' });
    }
    if (detail.apiTreeTruncated && !summary?.hasScripts) {
      chips.push({ text: '当前范围未见脚本 · 文件清单未全量返回', tone: 'warn' });
    }
    if (summary) {
      if (summary.hasScripts) {
        const exts = summary.scriptExts?.length ? ` (${summary.scriptExts.join(' / ')})` : '';
        chips.push({ text: `含 ${summary.scriptCount} 个可执行脚本${exts}`, tone: 'warn', action: () => jumpScript(detail, activeSkill, summary) });
      } else if (activeSkill && !detail.apiTreeTruncated) {
        chips.push({ text: '纯文档 SKILL.md（无脚本）', tone: 'ok' });
      }
      if (summary.hasHooks) {
        chips.push({ text: '含 hooks 配置', tone: 'warn' });
      }
      if (summary.hasReferences) {
        chips.push({ text: '含参考文档', tone: 'info' });
      }
    }

    if (summary && typeof summary.fileCount === 'number') {
      chips.push({ text: `${summary.fileCount} 个文件`, tone: '' });
    }

    const match = currentMatch(detail);
    if (match) chips.push({ text: match.label, tone: match.confirmed ? 'ok' : 'info',
      action: match.local && (() => openInstalledSkill(match.local)) });
    visible('diff-local-btn', detail.local ? !!detail.sourceRepo : !!match?.local && !!activeSkill);
    if ($('diff-local-btn')) $('diff-local-btn').textContent = detail.local ? '对比上游仓库' : '与本地对比';
    visible('install-scope-select', !detail.local && !!activeSkill);
    visible('copy-ref-btn', !detail.local);
    renderBookmark();

    if (!chips.length) {
      els.repoSafetyStrip.classList.add('hidden');
      return;
    }

    for (const chip of chips) {
      const span = chip.action ? button(chip.text, chip.action) : document.createElement('span');
      span.className = `safety-chip${chip.tone ? ` ${chip.tone}` : ''}`;
      span.textContent = chip.text;
      els.repoSafetyStrip.appendChild(span);
    }
    els.repoSafetyStrip.classList.remove('hidden');
  }

  function getAgentMode() {
    if (window.sidecar?.agent?.sendMessage && window.sidecar.conversationId) return 'current';
    if (window.sidecar?.agent?.startConversation) return 'new';
    return 'copy';
  }

  function syncAgentActionButtons(detail) {
    if (detail?.local) {
      els.sendAgentBtn.classList.remove('btn-primary');
      els.sendAgentBtn.classList.add('btn-secondary');
      els.sendAgentBtn.textContent = detail.sourceRepo ? '打开上游仓库' : '在 GitHub 搜同名';
      els.sendAgentBtn.title = '在 GitHub 上搜索该 Skill 的上游仓库';
      els.copyPromptBtn.classList.add('hidden');
      els.copySkillBtn.textContent = '复制本地路径';
      return;
    }

    const hasSkill = Boolean(getActiveSkill(detail)?.skillFilePath);
    const mode = getAgentMode();

    els.sendAgentBtn.classList.toggle('btn-primary', hasSkill);
    els.sendAgentBtn.classList.toggle('btn-secondary', !hasSkill);

    if (hasSkill) {
      if (mode === 'current') els.sendAgentBtn.textContent = '让 Agent 安装';
      else if (mode === 'new') els.sendAgentBtn.textContent = '新对话安装';
      else els.sendAgentBtn.textContent = '复制安装提示';
      els.sendAgentBtn.title = '发送给 Agent 进行安全审查并确认安装位置';
    } else {
      if (mode === 'current') els.sendAgentBtn.textContent = '让 Agent 审查仓库';
      else if (mode === 'new') els.sendAgentBtn.textContent = '新对话审查仓库';
      else els.sendAgentBtn.textContent = '复制审查提示';
      els.sendAgentBtn.title = '该仓库未检测到 SKILL.md，仅可交由 Agent 审查结构';
    }

    els.copyPromptBtn.classList.toggle('hidden', mode === 'copy');
    els.copySkillBtn.textContent = '复制链接';
  }

  let metaSeq = -1;
  let metaProgress = '';
  const needsMeta = skill => !skill.hasFrontmatter && !skill.frontmatterError && !skill.metaFetched;

  async function loadSkillsMeta() {
    const d = state.repoDetail;
    const seq = state.repoSeq;
    if (!d || d.local || metaSeq === seq) return;
    const pending = (d.skills || []).filter(needsMeta).slice(0, 30);
    if (!pending.length) return;
    metaSeq = seq;
    try {
      for (let i = 0; i < pending.length; i += 10) {
        metaProgress = '补全中 ' + i + ' / ' + pending.length;
        renderSkillsSection(d.skills);
        const batch = pending.slice(i, i + 10);
        const paths = batch.map(s => s.skillFilePath);
        const data = await postJson('/api/repo/skills_meta', {
          owner: d.owner, repo: d.repo, ref: d.commitSha || d.ref, paths,
        });
        if (seq !== state.repoSeq) return;
        for (const item of data.skills || data.items || []) {
          const skill = batch.find(s => s.skillFilePath === (item.skillFilePath || item.path));
          if (skill) Object.assign(skill, { frontmatter: item.frontmatter, hasFrontmatter: item.hasFrontmatter,
            frontmatterError: item.frontmatterError || item.error, metaFetched: true });
        }
      }
    } catch (error) {
      if (seq === state.repoSeq) showToast(error.message);
    } finally {
      if (seq === state.repoSeq) {
        metaSeq = -1;
        renderSkillsSection(d.skills);
        renderSafetyStrip(d);
      }
    }
  }

  function renderSkillsSection(skills) {
    els.skillsStrip.replaceChildren();
    if (!skills.length) {
      els.skillsSection.classList.add('hidden');
      return;
    }
    els.skillsSection.classList.remove('hidden');

    const showFilter = skills.length > 4;
    visible('load-all-skills-btn', showFilter);
    if ($('load-all-skills-btn')) $('load-all-skills-btn').disabled = metaSeq === state.repoSeq || !skills.some(needsMeta);
    els.skillsToolbar.classList.toggle('hidden', !showFilter);

    const needle = state.skillFilter.trim().toLowerCase();
    let matchedCount = 0;

    skills.forEach((skill, idx) => {
      const displayName = skill.frontmatter?.name || skill.dirName || '根目录 SKILL.md';
      const searchBlob = `${displayName} ${skill.dirName || ''} ${skill.skillDir || ''} ${skill.frontmatter?.description || ''}`.toLowerCase();
      if (needle && !searchBlob.includes(needle)) return;
      matchedCount++;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'skill-tab';
      btn.setAttribute('aria-pressed', String(idx === state.activeSkillIndex));
      btn.title = skill.frontmatter?.description || skill.skillFilePath;

      const top = document.createElement('div');
      top.className = 'skill-tab-top';

      const name = document.createElement('span');
      name.className = 'skill-tab-name';
      name.textContent = displayName;
      top.appendChild(name);

      const match = matchInstalledSkill(state.repoDetail?.fullName, [skill.frontmatter?.name, skill.dirName], skill?.skillFilePath);
      if (match) {
        const badge = document.createElement('span');
        badge.className = 'installed-badge';
        badge.textContent = match.confirmed ? match.label : '本地同名';
        top.appendChild(badge);
      }

      const path = document.createElement('span');
      path.className = 'skill-tab-path';
      path.textContent = skill.skillDir ? `${skill.skillDir}/` : '/';

      btn.append(top, path);
      btn.addEventListener('click', () => {
        state.activeSkillIndex = idx;
        fileNavStack.length = 0;
        recordRecent();
        if (skill.skillDir) state.treeScope = 'skill';
        renderSafetyStrip(state.repoDetail);
        syncAgentActionButtons(state.repoDetail);
        renderSkillsSection(skills);
        renderTreeScopeButtons();
        renderFileTree();
        void openFile(skill.skillFilePath);
      });
      els.skillsStrip.appendChild(btn);
    });

    if (showFilter) {
      els.skillsCount.textContent = metaSeq === state.repoSeq ? metaProgress : needle
        ? `匹配 ${matchedCount} / ${skills.length}`
        : `共 ${skills.length} 个 Skill`;
    }

    if (matchedCount === 0) {
      const empty = document.createElement('span');
      empty.className = 'file-size';
      empty.textContent = `未找到匹配“${state.skillFilter}”的 Skill`;
      els.skillsStrip.appendChild(empty);
    }
  }

  function renderTreeScopeButtons() {
    const activeSkill = getActiveSkill();
    const hasScopedSkill = Boolean(activeSkill?.skillDir);
    els.treeScopeGroup.classList.toggle('hidden', !hasScopedSkill);
    els.scopeSkillBtn.classList.toggle('active', state.treeScope === 'skill');
    els.scopeRepoBtn.classList.toggle('active', state.treeScope === 'repo');
  }

  function renderFileTree() {
    const detail = state.repoDetail;
    if (!detail) return;
    const activeSkill = getActiveSkill(detail);
    const useSkillTree = state.treeScope === 'skill' && activeSkill?.skillDir;
    const nodes = useSkillTree ? activeSkill.tree : detail.tree;

    if (detail.apiTreeTruncated || (!useSkillTree && detail.displayTreeTruncated)) {
      els.treeNote.textContent = detail.apiTreeTruncated ? '文件清单未全量返回' : '仅展示前 600 项（全部文件已纳入结构检查）';
      els.treeNote.classList.remove('hidden');
    } else if (!detail.skills?.length) {
      els.treeNote.textContent = '该仓库根目录及子目录中未检测到 SKILL.md，可浏览全部文件确认结构。';
      els.treeNote.classList.remove('hidden');
    } else {
      els.treeNote.classList.add('hidden');
    }

    const frag = document.createDocumentFragment();
    if (!nodes?.length) {
      const empty = document.createElement('p');
      empty.className = 'tree-note';
      empty.textContent = '目录为空';
      frag.appendChild(empty);
    } else {
      appendTreeNodes(frag, nodes, 0);
    }
    els.fileTree.replaceChildren(frag);
  }

  function appendTreeNodes(parent, nodes, depth) {
    for (const node of nodes) {
      if (node.type === 'dir') {
        const details = document.createElement('details');
        if (depth < 1 || (state.activeFilePath && state.activeFilePath.startsWith(`${node.path}/`))) {
          details.open = true;
        }
        const summary = document.createElement('summary');
        summary.className = 'tree-dir-label';
        const chev = document.createElement('span');
        chev.className = 'tree-chevron';
        chev.textContent = '▸';
        const label = document.createElement('span');
        label.textContent = `${node.name}/`;
        summary.append(chev, label);
        details.appendChild(summary);

        const children = document.createElement('div');
        children.className = 'tree-children';
        appendTreeNodes(children, node.children || [], depth + 1);
        details.appendChild(children);
        parent.appendChild(details);
      } else {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.role = 'treeitem';
        btn.className = 'tree-node';
        if (isScript(node)) btn.classList.add('script-file');
        if (node.isSkillFile) btn.classList.add('skill-file');
        if (node.path === state.activeFilePath) btn.classList.add('active');
        btn.dataset.path = node.path;
        btn.textContent = node.name;
        btn.title = node.path;
        btn.addEventListener('click', () => void openFile(node.path));
        parent.appendChild(btn);
      }
    }
  }

  // ---------- File Preview ----------
  function applyLoadedFile(file) {
    state.activeFilePath = file.path;
    state.fileDetail = file;
    updateFileNav();
    renderSignals(file);
    els.filePath.textContent = file.path;
    els.fileLoading.classList.add('hidden');
    els.fileError.classList.add('hidden');
    els.fileSize.textContent = formatBytes(file.size);

    for (const node of els.fileTree.querySelectorAll('.tree-node')) {
      node.classList.toggle('active', node.dataset.path === file.path);
    }

    if (file.htmlUrl) {
      els.fileGithubLink.href = file.htmlUrl;
      els.fileGithubLink.classList.remove('hidden');
    } else {
      els.fileGithubLink.classList.add('hidden');
      els.fileGithubLink.removeAttribute('href');
    }

    // Backfill frontmatter for skills beyond initial pre-read batch
    const activeSkill = getActiveSkill();
    if (activeSkill && activeSkill.skillFilePath === file.path && file.hasFrontmatter && !activeSkill.hasFrontmatter) {
      activeSkill.frontmatter = file.frontmatter || {};
      activeSkill.hasFrontmatter = true;
      renderSafetyStrip(state.repoDetail);
      renderSkillsSection(state.repoDetail.skills || []);
    }

    const isMd = /\.mdx?$/i.test(file.path) && !file.isBinary && !file.tooLarge;
    els.mdModeGroup.classList.toggle('hidden', !isMd);
    els.copyFileBtn.disabled = !file.content;

    renderFileBody(file, isMd);

    if (state.aiStatus?.autoSummary && isMd && /(?:^|\/)skill\.md$/i.test(file.path) && file.content) {
      void requestAiSummary({ silentToggle: true });
    }
  }

  function skillPath() {
    return getActiveSkill()?.skillFilePath || (state.repoDetail?.local ? 'SKILL.md' : '');
  }

  function updateFileNav() {
    visible('file-back-btn', fileNavStack.length > 0);
    visible('back-skill-btn', !!skillPath() && state.activeFilePath !== skillPath());
  }

  function renderToc(toc) {
    visible('toc-details', toc.length >= 4);
    if ($('toc-details')) $('toc-details').open = false;
    $('toc-list')?.replaceChildren(...toc.map(({ id, level, text }) => {
      const link = button(text, () => {
        if ($('toc-details')) $('toc-details').open = false;
        $(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 'btn btn-ghost xs');
      link.style.paddingInlineStart = level * 10 + 'px';
      return link;
    }));
  }

  async function openFile(filePath, back = null) {
    const detail = state.repoDetail;
    if (!detail || !filePath) return;

    const targetRepoKey = detail.local ? `local:${detail.skillPath}` : `${detail.owner}/${detail.repo}`;
    if (!back && state.fileDetail && state.activeFilePath !== filePath) {
      fileNavStack.push({ path: state.activeFilePath, scrollTop: els.filePreview.scrollTop });
      if (fileNavStack.length > 20) fileNavStack.shift();
    }
    const ref = detail.commitSha || detail.ref || '';
    const key = [targetRepoKey, ref, filePath].join('|');
    const generation = cacheGeneration;
    state.activeFilePath = filePath;
    for (const node of els.fileTree.querySelectorAll('.tree-node')) {
      node.classList.toggle('active', node.dataset.path === filePath);
    }

    const seq = ++state.fileSeq;
    els.filePath.textContent = filePath;
    resetFileViewerState();
    const cached = fileCache.get(key) || (detail.initialFile?.path === filePath ? detail.initialFile : null);
    els.fileLoading.classList.toggle('hidden', !!cached);

    const isStale = () =>
      seq !== state.fileSeq ||
      state.selectedRepoKey !== targetRepoKey ||
      state.activeFilePath !== filePath;

    try {
      let file = cached;
      if (!file && detail.local) {
        const params = new URLSearchParams({ skillPath: detail.skillPath, path: filePath });
        if (state.workspaceUris.length) params.set('workspaceUris', JSON.stringify(state.workspaceUris));
        file = await apiFetch(`/api/installed/file?${params}`);
      } else if (!file) {
        const params = new URLSearchParams({
          owner: detail.owner,
          repo: detail.repo,
          path: filePath,
          ref,
        });
        file = await apiFetch(`/api/file?${params}`);
      }
      if (isStale()) return;

      if (file.rateLimit && state.status) {
        state.status = { ...state.status, rateLimit: file.rateLimit };
        renderStatusPill(state.status);
      }

      if (generation === cacheGeneration) remember(fileCache, key, file, 60);
      applyLoadedFile(file);
      els.filePreview.scrollTop = back?.scrollTop || 0;
    } catch (error) {
      if (isStale()) return;
      els.fileLoading.classList.add('hidden');
      els.fileError.classList.remove('hidden');
      els.fileErrorMsg.textContent = error.message || '读取文件失败';
    }
  }

  function renderFileBody(file, isMd) {
    visible('toc-details', false);
    els.frontmatterCard.replaceChildren();
    els.filePreview.replaceChildren();

    if (file.tooLarge) {
      els.frontmatterCard.classList.add('hidden');
      const box = document.createElement('div');
      box.className = 'state-box compact';
      const title = document.createElement('p');
      title.className = 'state-title';
      title.textContent = `文件体积较大（${formatBytes(file.size)}），已跳过内联预览`;
      const desc = document.createElement('p');
      desc.className = 'state-desc';
      desc.textContent = '可点击右上角「GitHub」链接查看完整内容。';
      box.append(title, desc);
      els.filePreview.appendChild(box);
      return;
    }

    if (file.isBinary) {
      els.frontmatterCard.classList.add('hidden');
      const box = document.createElement('div');
      box.className = 'state-box compact';
      const title = document.createElement('p');
      title.className = 'state-title';
      title.textContent = '二进制文件不支持文本预览';
      box.appendChild(title);
      els.filePreview.appendChild(box);
      return;
    }

    if (isMd && file.hasFrontmatter && Object.keys(file.frontmatter || {}).length) {
      for (const [key, val] of Object.entries(file.frontmatter)) {
        const row = document.createElement('div');
        row.className = 'fm-row';
        const k = document.createElement('span');
        k.className = 'fm-key';
        k.textContent = key;
        const v = document.createElement('span');
        v.className = 'fm-val';
        v.textContent = Array.isArray(val) ? val.join(', ') : String(val);
        row.append(k, v);
        els.frontmatterCard.appendChild(row);
      }
      els.frontmatterCard.classList.remove('hidden');
    } else {
      els.frontmatterCard.classList.add('hidden');
    }

    if (isMd && state.mdMode === 'rendered') {
      const container = document.createElement('div');
      container.className = 'md-view';
      const mdText = file.hasFrontmatter ? file.body : file.content;
      const toc = [];
      container.appendChild(renderMarkdownToFragment(mdText, {
        owner: state.repoDetail?.owner,
        repo: state.repoDetail?.repo,
        ref: state.repoDetail?.commitSha || state.repoDetail?.ref,
        local: state.repoDetail?.local,
        currentPath: file.path,
        onInternalLink: path => openFile(path),
        toc,
      }));
      renderToc(toc);
      els.filePreview.appendChild(container);
    } else {
      renderRawCode(file.content || '');
    }
  }

  function renderRawCode(content) {
    const wrap = document.createElement('div');
    wrap.className = 'code-view';
    const table = document.createElement('table');
    table.className = 'code-table';
    const tbody = document.createElement('tbody');
    const lines = content.replace(/\r\n?/g, '\n').split('\n');
    lines.forEach((line, index) => {
      const tr = document.createElement('tr');
      const tdLn = document.createElement('td');
      tdLn.className = 'code-ln';
      tdLn.textContent = String(index + 1);
      const tdCode = document.createElement('td');
      tdCode.className = 'code-line';
      tdCode.textContent = line;
      tr.append(tdLn, tdCode);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    els.filePreview.appendChild(wrap);
  }

  // ---------- Agent Handoff (strict SKILL.md guard + startConversation support) ----------
  function buildAgentPrompt() {
    const detail = state.repoDetail;
    if (!detail) return { prompt: '', title: '', hasSkill: false };
    const activeSkill = getActiveSkill(detail);
    const branch = detail.commitSha || detail.ref || detail.defaultBranch || 'main';

    if (!activeSkill?.skillFilePath) {
      const lines = [
        '请帮我审查这个 GitHub 仓库（SkillSearch 未在其中自动检测到标准的 SKILL.md）：',
        `- 仓库：https://github.com/${detail.fullName} (版本: ${branch})`,
      ];
      if (detail.apiTreeTruncated) lines.push('文件清单未全量返回，请检查剩余文件。');
      if (state.activeFilePath) {
        lines.push(`- 当前查看文件：${state.activeFilePath}`);
      }
      if (state.workspaceUris.length) {
        lines.push(`- 当前工作区：${state.workspaceUris[0]}`);
      }
      lines.push('请先检查该仓库是否包含可复用的 Skill/规则/脚本以及安全风险，不要直接将其作为标准 Skill 安装。');
      return {
        prompt: lines.join('\n'),
        title: `审查仓库 ${detail.fullName}`,
        hasSkill: false,
      };
    }

    const skillPath = activeSkill.skillFilePath;
    const skillDir = activeSkill.skillDir || '';
    const skillName = activeSkill.frontmatter?.name || activeSkill.dirName || detail.repo;
    const lines = [
      '请帮我审查并安装这个 GitHub Skill：',
      `- 仓库：https://github.com/${detail.fullName} (版本: ${branch})`,
      `- Skill 名称：${skillName}`,
      `- Skill 路径：${skillPath}${skillDir ? `（目录：${skillDir}/）` : '（仓库根目录）'}`,
    ];
    if (activeSkill.summary?.hasScripts) {
      lines.push(`- 结构提示：包含 ${activeSkill.summary.scriptCount} 个可执行脚本，请重点审查脚本安全性。`);
    }
    if (state.workspaceUris.length) {
      lines.push(`- 当前工作区：${state.workspaceUris[0]}`);
    }
    const hostName = String(window.sidecar?.hostName || '').toLowerCase();
    const globalPathHint = hostName.includes('codex')
      ? '~/.codex/skills/'
      : hostName.includes('claude')
        ? '~/.claude/skills/'
        : '~/.gemini/config/skills/';
    const scopes = {
      ask: '先询问我安装到全局还是当前项目。',
      global: '安装到当前宿主全局目录 ' + globalPathHint,
      workspace: '安装到当前项目 .agents/skills/',
      all: '分别安装到 Antigravity ~/.gemini/config/skills/、Codex ~/.codex/skills/ 和 Claude ~/.claude/skills/',
    };
    if (detail.apiTreeTruncated) lines.push('文件清单未全量返回，请检查剩余文件。');
    lines.push('审查与安装须使用上述同一版本，发现风险请先告知我。', scopes[$('install-scope-select')?.value] || scopes.ask,
      '安装后在每个 Skill 目录写入 .skillsearch-source.json，记录 sourceRepo、skillFilePath、ref 和 commitSha。');
    return {
      prompt: lines.join('\n'),
      title: `安装 Skill: ${skillName}`,
      hasSkill: true,
    };
  }

  function buildReviewOnlyPrompt() {
    const d = state.repoDetail;
    if (!d) return '';
    const target = d.local ? d.skillPath : d.fullName + '@' + (d.commitSha || d.ref);
    return ['仅审查，禁止安装、执行脚本或修改文件。请说明用途、依赖、风险和适用性。',
      target, getActiveSkill()?.skillFilePath || state.activeFilePath,
      d.apiTreeTruncated ? '文件清单未全量返回，请检查剩余文件。' : ''].join('\n');
  }

  async function dispatchToAgent({ prompt, title, button, toastCurrent, toastNew, toastFallback, toastCopy }) {
    if (!prompt) return;
    const mode = getAgentMode();
    if (button && mode !== 'copy') button.disabled = true;
    try {
      if (mode === 'current') {
        try {
          await window.sidecar.agent.sendMessage(prompt);
          showToast(toastCurrent);
          return;
        } catch {
          if (window.sidecar?.agent?.startConversation) {
            try {
              await window.sidecar.agent.startConversation(prompt, title);
              showToast(toastNew);
              return;
            } catch {
              // Fall through to clipboard
            }
          }
          await copyText(prompt, toastFallback);
          return;
        }
      }
      if (mode === 'new') {
        try {
          await window.sidecar.agent.startConversation(prompt, title);
          showToast(toastNew);
          return;
        } catch {
          await copyText(prompt, toastFallback);
          return;
        }
      }
      await copyText(prompt, toastCopy);
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function sendToAgent() {
    if (state.repoDetail?.local) {
      if (state.repoDetail.sourceRepo) {
        const source = upstream(state.repoDetail);
        if (source) await openRepo(source.owner, source.repo, source.path, source.ref);
        else showToast('上游仓库信息不完整');
        return;
      }
      triggerQuickSearch(state.repoDetail.repo || state.repoDetail.fullName);
      return;
    }
    const { prompt, title, hasSkill } = buildAgentPrompt();
    await dispatchToAgent({
      prompt,
      title,
      button: els.sendAgentBtn,
      toastCurrent: hasSkill ? '已发送到当前对话，请查看 Agent 回复' : '已发送审查请求到当前对话',
      toastNew: hasSkill ? '已新建对话交由 Agent 审查并安装' : '已新建对话交由 Agent 审查仓库',
      toastFallback: '无法直连对话，已复制提示词',
      toastCopy: hasSkill ? '已复制给 Agent 的安装提示词' : '已复制给 Agent 的审查提示词',
    });
  }

  // ---------- On-Demand AI Brief Summary ----------
  function buildSummaryHandoffPrompt() {
    const detail = state.repoDetail;
    if (!detail) return '';
    const activeSkill = getActiveSkill(detail);
    const targetPath = state.fileDetail?.path || activeSkill?.skillFilePath || state.activeFilePath || 'SKILL.md';
    const locationLine = detail.local
      ? `- 本地路径：${detail.skillPath}/${targetPath}`
      : `- 仓库：https://github.com/${detail.fullName} (版本: ${detail.commitSha || detail.ref || detail.defaultBranch || 'main'})\n- 文件：${targetPath}`;
    return [
      `请用简洁中文为我介绍一下这个 Skill（3–5 句话即可，不要安装）：`,
      locationLine,
      '请说明：1) 它的核心能力；2) 最适合在什么场景下使用；3) 是否包含脚本或需要注意的依赖/安全点。',
    ].join('\n');
  }

  async function askAgentForSummary() {
    await dispatchToAgent({
      prompt: buildSummaryHandoffPrompt(),
      title: `解读 ${state.repoDetail?.fullName || 'Skill'}`,
      toastCurrent: '已请当前对话 Agent 生成中文简介',
      toastNew: '已在新对话中请 Agent 生成中文简介',
      toastFallback: '已复制中文解读提示词',
      toastCopy: '已复制中文解读提示词',
    });
  }

  function renderAiSummaryCard(data) {
    els.aiSummaryCard.replaceChildren();
    const head = document.createElement('div');
    head.className = 'ai-summary-head';

    const badge = document.createElement('span');
    badge.className = 'ai-summary-badge';
    badge.textContent = data.mode === 'ai'
      ? `AI 中文简介 · ${data.model || 'LLM'}${data.cached ? ' (缓存)' : ''}`
      : '本地结构速览（未配置面板内 AI）';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn btn-ghost xs';
    closeBtn.textContent = '收起';
    closeBtn.addEventListener('click', () => els.aiSummaryCard.classList.add('hidden'));

    head.append(badge, closeBtn);
    els.aiSummaryCard.appendChild(head);

    if (data.aiError) {
      const warn = document.createElement('p');
      warn.className = 'ai-summary-warn';
      warn.textContent = `AI 调用失败（${data.aiError}），已回退为本地速览。`;
      els.aiSummaryCard.appendChild(warn);
    }

    if (data.headline) {
      const headline = document.createElement('p');
      headline.className = 'ai-summary-headline';
      headline.textContent = data.headline;
      els.aiSummaryCard.appendChild(headline);
    }

    if (Array.isArray(data.bullets) && data.bullets.length) {
      const ul = document.createElement('ul');
      ul.className = 'ai-summary-bullets';
      for (const item of data.bullets) {
        const li = document.createElement('li');
        li.textContent = item;
        ul.appendChild(li);
      }
      els.aiSummaryCard.appendChild(ul);
    }

    const meta = document.createElement('div');
    meta.className = 'ai-summary-meta';
    if (data.bestFor) {
      const row = document.createElement('div');
      row.textContent = `适用场景：${data.bestFor}`;
      meta.appendChild(row);
    }
    if (data.caution) {
      const row = document.createElement('div');
      row.textContent = `注意：${data.caution}`;
      meta.appendChild(row);
    }
    if (meta.childNodes.length) els.aiSummaryCard.appendChild(meta);

    if (data.mode !== 'ai') {
      const actions = document.createElement('div');
      actions.className = 'ai-summary-actions';

      const agentBtn = document.createElement('button');
      agentBtn.type = 'button';
      agentBtn.className = 'btn btn-secondary xs';
      agentBtn.textContent = getAgentMode() === 'copy' ? '复制解读提示词' : '让 Agent 做中文解读';
      agentBtn.addEventListener('click', () => void askAgentForSummary());

      const cfgBtn = document.createElement('button');
      cfgBtn.type = 'button';
      cfgBtn.className = 'btn btn-ghost xs';
      cfgBtn.textContent = '配置面板内 AI';
      cfgBtn.addEventListener('click', () => {
        openSettingsDialog();
        els.aiConfigDetails.open = true;
      });

      actions.append(agentBtn, cfgBtn);
      els.aiSummaryCard.appendChild(actions);
    }

    els.aiSummaryCard.classList.remove('hidden');
  }

  async function requestAiSummary({ silentToggle = false } = {}) {
    const detail = state.repoDetail;
    if (!detail) return;
    if (!silentToggle && !els.aiSummaryCard.classList.contains('hidden') && els.aiSummaryCard.dataset.path === state.activeFilePath) {
      els.aiSummaryCard.classList.add('hidden');
      return;
    }

    const seq = ++state.aiSummarySeq;
    const activeSkill = getActiveSkill(detail);
    const targetPath = state.fileDetail?.path || activeSkill?.skillFilePath || state.activeFilePath || 'SKILL.md';

    els.aiSummaryBtn.disabled = true;
    els.aiSummaryCard.dataset.path = targetPath;
    els.aiSummaryCard.replaceChildren();
    const loading = document.createElement('div');
    loading.className = 'ai-summary-meta';
    loading.textContent = state.aiStatus?.configured ? '正在调用 AI 生成简短中文介绍…' : '正在提取结构速览…';
    els.aiSummaryCard.appendChild(loading);
    els.aiSummaryCard.classList.remove('hidden');

    try {
      const res = await postJson('/api/ai/summarize', {
        local: Boolean(detail.local),
        owner: detail.owner,
        repo: detail.repo,
        ref: detail.commitSha || detail.ref || detail.defaultBranch || '',
        path: targetPath,
        skillName: activeSkill?.frontmatter?.name || activeSkill?.dirName || detail.repo,
        description: detail.description || '',
        frontmatter: state.fileDetail?.frontmatter || activeSkill?.frontmatter || {},
        content: String(state.fileDetail?.content || '').slice(0, 8000),
        summary: activeSkill?.summary || detail.repoSummary || null,
      });
      if (seq !== state.aiSummarySeq) return;
      renderAiSummaryCard(res);
    } catch (error) {
      if (seq !== state.aiSummarySeq) return;
      els.aiSummaryCard.replaceChildren();
      const err = document.createElement('p');
      err.className = 'ai-summary-warn';
      err.textContent = `简介生成失败：${error.message}`;
      els.aiSummaryCard.appendChild(err);
    } finally {
      if (seq === state.aiSummarySeq) els.aiSummaryBtn.disabled = false;
    }
  }

  const AI_PLACEHOLDERS = {
    openai: ['https://api.openai.com/v1（或 http://127.0.0.1:11434/v1）', 'gpt-4o-mini'],
    gemini: ['https://generativelanguage.googleapis.com/v1beta', 'gemini-2.5-flash'],
    anthropic: ['https://api.anthropic.com/v1', 'claude-3-5-haiku-latest'],
  };

  function applyAiPlaceholders(provider) {
    const [urlPh, modelPh] = AI_PLACEHOLDERS[provider] || AI_PLACEHOLDERS.openai;
    els.aiBaseUrlInput.placeholder = urlPh;
    els.aiModelInput.placeholder = modelPh;
  }

  function setFeedback(el, msg, isOk = false) {
    el.textContent = msg;
    el.classList.toggle('ok', isOk);
    el.classList.remove('hidden');
  }

  function renderAiConfigUi(info) {
    if (!info) return;
    state.aiStatus = info;
    els.aiConfigBadge.textContent = info.configured ? `${info.provider} · 已启用` : '内置词库';
    els.aiProviderSelect.value = info.provider || 'openai';
    applyAiPlaceholders(info.provider);
    if (document.activeElement !== els.aiBaseUrlInput) els.aiBaseUrlInput.value = info.baseUrl || '';
    if (document.activeElement !== els.aiModelInput) els.aiModelInput.value = info.model || '';
    els.aiAutoSummaryCheck.checked = Boolean(info.autoSummary);
    els.aiStatusText.textContent = info.configured
      ? `已启用面板内 AI（${info.provider} / ${info.model}${info.maskedKey ? ` · ${info.maskedKey}` : ' · 本机免密'}）：支持中文需求语义转英文检索与按需中文简介。`
      : '未配置面板内 AI 接口：中文搜索会自动通过内置双语词库匹配纯英文 Skill；点击「AI 简介」可看本地结构速览或交给当前 Agent 中文解读。';
  }

  async function saveAiConfig({ clearKey = false } = {}) {
    els.aiFeedback.classList.add('hidden');
    els.saveAiConfigBtn.disabled = true;
    els.clearAiKeyBtn.disabled = true;
    try {
      const next = await postJson('/api/ai/config', {
        provider: els.aiProviderSelect.value,
        baseUrl: els.aiBaseUrlInput.value.trim(),
        model: els.aiModelInput.value.trim(),
        apiKey: clearKey ? '' : els.aiKeyInput.value.trim(),
        clearKey,
        autoSummary: els.aiAutoSummaryCheck.checked,
      });
      els.aiKeyInput.value = '';
      renderAiConfigUi(next);
      setFeedback(els.aiFeedback, clearKey ? '已清除 AI Key。' : 'AI 配置已保存。', true);
    } catch (error) {
      setFeedback(els.aiFeedback, error.message || '保存 AI 配置失败', false);
    } finally {
      els.saveAiConfigBtn.disabled = false;
      els.clearAiKeyBtn.disabled = false;
    }
  }

  // ---------- Settings Modal (<dialog closedby="any"> + fallback) ----------
  function openSettingsDialog() {
    els.tokenInput.value = '';
    els.aiKeyInput.value = '';
    els.tokenFeedback.classList.add('hidden');
    els.aiFeedback.classList.add('hidden');
    els.updateFeedback.classList.add('hidden');
    renderAuthDetails();
    renderAiConfigUi(state.aiStatus);
    renderUpdateUi(state.updateInfo);
    els.settingsDialog.showModal();
  }

  function renderUpdateUi(info) {
    if (!info) return;
    state.updateInfo = info;
    els.updateVersionBadge.textContent = `v${info.currentVersion || '0.1.0'}`;
    if (document.activeElement !== els.updateRepoInput) {
      els.updateRepoInput.value = info.updateRepo || '';
    }
    els.autoUpdateCheck.checked = info.autoCheckUpdates !== false;

    const showPill = Boolean(info.updateAvailable && info.latestVersion && !info.restartRequired);
    els.updatePillBtn.classList.toggle('hidden', !showPill);
    if (showPill) {
      els.updatePillLabel.textContent = `更新 v${info.latestVersion}`;
    }

    if (info.restartRequired) {
      els.updateStatusText.textContent = `已安装 v${info.installedVersion || info.latestVersion}，请重新启用插件或重启客户端以生效。`;
    } else if (info.status === 'available' && info.latestVersion) {
      els.updateStatusText.textContent = `发现新版本 v${info.latestVersion}（当前 v${info.currentVersion}）${info.installMode === 'git' ? ' · 当前为 Git 开发仓库，请使用 git pull 更新' : info.installMode === 'symlink' ? ' · 当前为开发软链接模式，请使用 git pull 更新' : ''}`;
    } else if (info.status === 'up-to-date') {
      els.updateStatusText.textContent = `已是最新版本（v${info.currentVersion}）`;
    } else if (info.status === 'no-release') {
      els.updateStatusText.textContent = `仓库 ${info.updateRepo} 暂未发布 GitHub Release`;
    } else if (info.status === 'unconfigured') {
      els.updateStatusText.textContent = '尚未配置更新源 GitHub 仓库（填写下方仓库地址即可启用自动检查与一键更新）';
    } else if (info.status === 'error') {
      els.updateStatusText.textContent = `检查更新失败：${info.error || '请稍后重试'}`;
    } else {
      els.updateStatusText.textContent = `当前版本 v${info.currentVersion || '0.1.0'}`;
    }

    if (info.releaseUrl) {
      els.updateReleaseLink.href = info.releaseUrl;
      els.updateReleaseLink.classList.remove('hidden');
    } else {
      els.updateReleaseLink.classList.add('hidden');
      els.updateReleaseLink.removeAttribute('href');
    }

    const notes = String(info.releaseNotes || '').trim();
    if (notes && info.updateAvailable) {
      els.updateNotesBox.textContent = notes;
      els.updateNotesBox.classList.remove('hidden');
    } else {
      els.updateNotesBox.classList.add('hidden');
    }

    const canOneClick = Boolean(info.updateAvailable && !info.restartRequired && !['git', 'symlink'].includes(info.installMode));
    els.installUpdateBtn.classList.toggle('hidden', !canOneClick);
    if (canOneClick) {
      els.installUpdateBtn.textContent = `一键更新到 v${info.latestVersion}`;
    }
  }

  function saveUpdateSource(updateRepo) {
    return postJson('/api/update/config', {
      updateRepo,
      autoCheckUpdates: els.autoUpdateCheck.checked,
    });
  }

  async function loadUpdateStatus() {
    try {
      const info = await apiFetch('/api/update/status?check=1');
      renderUpdateUi(info);
    } catch {
      // Optional enhancement.
    }
  }

  async function checkUpdates() {
    els.updateFeedback.classList.add('hidden');
    els.checkUpdateBtn.disabled = true;
    els.checkUpdateBtn.textContent = '检查中…';
    try {
      const repoInput = els.updateRepoInput.value.trim();
      if (repoInput !== (state.updateInfo?.updateRepo || '')) {
        renderUpdateUi(await saveUpdateSource(repoInput));
      }
      const info = await postJson('/api/update/check', { repo: repoInput || undefined });
      renderUpdateUi(info);
      if (info.updateAvailable) {
        setFeedback(els.updateFeedback, `发现新版本 v${info.latestVersion}，可点击「一键更新」安装。`, true);
      } else if (info.status === 'up-to-date') {
        setFeedback(els.updateFeedback, '当前已是最新版本。', true);
      } else if (info.error) {
        setFeedback(els.updateFeedback, info.error, false);
      }
    } catch (error) {
      setFeedback(els.updateFeedback, error.message || '检查更新失败', false);
    } finally {
      els.checkUpdateBtn.disabled = false;
      els.checkUpdateBtn.textContent = '检查更新';
    }
  }

  async function saveUpdateConfig() {
    els.updateFeedback.classList.add('hidden');
    els.saveUpdateConfigBtn.disabled = true;
    try {
      renderUpdateUi(await saveUpdateSource(els.updateRepoInput.value.trim()));
      setFeedback(els.updateFeedback, '更新配置已保存。', true);
    } catch (error) {
      setFeedback(els.updateFeedback, error.message || '保存更新配置失败', false);
    } finally {
      els.saveUpdateConfigBtn.disabled = false;
    }
  }

  async function installUpdate() {
    els.updateFeedback.classList.add('hidden');
    els.installUpdateBtn.disabled = true;
    els.checkUpdateBtn.disabled = true;
    els.installUpdateBtn.textContent = '正在下载并安装…';
    try {
      const info = await postJson('/api/update/install', {
        expectedVersion: state.updateInfo?.latestVersion || undefined,
        repo: els.updateRepoInput.value.trim() || undefined,
      });
      renderUpdateUi(info);
      setFeedback(els.updateFeedback, `已更新到 v${info.installedVersion || info.latestVersion}，请重新启用插件或重启客户端生效。`, true);
      showToast(`已更新到 v${info.installedVersion || info.latestVersion}，重启插件生效`);
    } catch (error) {
      setFeedback(els.updateFeedback, error.message || '更新安装失败', false);
    } finally {
      els.installUpdateBtn.disabled = false;
      els.checkUpdateBtn.disabled = false;
      if (state.updateInfo?.latestVersion) {
        els.installUpdateBtn.textContent = `一键更新到 v${state.updateInfo.latestVersion}`;
      }
    }
  }

  function renderAuthDetails() {
    els.authDetails.replaceChildren();
    const auth = state.status?.auth;
    const rl = state.status?.rateLimit;
    const rows = [
      `当前认证来源：${sourceLabel(auth?.source)}`,
      auth?.login ? `登录账号：@${auth.login}` : '登录账号：未验证 / 匿名',
      auth?.masked ? `当前凭证：${auth.masked}` : '当前凭证：无',
      rl?.remaining != null && rl?.limit != null
        ? `API 剩余配额：${rl.remaining} / ${rl.limit}${rl.resetAt ? `（${formatResetTime(rl.resetAt)} 重置）` : ''}`
        : 'API 剩余配额：发起搜索后自动显示',
    ];
    for (const text of rows) {
      const div = document.createElement('div');
      div.textContent = text;
      els.authDetails.appendChild(div);
    }
  }

  if (!('closedBy' in HTMLDialogElement.prototype)) {
    els.settingsDialog.addEventListener('click', event => {
      if (event.target !== els.settingsDialog) return;
      const rect = els.settingsDialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) els.settingsDialog.close();
    });
  }

  async function saveToken(rawToken) {
    els.tokenFeedback.classList.add('hidden');
    els.saveTokenBtn.disabled = true;
    els.clearTokenBtn.disabled = true;
    try {
      const nextStatus = await postJson('/api/settings', { token: rawToken });
      state.status = { ...state.status, ...nextStatus };
      renderStatusPill(state.status);
      renderAuthDetails();
      els.settingsDialog.close();
      showToast(rawToken.trim() ? 'GitHub Token 已验证并保存' : '已清除手动 Token');
      void runSearch({ preserveExisting: true });
    } catch (error) {
      setFeedback(els.tokenFeedback, error.message || '保存 Token 失败', false);
    } finally {
      els.saveTokenBtn.disabled = false;
      els.clearTokenBtn.disabled = false;
    }
  }

  const library = { bookmarks: [], recent: [] };
  let libraryTab = 'bookmarks';
  let librarySeq = 0;

  function remoteEntry() {
    const d = state.repoDetail;
    const sp = skillPath();
    if (!d || d.local || !sp) return null;
    const active = getActiveSkill(d);
    const skillName = active?.frontmatter?.name || active?.dirName || d.repo;
    return {
      owner: d.owner,
      repo: d.repo,
      fullName: d.fullName,
      ref: d.ref || '',
      commitSha: d.commitSha || '',
      skillFilePath: sp,
      skillPath: sp,
      path: sp,
      name: skillName,
      skillName,
      description: active?.frontmatter?.description || d.description || '',
      stars: d.stars ?? 0,
    };
  }

  function entryPath(entry) {
    return entry.skillFilePath || entry.skillPath || entry.path || entry.preferredPath || '';
  }

  function renderBookmark() {
    const entry = remoteEntry();
    const star = $('bookmark-btn');
    visible('bookmark-btn', !!entry);
    if (!entry || !star) return;
    const targetRepo = entry.fullName.toLowerCase();
    const targetPath = entry.skillFilePath.toLowerCase();
    const saved = library.bookmarks.some(b =>
      (b.fullName || b.owner + '/' + b.repo).toLowerCase() === targetRepo &&
      entryPath(b).toLowerCase() === targetPath);
    star.textContent = saved ? '★ 已收藏' : '☆ 收藏';
    star.setAttribute('aria-pressed', String(saved));
  }

  function renderLibrary() {
    const recent = libraryTab === 'recent';
    $('library-stars')?.setAttribute('aria-pressed', String(!recent));
    $('library-recent')?.setAttribute('aria-pressed', String(recent));
    visible('clear-recent', recent && library.recent.length > 0);
    if ($('library-count')) $('library-count').textContent = String(library.bookmarks.length);
    const items = library[libraryTab].map(entry => {
      const fullName = entry.fullName || entry.owner + '/' + entry.repo;
      const [owner, repo] = fullName.split('/');
      const path = entryPath(entry);
      const item = button(fullName + ' · ' + path, () => {
        showDrawer('');
        void openRepo(owner, repo, path, entry.ref || '');
      }, 'installed-drawer-item');
      item.title = item.textContent;
      return item;
    });
    $('library-list')?.replaceChildren(...(items.length ? items : [recent ? '暂无浏览记录' : '暂无收藏']));
    renderBookmark();
  }

  async function loadLibrary() {
    const seq = ++librarySeq;
    const data = await apiFetch('/api/library');
    if (seq !== librarySeq) return;
    library.bookmarks = data.bookmarks || [];
    library.recent = data.recent || data.recents || [];
    renderLibrary();
  }

  function recordRecent() {
    const entry = remoteEntry();
    if (entry) void postJson('/api/recent', entry).then(loadLibrary).catch(() => {});
  }

  function upstream(detail) {
    const src = detail.sourceRepo;
    const parsed = typeof src === 'string' ? parseDirectRepoInput(src) : src;
    if (!parsed?.owner || !parsed.repo) return null;
    return { owner: parsed.owner, repo: parsed.repo, ref: detail.sourceRef || parsed.ref || '',
      path: detail.sourceSkillPath || detail.sourcePath || entryPath(parsed) || 'SKILL.md' };
  }

  async function compareLocal() {
    const d = state.repoDetail;
    const panel = $('diff-panel');
    if (!d || !panel) return;
    const local = d.local ? d : currentMatch(d)?.local;
    const remote = d.local ? upstream(d) : remoteEntry();
    if (!local || !remote) return showToast('缺少本地或上游 Skill 路径');
    const seq = state.fileSeq;
    const data = await postJson('/api/installed/diff', {
      skillPath: local.skillPath, localSkillPath: local.skillPath, workspaceUris: state.workspaceUris,
      owner: remote.owner, repo: remote.repo, ref: remote.commitSha || remote.ref,
      path: remote.path, remotePath: remote.path,
    });
    if (seq !== state.fileSeq) return;
    const diff = data.diff || data;
    const rows = Array.isArray(diff) ? diff : diff.hunks || diff.lines || diff.rows || [];
    const body = document.createElement('pre');
    body.tabIndex = 0;
    let oldLine = 0, newLine = 0, added = 0, removed = 0;
    for (const line of rows) {
      const type = line.type || line.op || line.kind;
      const add = ['+', 'add', 'added', 'insert'].includes(type);
      const del = ['-', 'del', 'remove', 'removed', 'delete'].includes(type);
      if (add) added++;
      if (del) removed++;
      const row = document.createElement('span');
      row.className = add ? 'diff-add' : del ? 'diff-del' : 'diff-ctx';
      const left = add ? '' : ++oldLine;
      const right = del ? '' : ++newLine;
      row.textContent = [line.oldLine ?? line.oldNo ?? left, line.newLine ?? line.newNo ?? right]
        .map(n => String(n == null ? '' : n).padStart(5)).join(' ') + (add ? ' + ' : del ? ' - ' : '   ') + (line.text ?? line.content ?? '');
      body.append(row);
    }
    const stats = diff.stats || data.stats || diff;
    const totalAdded = stats.additions ?? stats.added ?? added;
    const totalRemoved = stats.deletions ?? stats.removed ?? removed;
    const badge = document.createElement('span');
    badge.className = 'ref-chip';
    badge.textContent = diff.equal
      ? `本地与远端一致（${diff.localPath || 'SKILL.md'}）`
      : '本地 → 远端  +' + totalAdded + '  −' + totalRemoved + (diff.truncated || data.truncated ? ' · 部分差异' : '');
    panel.replaceChildren(badge, button('关闭', () => visible('diff-panel', false)), body);
    visible('diff-panel', true);
    panel.scrollIntoView({ block: 'nearest' });
  }

  function renderSignals(file) {
    const bar = $('script-signals-bar');
    if (!bar || !file.signals?.length) return;
    bar.replaceChildren();
    for (const signal of file.signals) {
      const pill = document.createElement('span');
      const lines = signal.lines || signal.lineNumbers || [];
      pill.textContent = (signal.label || signal.type) + ' ×' + (signal.count ?? lines.length);
      for (const line of lines) {
        const n = Number(line.line || line);
        if (!Number.isInteger(n) || n < 1) continue;
        pill.append(button('L' + n, () => {
          if (!els.filePreview.querySelector('.code-table')) setMdMode('raw');
          const row = els.filePreview.querySelectorAll('.code-table tr')[n - 1];
          els.filePreview.querySelector('.signal-hit')?.classList.remove('signal-hit');
          row?.classList.add('signal-hit');
          row?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }, 'md-internal-link'));
      }
      bar.append(pill);
    }
    visible('script-signals-bar', true);
  }

  async function recommendWorkspace() {
    if (!state.workspaceUris.length) return showToast('当前宿主未提供工作区路径，无法探测项目技术栈');
    const params = new URLSearchParams({ workspaceUris: JSON.stringify(state.workspaceUris) });
    const data = await apiFetch('/api/workspace/recommend?' + params);
    const chips = data.recommendations || data.suggestions || data.stacks || data.chips || [];
    if (!chips.length) return showToast('未检测到可推荐的项目技术栈');
    $('workspace-rec-bar')?.replaceChildren(...chips.map(item => {
      const term = item.query || item.keyword || item.label || item;
      return button(item.label || term, () => {
        if (item.category) syncCategorySelection(state.category = item.category);
        triggerQuickSearch(term);
      });
    }), button('收起', () => visible('workspace-rec-bar', false), 'btn btn-ghost xs'));
    visible('workspace-rec-bar', true);
  }

  function onClick(id, action) {
    $(id)?.addEventListener('click', async event => {
      const control = event.currentTarget;
      control.disabled = true;
      try { await action(); }
      catch (error) { showToast(error.message); }
      finally { control.disabled = false; }
    });
  }

  $('installed-search-input')?.addEventListener('input', renderInstalledControls);
  document.addEventListener('click', event => {
    if (!event.target.closest?.('#installed-drawer, #library-drawer, #installed-toggle-btn, #library-toggle-btn')) showDrawer('');
  }, true);
  onClick('library-toggle-btn', () => toggleDrawer('library'));
  onClick('library-stars', () => { libraryTab = 'bookmarks'; renderLibrary(); });
  onClick('library-recent', () => { libraryTab = 'recent'; renderLibrary(); });
  onClick('clear-recent', async () => {
    await postJson('/api/recent/clear', {});
    await loadLibrary();
  });
  onClick('bookmark-btn', async () => {
    const entry = remoteEntry();
    if (!entry) return;
    const res = await postJson('/api/bookmarks/toggle', entry);
    if (Array.isArray(res?.bookmarks)) {
      library.bookmarks = res.bookmarks;
      renderLibrary();
    } else {
      await loadLibrary();
    }
    showToast(res?.bookmarked ? '已加入收藏' : '已取消收藏');
  });
  onClick('workspace-rec-btn', recommendWorkspace);
  onClick('diff-local-btn', compareLocal);
  $('load-all-skills-btn')?.addEventListener('click', loadSkillsMeta);
  onClick('file-back-btn', () => {
    const previous = fileNavStack.pop();
    if (previous) return openFile(previous.path, previous);
  });
  onClick('back-skill-btn', () => openFile(skillPath()));
  onClick('review-only-btn', () => dispatchToAgent({
    prompt: buildReviewOnlyPrompt(), title: '仅审查 Skill', button: $('review-only-btn'),
    toastCurrent: '已发送仅审查请求', toastNew: '已新建审查对话',
    toastFallback: '已复制仅审查提示词', toastCopy: '已复制仅审查提示词',
  }));
  onClick('copy-ref-btn', () => {
    const d = state.repoDetail;
    if (!d || d.local) return;
    const path = skillPath() || state.activeFilePath;
    const url = d.commitSha ? '\nhttps://github.com/' + d.fullName + '/blob/' + d.commitSha + '/' +
      path.split('/').map(encodeURIComponent).join('/') : '';
    return copyText(d.fullName + '@' + (d.shortSha || d.ref) + ':' + path + url, '已复制引用');
  });

  const presets = [
    ['OpenAI', 'openai', 'https://api.openai.com/v1', 'gpt-4o-mini'],
    ['DeepSeek', 'openai', 'https://api.deepseek.com/v1', 'deepseek-chat'],
    ['OpenRouter', 'openai', 'https://openrouter.ai/api/v1', 'openai/gpt-4o-mini'],
    ['Ollama', 'openai', 'http://127.0.0.1:11434/v1', 'llama3.2'],
    ['Gemini', 'gemini', ...AI_PLACEHOLDERS.gemini],
    ['Claude', 'anthropic', ...AI_PLACEHOLDERS.anthropic],
  ];
  $('ai-presets')?.replaceChildren(...presets.map(([label, provider, baseUrl, model]) =>
    button(label, () => {
      els.aiProviderSelect.value = provider;
      applyAiPlaceholders(provider);
      els.aiBaseUrlInput.value = baseUrl;
      els.aiModelInput.value = model;
      els.aiFeedback.classList.add('hidden');
    })));
  onClick('test-ai-btn', async () => {
    const start = Date.now();
    setFeedback(els.aiFeedback, '正在测试连接…', true);
    try {
      const result = await postJson('/api/ai/test', {
        provider: els.aiProviderSelect.value, baseUrl: els.aiBaseUrlInput.value.trim(),
        model: els.aiModelInput.value.trim(), apiKey: els.aiKeyInput.value.trim(),
      });
      const ok = result.ok !== false;
      setFeedback(els.aiFeedback, (ok ? '连接成功' : result.error || result.message || '连接失败') +
        ' · ' + (result.latencyMs ?? Date.now() - start) + ' ms', ok);
    } catch (error) {
      setFeedback(els.aiFeedback, error.message + ' · ' + (Date.now() - start) + ' ms');
    }
  });

  // ---------- Wire Events ----------
  els.searchForm.addEventListener('submit', event => {
    event.preventDefault();
    const raw = els.searchInput.value.trim();
    const direct = parseDirectRepoInput(raw);
    if (direct) {
      showToast(`正在打开 ${direct.owner}/${direct.repo}`);
      void openRepo(direct.owner, direct.repo, direct.preferredPath, direct.ref, direct.kind);
      return;
    }
    triggerQuickSearch(raw);
  });

  els.searchInput.addEventListener('input', () => {
    els.clearBtn.classList.toggle('hidden', !els.searchInput.value);
  });

  els.clearBtn.addEventListener('click', () => {
    els.searchInput.value = '';
    els.clearBtn.classList.add('hidden');
    if (state.query) {
      triggerQuickSearch('');
    }
    els.searchInput.focus();
  });

  els.installedToggleBtn.addEventListener('click', () => {
    toggleDrawer('installed');
  });

  els.refreshBtn.addEventListener('click', () => {
    if (state.isSearching) return;
    cacheGeneration++;
    repoCache.clear();
    fileCache.clear();
    void Promise.allSettled([
      loadInstalledSkills(),
      runSearch({ preserveExisting: true, refresh: true }),
    ]);
  });

  els.sortSelect.addEventListener('change', () => {
    const prevSort = state.sort;
    const prevPage = state.page;
    state.sort = els.sortSelect.value;
    state.page = 1;
    void runSearch({ preserveExisting: true, rollback: { sort: prevSort, page: prevPage } });
  });

  els.retrySearchBtn.addEventListener('click', () => void runSearch({ refresh: true }));
  els.errorTokenBtn.addEventListener('click', openSettingsDialog);
  els.resetFilterBtn.addEventListener('click', () => {
    state.query = '';
    state.category = 'all';
    state.sort = 'relevance';
    state.page = 1;
    els.searchInput.value = '';
    els.sortSelect.value = 'relevance';
    els.clearBtn.classList.add('hidden');
    renderCategories(state.status?.categories || DEFAULT_CATEGORIES);
    void runSearch({ refresh: true });
  });

  els.prevPageBtn.addEventListener('click', () => {
    if (state.isSearching || state.page <= 1) return;
    const prevPage = state.page;
    state.page--;
    void runSearch({ preserveExisting: true, rollback: { page: prevPage } });
  });

  els.nextPageBtn.addEventListener('click', () => {
    if (state.isSearching || !state.hasMore) return;
    const prevPage = state.page;
    state.page++;
    void runSearch({ preserveExisting: true, rollback: { page: prevPage } });
  });

  const goBackToList = () => {
    els.app.dataset.view = 'list';
    els.paneList.scrollTop = listScroll;
    [...els.results.querySelectorAll('.repo-row')].find(row => row.dataset.repo === listFocus)?.focus({ preventScroll: true });
  };
  els.backBtn.addEventListener('click', goBackToList);

  els.retryRepoBtn.addEventListener('click', () => {
    if (!state.selectedRepoKey) return;
    if (state.selectedRepoKey.startsWith('local:')) {
      void openInstalledSkill({ skillPath: state.selectedRepoKey.slice(6) });
      return;
    }
    const [owner, repo] = state.selectedRepoKey.split('/');
    void openRepo(owner, repo, state.selectedPreferredPath, state.selectedRepoRef);
  });

  els.sendAgentBtn.addEventListener('click', () => void sendToAgent());
  els.aiSummaryBtn.addEventListener('click', () => void requestAiSummary());

  els.copyPromptBtn.addEventListener('click', () => {
    const { prompt, hasSkill } = buildAgentPrompt();
    if (!prompt) return;
    void copyText(prompt, hasSkill ? '已复制安装提示词' : '已复制审查提示词');
  });

  els.copySkillBtn.addEventListener('click', () => {
    const detail = state.repoDetail;
    if (!detail) return;
    if (detail.local) {
      void copyText(detail.skillPath, '已复制本地 Skill 路径');
      return;
    }
    const url = state.fileDetail?.htmlUrl || detail.url;
    void copyText(url, '已复制 GitHub 链接');
  });

  els.skillFilterInput.addEventListener('input', () => {
    state.skillFilter = els.skillFilterInput.value;
    if (state.repoDetail?.skills) {
      renderSkillsSection(state.repoDetail.skills);
    }
  });

  els.scopeSkillBtn.addEventListener('click', () => {
    state.treeScope = 'skill';
    renderTreeScopeButtons();
    renderFileTree();
  });

  els.scopeRepoBtn.addEventListener('click', () => {
    state.treeScope = 'repo';
    renderTreeScopeButtons();
    renderFileTree();
  });

  els.toggleTreeBtn.addEventListener('click', () => {
    const collapsed = els.treePanel.classList.toggle('collapsed');
    els.toggleTreeBtn.textContent = collapsed ? '展开' : '收起';
    els.toggleTreeBtn.setAttribute('aria-expanded', String(!collapsed));
  });

  const setMdMode = mode => {
    state.mdMode = mode;
    els.modeRenderedBtn.classList.toggle('active', mode === 'rendered');
    els.modeRawBtn.classList.toggle('active', mode === 'raw');
    if (state.fileDetail) renderFileBody(state.fileDetail, true);
  };
  els.modeRenderedBtn.addEventListener('click', () => setMdMode('rendered'));
  els.modeRawBtn.addEventListener('click', () => setMdMode('raw'));

  els.copyFileBtn.addEventListener('click', () => {
    if (state.fileDetail?.content && state.fileDetail.path === state.activeFilePath) {
      void copyText(state.fileDetail.content, '已复制文件源码');
    }
  });

  els.authBtn.addEventListener('click', openSettingsDialog);
  els.updatePillBtn.addEventListener('click', openSettingsDialog);
  els.dialogCloseBtn.addEventListener('click', () => els.settingsDialog.close());
  els.cancelDialogBtn.addEventListener('click', () => els.settingsDialog.close());
  els.tokenForm.addEventListener('submit', event => {
    event.preventDefault();
    void saveToken(els.tokenInput.value);
  });
  els.clearTokenBtn.addEventListener('click', () => void saveToken(''));
  els.aiProviderSelect.addEventListener('change', () => applyAiPlaceholders(els.aiProviderSelect.value));
  els.aiConfigForm.addEventListener('submit', event => {
    event.preventDefault();
    void saveAiConfig({ clearKey: false });
  });
  els.clearAiKeyBtn.addEventListener('click', () => void saveAiConfig({ clearKey: true }));
  els.updateConfigForm.addEventListener('submit', event => {
    event.preventDefault();
    void saveUpdateConfig();
  });
  els.checkUpdateBtn.addEventListener('click', () => void checkUpdates());
  els.installUpdateBtn.addEventListener('click', () => void installUpdate());

  function applyToolInput(raw) {
    const detail = raw?.arguments ?? raw;
    if (!detail || typeof detail !== 'object') return;
    if (typeof detail.category === 'string' && DEFAULT_CATEGORIES.some(c => c.id === detail.category)) {
      state.category = detail.category;
      syncCategorySelection(state.category);
    }
    if ([...els.sortSelect.options].some(o => o.value === detail.sort)) {
      state.sort = els.sortSelect.value = detail.sort;
    }
    if (detail.view === 'installed' || detail.view === 'bookmarks') {
      libraryTab = 'bookmarks';
      renderLibrary();
      showDrawer(detail.view === 'installed' ? 'installed' : 'library');
    }
    const queryText = typeof detail.query === 'string' ? detail.query.trim() : '';
    const direct = detail.owner && detail.repo ? parseDirectRepoInput(detail.owner + '/' + detail.repo) : parseDirectRepoInput(queryText);
    if (direct) {
      void openRepo(direct.owner, direct.repo, detail.preferredPath || direct.preferredPath, detail.ref || direct.ref, direct.kind);
    } else if (typeof detail.query === 'string' || detail.category || detail.sort) {
      triggerQuickSearch(typeof detail.query === 'string' ? queryText : state.query);
    }
  }
  window.addEventListener('skillsearch:tool-input', event => applyToolInput(event.detail));

  function navigateListByDelta(delta) {
    if (!state.items.length) return;
    const focusedRepo = document.activeElement?.closest('.repo-row')?.dataset.repo;
    const currentIndex = state.items.findIndex(item => item.fullName === (focusedRepo ?? state.selectedRepoKey));
    const nextIndex = currentIndex < 0
      ? (delta > 0 ? 0 : state.items.length - 1)
      : Math.max(0, Math.min(state.items.length - 1, currentIndex + delta));
    const target = state.items[nextIndex];
    if (!target) return;
    const rows = els.results.querySelectorAll('.repo-row');
    const rowEl = rows[nextIndex];
    if (rowEl) {
      rowEl.focus({ preventScroll: true });
      rowEl.scrollIntoView({ block: 'nearest' });
    }
    if (isWideWorkspace()) {
      clearTimeout(arrowTimer);
      arrowTimer = setTimeout(() => openRepo(target.owner, target.repo, target.matchedSkillPaths?.[0] || ''), 180);
    }
  }

  window.addEventListener('keydown', event => {
    if (els.settingsDialog.open) return;
    if (event.key === 'Escape' && ['installed', 'library'].some(id => $(id + '-toggle-btn')?.getAttribute('aria-expanded') === 'true')) {
      showDrawer('');
      return;
    }
    const tag = document.activeElement?.tagName;
    const inEditable = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      els.searchInput.focus();
      els.searchInput.select();
      return;
    }
    if (event.key === '/' && !inEditable) {
      event.preventDefault();
      els.searchInput.focus();
      return;
    }
    if (event.key === 'Escape' && els.app.dataset.view === 'detail' && !isWideWorkspace()) {
      goBackToList();
      return;
    }
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !inEditable) {
      if (isWideWorkspace() || els.app.dataset.view === 'list') {
        event.preventDefault();
        navigateListByDelta(event.key === 'ArrowDown' ? 1 : -1);
      }
    }
  });

  // ---------- Boot ----------
  function surfaceFatalError(err) {
    const msg = err?.message || String(err || '未知错误');
    if (!els.listLoading.classList.contains('hidden')) {
      els.listLoading.classList.add('hidden');
      els.listError.classList.remove('hidden');
      els.listErrorMsg.textContent = '界面初始化异常';
      els.listErrorSub.textContent = msg;
    }
    if (els.authLabel.textContent === '检测认证中…') {
      els.authDot.dataset.state = 'err';
      els.authLabel.textContent = '初始化失败';
    }
  }

  window.addEventListener('error', event => surfaceFatalError(event.error || event.message));
  window.addEventListener('unhandledrejection', event => surfaceFatalError(event.reason));

  async function loadStatus() {
    try {
      const status = await apiFetch('/api/status?verifyUser=1');
      state.status = {
        ...status,
        rateLimit: status.rateLimit?.limit != null ? status.rateLimit : (state.status?.rateLimit || status.rateLimit),
      };
      renderStatusPill(state.status);
      if (status.ai) renderAiConfigUi(status.ai);
      if (Array.isArray(status.categories) && status.categories.length) {
        renderCategories(status.categories);
      }
    } catch {
      if (!state.status?.auth) {
        els.authDot.dataset.state = 'err';
        els.authLabel.textContent = '状态加载失败';
      }
    }
  }

  async function init() {
    restoreExplore();
    renderCategories(DEFAULT_CATEGORIES);
    renderHotChips(els.hotChipsEmpty);
    renderHotChips(els.hotChipsPlaceholder);
    const key = state.selectedRepoKey;
    const installed = loadInstalledSkills();
    const search = runSearch();
    if (key.startsWith('local:')) {
      void installed.then(() => {
        const skill = state.installed.skills.find(s => 'local:' + s.skillPath === key);
        if (skill && !state.repoSeq) void openInstalledSkill(skill);
      });
    } else if (key) {
      const [owner, repo] = key.split('/');
      void openRepo(owner, repo);
    }
    applyToolInput(window.sidecar?.consumeToolInput?.());
    await Promise.allSettled([loadStatus(), installed, loadUpdateStatus(), loadLibrary(), search]);
  }

  void init();
})();
