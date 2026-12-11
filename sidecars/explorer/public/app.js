import { renderMarkdownToFragment } from './markdown.js';

const $ = id => document.getElementById(id);

const els = {
  app: $('app'),
  authBtn: $('auth-btn'),
  authDot: $('auth-dot'),
  authLabel: $('auth-label'),
  searchForm: $('search-form'),
  searchInput: $('search-input'),
  clearBtn: $('clear-btn'),
  searchSubmit: $('search-submit'),
  categoryList: $('category-list'),
  sortSelect: $('sort-select'),
  listBanner: $('list-banner'),
  resultSummary: $('result-summary'),
  modeBadge: $('mode-badge'),
  listLoading: $('list-loading'),
  listError: $('list-error'),
  listErrorMsg: $('list-error-msg'),
  listErrorSub: $('list-error-sub'),
  retrySearchBtn: $('retry-search-btn'),
  errorTokenBtn: $('error-token-btn'),
  resetFilterBtn: $('reset-filter-btn'),
  listEmpty: $('list-empty'),
  results: $('results'),
  pagination: $('pagination'),
  prevPageBtn: $('prev-page-btn'),
  nextPageBtn: $('next-page-btn'),
  pageInfo: $('page-info'),
  inspectorEmpty: $('inspector-empty'),
  inspectorLoading: $('inspector-loading'),
  inspectorError: $('inspector-error'),
  inspectorErrorBack: $('inspector-error-back'),
  inspectorErrorMsg: $('inspector-error-msg'),
  retryRepoBtn: $('retry-repo-btn'),
  inspectorContent: $('inspector-content'),
  backBtn: $('back-btn'),
  repoLink: $('repo-link'),
  repoRef: $('repo-ref'),
  repoDesc: $('repo-desc'),
  repoStats: $('repo-stats'),
  sendAgentBtn: $('send-agent-btn'),
  copySkillBtn: $('copy-skill-btn'),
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
  toast: $('toast'),
};

const state = {
  status: null,
  query: '',
  category: 'all',
  sort: 'relevance',
  page: 1,
  perPage: 15,
  items: [],
  totalCount: 0,
  hasMore: false,
  selectedRepoKey: '',
  repoDetail: null,
  activeSkillIndex: 0,
  treeScope: 'skill', // 'skill' | 'repo'
  activeFilePath: '',
  fileDetail: null,
  mdMode: 'rendered', // 'rendered' | 'raw'
  workspaceUris: [],
  searchSeq: 0,
  repoSeq: 0,
  fileSeq: 0,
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
    if (Array.isArray(uris)) state.workspaceUris = uris;
  }).catch(() => {});
  window.sidecar.onWorkspaceChange?.(uris => {
    if (Array.isArray(uris)) state.workspaceUris = uris;
  });
}

// ---------- Helpers ----------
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
  const res = await fetcher(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `请求失败 (${res.status})`);
    err.status = res.status;
    err.code = data.code || '';
    throw err;
  }
  return data;
}

function formatNumber(n) {
  const num = Number(n) || 0;
  if (num >= 10000) return `${(num / 1000).toFixed(1)}k`;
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
      state.category = cat.id;
      state.page = 1;
      for (const node of els.categoryList.querySelectorAll('.cat-chip')) {
        node.setAttribute('aria-selected', String(node.dataset.cat === cat.id));
      }
      void runSearch();
    });
    els.categoryList.appendChild(btn);
  }
}

// ---------- Search ----------
async function runSearch() {
  const seq = ++state.searchSeq;
  els.listLoading.classList.remove('hidden');
  els.listError.classList.add('hidden');
  els.listEmpty.classList.add('hidden');
  els.results.replaceChildren();
  els.pagination.classList.add('hidden');

  const params = new URLSearchParams({
    q: state.query,
    category: state.category,
    sort: state.sort,
    page: String(state.page),
    perPage: String(state.perPage),
  });

  try {
    const data = await apiFetch(`/api/search?${params}`);
    if (seq !== state.searchSeq) return;
    els.listLoading.classList.add('hidden');

    if (data.rateLimit && state.status) {
      state.status = {
        ...state.status,
        rateLimit: data.rateLimit,
        auth: { ...state.status.auth, ...data.auth },
      };
      renderStatusPill(state.status);
    }

    state.items = data.items || [];
    state.totalCount = data.totalCount || 0;
    state.hasMore = Boolean(data.hasMore);

    renderBanner(data.notice || data.authHint || '', Boolean(data.authHint));
    els.modeBadge.textContent = data.searchMode === 'hybrid' ? '代码 + 仓库混合检索' : '仓库检索';
    els.modeBadge.classList.remove('hidden');
    els.resultSummary.textContent = state.query
      ? `“${state.query}” 找到约 ${formatNumber(state.totalCount)} 条匹配`
      : `热门 Agent Skills · 约 ${formatNumber(state.totalCount)} 个仓库`;

    if (!state.items.length) {
      els.listEmpty.classList.remove('hidden');
      return;
    }

    renderResults();
    renderPagination();
  } catch (error) {
    if (seq !== state.searchSeq) return;
    els.listLoading.classList.add('hidden');
    els.listError.classList.remove('hidden');
    els.listErrorMsg.textContent = error.code === 'RATE_LIMITED'
      ? 'GitHub API 请求频率已达上限'
      : '搜索 GitHub Skill 失败';
    els.listErrorSub.textContent = error.message;
    els.errorTokenBtn.classList.toggle('hidden', error.status !== 401 && error.status !== 403 && error.status !== 429);
  }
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

    const name = document.createElement('span');
    name.className = 'repo-name';
    name.textContent = item.fullName;

    const stars = document.createElement('span');
    stars.className = 'repo-stars';
    stars.textContent = `★ ${formatNumber(item.stars)}`;

    head.append(name, stars);
    row.appendChild(head);

    if (item.description) {
      const desc = document.createElement('p');
      desc.className = 'repo-desc-line';
      desc.textContent = item.description;
      row.appendChild(desc);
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
  els.prevPageBtn.disabled = state.page <= 1;
  els.nextPageBtn.disabled = !state.hasMore;
  els.pageInfo.textContent = `第 ${state.page} 页`;
}

// ---------- Repo Inspection ----------
async function openRepo(owner, repo, preferredSkillPath = '') {
  const key = `${owner}/${repo}`;
  state.selectedRepoKey = key;
  els.app.dataset.view = 'detail';
  for (const row of els.results.querySelectorAll('.repo-row')) {
    row.setAttribute('aria-current', String(row.dataset.repo === key));
  }

  const seq = ++state.repoSeq;
  els.inspectorEmpty.classList.add('hidden');
  els.inspectorError.classList.add('hidden');
  els.inspectorContent.classList.add('hidden');
  els.inspectorLoading.classList.remove('hidden');

  try {
    const params = new URLSearchParams({ owner, repo });
    const detail = await apiFetch(`/api/repo?${params}`);
    if (seq !== state.repoSeq) return;

    state.repoDetail = detail;
    if (detail.rateLimit && state.status) {
      state.status = { ...state.status, rateLimit: detail.rateLimit };
      renderStatusPill(state.status);
    }

    els.inspectorLoading.classList.add('hidden');
    els.inspectorContent.classList.remove('hidden');

    renderRepoHeader(detail);

    const skills = detail.skills || [];
    let initialSkillIndex = 0;
    if (preferredSkillPath) {
      const idx = skills.findIndex(s => s.skillFilePath === preferredSkillPath);
      if (idx >= 0) initialSkillIndex = idx;
    }
    state.activeSkillIndex = initialSkillIndex;
    state.treeScope = skills.length > 0 && skills[initialSkillIndex]?.skillDir ? 'skill' : 'repo';

    renderSkillsStrip(skills);
    renderTreeScopeButtons();
    renderFileTree();

    const initialFile =
      preferredSkillPath ||
      skills[initialSkillIndex]?.skillFilePath ||
      findFirstFile(detail.tree);

    if (initialFile) {
      await openFile(initialFile);
    } else {
      els.filePath.textContent = '空仓库';
      els.fileSize.textContent = '';
      els.frontmatterCard.classList.add('hidden');
      els.mdModeGroup.classList.add('hidden');
      els.filePreview.replaceChildren();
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
  els.repoLink.href = detail.url;
  els.repoRef.textContent = detail.ref || detail.defaultBranch || 'main';
  els.repoDesc.textContent = detail.description || '该仓库暂无简介。';

  els.repoStats.replaceChildren();
  const stats = [
    `★ ${formatNumber(detail.stars)}`,
    `Fork ${formatNumber(detail.forks)}`,
    `${detail.skills?.length || 0} 个 Skill`,
  ];
  if (detail.license) stats.push(detail.license);
  if (detail.updatedAt) stats.push(`更新于 ${formatRelativeDate(detail.updatedAt)}`);
  for (const text of stats) {
    const span = document.createElement('span');
    span.textContent = text;
    els.repoStats.appendChild(span);
  }
}

function renderSkillsStrip(skills) {
  els.skillsStrip.replaceChildren();
  if (!skills.length) {
    els.skillsStrip.classList.add('hidden');
    return;
  }
  els.skillsStrip.classList.remove('hidden');
  skills.forEach((skill, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'skill-tab';
    btn.setAttribute('aria-pressed', String(idx === state.activeSkillIndex));
    btn.title = skill.frontmatter?.description || skill.skillFilePath;

    const name = document.createElement('span');
    name.className = 'skill-tab-name';
    name.textContent = skill.frontmatter?.name || skill.dirName || '根目录 SKILL.md';

    const path = document.createElement('span');
    path.className = 'skill-tab-path';
    path.textContent = skill.skillDir ? `${skill.skillDir}/` : '/';

    btn.append(name, path);
    btn.addEventListener('click', () => {
      state.activeSkillIndex = idx;
      if (skill.skillDir) state.treeScope = 'skill';
      renderSkillsStrip(skills);
      renderTreeScopeButtons();
      renderFileTree();
      void openFile(skill.skillFilePath);
    });
    els.skillsStrip.appendChild(btn);
  });
}

function renderTreeScopeButtons() {
  const activeSkill = state.repoDetail?.skills?.[state.activeSkillIndex];
  const hasScopedSkill = Boolean(activeSkill?.skillDir);
  els.treeScopeGroup.classList.toggle('hidden', !hasScopedSkill);
  els.scopeSkillBtn.classList.toggle('active', state.treeScope === 'skill');
  els.scopeRepoBtn.classList.toggle('active', state.treeScope === 'repo');
}

function renderFileTree() {
  const detail = state.repoDetail;
  if (!detail) return;
  const activeSkill = detail.skills?.[state.activeSkillIndex];
  const useSkillTree = state.treeScope === 'skill' && activeSkill?.skillDir;
  const nodes = useSkillTree ? activeSkill.tree : detail.tree;

  if (!useSkillTree && detail.treeTruncated) {
    els.treeNote.textContent = '仓库文件较多，仅展示前 600 项；可在上方切换单个 Skill 查看完整子目录。';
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
async function openFile(filePath) {
  const detail = state.repoDetail;
  if (!detail || !filePath) return;

  state.activeFilePath = filePath;
  for (const node of els.fileTree.querySelectorAll('.tree-node')) {
    node.classList.toggle('active', node.dataset.path === filePath);
  }

  const seq = ++state.fileSeq;
  els.filePath.textContent = filePath;
  els.fileSize.textContent = '';
  els.fileError.classList.add('hidden');
  els.frontmatterCard.classList.add('hidden');
  els.filePreview.replaceChildren();
  els.fileLoading.classList.remove('hidden');

  try {
    const params = new URLSearchParams({
      owner: detail.owner,
      repo: detail.repo,
      path: filePath,
      ref: detail.ref || '',
    });
    const file = await apiFetch(`/api/file?${params}`);
    if (seq !== state.fileSeq) return;

    state.fileDetail = file;
    if (file.rateLimit && state.status) {
      state.status = { ...state.status, rateLimit: file.rateLimit };
      renderStatusPill(state.status);
    }

    els.fileLoading.classList.add('hidden');
    els.fileSize.textContent = formatBytes(file.size);

    if (file.htmlUrl) {
      els.fileGithubLink.href = file.htmlUrl;
      els.fileGithubLink.classList.remove('hidden');
    } else {
      els.fileGithubLink.classList.add('hidden');
    }

    const isMd = /\.mdx?$/i.test(file.path) && !file.isBinary && !file.tooLarge;
    els.mdModeGroup.classList.toggle('hidden', !isMd);
    els.copyFileBtn.disabled = !file.content;

    renderFileBody(file, isMd);
  } catch (error) {
    if (seq !== state.fileSeq) return;
    els.fileLoading.classList.add('hidden');
    els.fileError.classList.remove('hidden');
    els.fileErrorMsg.textContent = error.message || '读取文件失败';
  }
}

function renderFileBody(file, isMd) {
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
    container.appendChild(renderMarkdownToFragment(mdText, {
      owner: state.repoDetail?.owner,
      repo: state.repoDetail?.repo,
      ref: state.repoDetail?.ref,
    }));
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

// ---------- Agent Handoff ----------
function buildInstallPrompt() {
  const detail = state.repoDetail;
  if (!detail) return '';
  const activeSkill = detail.skills?.[state.activeSkillIndex];
  const skillPath = activeSkill?.skillFilePath || state.activeFilePath || 'SKILL.md';
  const skillDir = activeSkill?.skillDir || '';
  const skillName = activeSkill?.frontmatter?.name || activeSkill?.dirName || detail.repo;
  const lines = [
    `请帮我审查并安装这个 GitHub Skill：`,
    `- 仓库：https://github.com/${detail.fullName} (分支: ${detail.ref || detail.defaultBranch || 'main'})`,
    `- Skill 名称：${skillName}`,
    `- Skill 路径：${skillPath}${skillDir ? `（目录：${skillDir}/）` : '（仓库根目录）'}`,
  ];
  if (state.workspaceUris.length) {
    lines.push(`- 当前工作区：${state.workspaceUris[0]}`);
  }
  lines.push('请先确认其中的脚本与说明没有安全风险，再询问我安装到全局（~/.gemini/config/skills/）还是当前项目（.agents/skills/）。');
  return lines.join('\n');
}

async function sendToAgent() {
  const prompt = buildInstallPrompt();
  if (!prompt) return;

  if (window.sidecar?.agent?.sendMessage && window.sidecar.conversationId) {
    els.sendAgentBtn.disabled = true;
    try {
      await window.sidecar.agent.sendMessage(prompt);
      showToast('已发送到当前对话，请查看 Agent 回复');
    } catch {
      await copyText(prompt, '无法直连当前对话，已复制安装提示词');
    } finally {
      els.sendAgentBtn.disabled = false;
    }
  } else {
    await copyText(prompt, '已复制给 Agent 的安装提示词');
  }
}

// ---------- Settings Modal (<dialog closedby="any"> + fallback) ----------
function openSettingsDialog() {
  els.tokenInput.value = '';
  els.tokenFeedback.classList.add('hidden');
  renderAuthDetails();
  els.settingsDialog.showModal();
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

// Mandatory fallback for browsers without native <dialog closedby="any">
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
    const nextStatus = await apiFetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: rawToken }),
    });
    state.status = { ...state.status, ...nextStatus };
    renderStatusPill(state.status);
    renderAuthDetails();
    els.settingsDialog.close();
    showToast(rawToken.trim() ? 'GitHub Token 已验证并保存' : '已清除手动 Token');
    void runSearch();
  } catch (error) {
    els.tokenFeedback.textContent = error.message || '保存 Token 失败';
    els.tokenFeedback.classList.remove('hidden');
  } finally {
    els.saveTokenBtn.disabled = false;
    els.clearTokenBtn.disabled = false;
  }
}

// ---------- Wire Events ----------
els.searchForm.addEventListener('submit', event => {
  event.preventDefault();
  state.query = els.searchInput.value.trim();
  state.page = 1;
  void runSearch();
});

els.searchInput.addEventListener('input', () => {
  els.clearBtn.classList.toggle('hidden', !els.searchInput.value);
});

els.clearBtn.addEventListener('click', () => {
  els.searchInput.value = '';
  els.clearBtn.classList.add('hidden');
  if (state.query) {
    state.query = '';
    state.page = 1;
    void runSearch();
  }
  els.searchInput.focus();
});

els.sortSelect.addEventListener('change', () => {
  state.sort = els.sortSelect.value;
  state.page = 1;
  void runSearch();
});

els.retrySearchBtn.addEventListener('click', () => void runSearch());
els.errorTokenBtn.addEventListener('click', openSettingsDialog);
els.resetFilterBtn.addEventListener('click', () => {
  state.query = '';
  state.category = 'all';
  state.page = 1;
  els.searchInput.value = '';
  els.clearBtn.classList.add('hidden');
  if (state.status?.categories) renderCategories(state.status.categories);
  void runSearch();
});

els.prevPageBtn.addEventListener('click', () => {
  if (state.page <= 1) return;
  state.page--;
  void runSearch();
});

els.nextPageBtn.addEventListener('click', () => {
  if (!state.hasMore) return;
  state.page++;
  void runSearch();
});

const goBackToList = () => {
  els.app.dataset.view = 'list';
};
els.backBtn.addEventListener('click', goBackToList);
els.inspectorErrorBack.addEventListener('click', goBackToList);

els.retryRepoBtn.addEventListener('click', () => {
  if (!state.selectedRepoKey) return;
  const [owner, repo] = state.selectedRepoKey.split('/');
  void openRepo(owner, repo);
});

els.sendAgentBtn.addEventListener('click', () => void sendToAgent());

els.copySkillBtn.addEventListener('click', () => {
  const detail = state.repoDetail;
  if (!detail) return;
  const url = state.fileDetail?.htmlUrl || detail.url;
  void copyText(url, '已复制 GitHub 链接');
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
  if (state.fileDetail?.content) void copyText(state.fileDetail.content, '已复制文件源码');
});

els.authBtn.addEventListener('click', openSettingsDialog);
els.dialogCloseBtn.addEventListener('click', () => els.settingsDialog.close());
els.cancelDialogBtn.addEventListener('click', () => els.settingsDialog.close());
els.tokenForm.addEventListener('submit', event => {
  event.preventDefault();
  void saveToken(els.tokenInput.value);
});
els.clearTokenBtn.addEventListener('click', () => void saveToken(''));

window.addEventListener('keydown', event => {
  if (els.settingsDialog.open) return;
  if (event.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
    event.preventDefault();
    els.searchInput.focus();
  } else if (event.key === 'Escape' && els.app.dataset.view === 'detail') {
    goBackToList();
  }
});

// ---------- Boot ----------
async function init() {
  try {
    const status = await apiFetch('/api/status?verifyUser=1');
    state.status = status;
    renderStatusPill(status);
    renderCategories(status.categories || []);
  } catch {
    els.authDot.dataset.state = 'err';
    els.authLabel.textContent = '状态加载失败';
  }
  await runSearch();
}

void init();
