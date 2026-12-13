import { posix } from 'node:path';

function parseScalar(value) {
  const trimmed = value.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

function parseList(value) {
  const inner = value.slice(1, -1).trim();
  if (!inner) return [];
  const items = inner.match(/(?:[^,"']|"[^"\\]*(?:\\.[^"\\]*)*"|'(?:[^']|'')*')+/g) ?? [];
  return items.map(parseScalar);
}

function parseBlock(lines, marker) {
  let indent = Infinity;
  for (const line of lines) {
    if (line.trim()) indent = Math.min(indent, line.match(/^[ \t]*/)[0].length);
  }
  const content = lines.map(line => line.slice(indent));
  while (content.at(-1) === '') content.pop();
  if (!content.length) return '';
  let value = content.join('\n');
  if (marker.startsWith('>')) {
    value = content[0];
    for (let index = 1; index < content.length; index++) {
      const previous = content[index - 1];
      const current = content[index];
      const indented = /^\s/.test(previous) || /^\s/.test(current);
      if (indented || !current) value += '\n';
      else if (previous) value += ' ';
      value += current;
    }
  }
  return marker.endsWith('-') ? value : value + '\n';
}

export function parseSkillFrontmatter(markdown) {
  const body = typeof markdown === 'string' ? markdown : '';
  const opening = /^\uFEFF?---[ \t]*\r?\n/.exec(body);
  if (!opening) return { frontmatter: {}, body, hasFrontmatter: false };

  const remainder = body.slice(opening[0].length);
  const closing = /^---[ \t]*(?:\r?\n|$)/m.exec(remainder);
  if (!closing) return { frontmatter: {}, body, hasFrontmatter: false };

  const lines = remainder.slice(0, closing.index).split(/\r?\n/);
  const fields = [];
  for (let index = 0; index < lines.length; index++) {
    const field = /^([\w.-]+):[ \t]*(.*)$/.exec(lines[index]);
    if (!field) continue;
    const [, key, raw] = field;
    const value = raw.trim();
    if (/^[>|]-?$/.test(value)) {
      const block = [];
      while (index + 1 < lines.length && /^(?:[ \t]|$)/.test(lines[index + 1])) {
        block.push(lines[++index]);
      }
      fields.push([key, parseBlock(block, value)]);
    } else if (!value && /^[ \t]*-[ \t]+/.test(lines[index + 1] ?? '')) {
      const items = [];
      while (index + 1 < lines.length && /^[ \t]*-[ \t]+/.test(lines[index + 1])) {
        items.push(parseScalar(lines[++index].replace(/^[ \t]*-[ \t]+/, '')));
      }
      fields.push([key, items]);
    } else {
      fields.push([key, value.startsWith('[') && value.endsWith(']') ? parseList(value) : parseScalar(value)]);
    }
  }

  return {
    frontmatter: Object.fromEntries(fields),
    body: remainder.slice(closing.index + closing[0].length),
    hasFrontmatter: true,
  };
}

function isSkillFile(name) {
  return name === 'SKILL.md' || name === 'skill.md';
}

export function extractSkillDirs(treeEntries) {
  const skills = new Map();
  for (const entry of treeEntries) {
    const name = posix.basename(entry.path);
    if (entry.type !== 'blob' || !isSkillFile(name)) continue;
    const parent = posix.dirname(entry.path);
    const skillDir = parent === '.' ? '' : parent;
    if (name === 'skill.md' && skills.has(skillDir)) continue;
    skills.set(skillDir, { skillFilePath: entry.path, skillDir, dirName: posix.basename(skillDir) });
  }
  const depth = path => path ? path.split('/').length : 0;
  return [...skills.values()].sort((a, b) =>
    depth(a.skillDir) - depth(b.skillDir) || a.skillDir.localeCompare(b.skillDir));
}

export function buildFileTree(entries, { basePath = '' } = {}) {
  const base = basePath.replace(/\/+$/, '');
  const prefix = base ? base + '/' : '';
  const root = [];
  const nodes = new Map();

  for (const entry of entries) {
    if (!entry.path.startsWith(prefix) || entry.path === base) continue;
    if (entry.type !== 'tree' && entry.type !== 'blob') continue;
    const parts = entry.path.slice(prefix.length).split('/');
    let children = root;
    let relPath = '';
    for (const [index, name] of parts.entries()) {
      relPath = relPath ? relPath + '/' + name : name;
      const isDir = index < parts.length - 1 || entry.type === 'tree';
      let node = nodes.get(relPath);
      if (!node) {
        node = {
          name,
          path: prefix + relPath,
          relPath,
          type: isDir ? 'dir' : 'file',
          size: isDir ? 0 : (entry.size ?? 0),
          isSkillFile: !isDir && isSkillFile(name),
        };
        if (isDir) node.children = [];
        nodes.set(relPath, node);
        children.push(node);
      }
      children = node.children;
    }
  }

  function sortTree(children) {
    children.sort((a, b) =>
      Number(b.type === 'dir') - Number(a.type === 'dir') ||
      Number(b.name === 'SKILL.md' && b.isSkillFile) - Number(a.name === 'SKILL.md' && a.isSkillFile) ||
      a.name.localeCompare(b.name));
    for (const child of children) {
      if (child.children) sortTree(child.children);
    }
  }

  sortTree(root);
  return root;
}

export function analyzeSkillStructure(entries, skillDir = '') {
  const prefix = skillDir ? skillDir.replace(/\/+$/, '') + '/' : '';
  const files = entries.filter(entry => entry.type === 'blob' && entry.path.startsWith(prefix))
    .map(entry => entry.path.slice(prefix.length));
  const nonScriptInScriptsDir = /\.(?:md|mdx|txt|json|yaml|yml|toml|lock|csv|svg|png|jpe?g|webp|gif|pdf)$/i;
  const scripts = files.filter(path => /\.(?:sh|bash|zsh|py|mjs|cjs|js|ts|ps1|bat|cmd|rb|pl)$/i.test(path) ||
    (/(?:^|\/)scripts\//i.test(path) && !nonScriptInScriptsDir.test(path)));
  const extensions = scripts.map(path => posix.extname(path).slice(1).toLowerCase()).filter(Boolean);
  return {
    fileCount: files.length,
    scriptCount: scripts.length,
    scriptExts: [...new Set(extensions)].sort().slice(0, 4),
    scriptFiles: scripts.slice(0, 12),
    hasScripts: scripts.length > 0,
    hasReferences: files.some(path => /(?:^|\/)(?:references|docs)\//i.test(path)),
    hasAssets: files.some(path => /(?:^|\/)(?:assets|resources|templates)\//i.test(path)),
    hasHooks: files.some(path => /(?:^|\/)(?:hooks\.json|hooks\/)/i.test(path)),
  };
}

const scriptPatterns = [
  ['network', '外网请求', /\b(?:curl\b|wget\b|fetch\s*\(|https?:\/\/|requests\.|urllib|axios)/i],
  ['shell', '命令执行', /\b(?:exec\s*\(|execSync|execFile|spawn\s*\(|os\.system|subprocess\.|eval\s*\(|(?:ba)?sh\s+-c)/i],
  ['env', '环境变量', /process\.env|os\.environ|os\.getenv|\$(?:GITHUB_TOKEN|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY|API_KEY)\b|\.env\b/],
  ['filesystem', '文件修改', /\b(?:rm\s+-rf|rmSync|unlink|writeFile|chmod|homedir\s*\()|~\//i],
];

export function analyzeScriptSignals(content, filePath = '') {
  const signals = [];
  if (!/\.mdx?$/i.test(filePath)) {
    const source = content.split(/\r?\n/, 1500);
    for (const [kind, label, pattern] of scriptPatterns) {
      const lines = [];
      let count = 0;
      source.forEach((line, index) => {
        if (!pattern.test(line)) return;
        count++;
        if (lines.length < 3) lines.push(index + 1);
      });
      if (count) signals.push({ kind, label, count, lines });
    }
  }
  return { filePath, signals };
}

export function computeLineDiff(localText, remoteText, { maxLines = 400 } = {}) {
  const split = text => text ? text.split(/\r?\n/) : [];
  const a = split(localText), b = split(remoteText);
  const large = a.length > 600 || b.length > 600;
  let start = 0, endA = a.length, endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) start++;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const m = endA - start, n = endB - start;
  const hunks = [];
  const limit = Number.isInteger(maxLines) ? Math.max(0, maxLines) : 400;
  let unchanged = start + a.length - endA;
  function emit(type, i, j) {
    if (hunks.length < limit) hunks.push({
      type, oldLine: type === 'add' ? null : i + 1, newLine: type === 'del' ? null : j + 1,
      text: type === 'add' ? b[j] : a[i],
    });
  }
  // Oversized unmatched middles are represented as one replacement.
  let dp;
  if (m <= 600 && n <= 600) {
    dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        dp[i][j] = a[start + i] === b[start + j] ? 1 + dp[i + 1][j + 1]
          : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    unchanged += dp[0][0];
  }
  const total = a.length + b.length - unchanged;
  const first = total > limit && (m || n) ? Math.max(0, start - Math.floor(limit / 4)) : 0;
  for (let k = first; k < start && hunks.length < limit; k++) emit('ctx', k, k);
  let i = 0, j = 0;
  while ((i < m || j < n) && hunks.length < limit) {
    if (dp && i < m && j < n && a[start + i] === b[start + j]) {
      emit('ctx', start + i++, start + j++);
    } else if (i < m && (!dp || j === n || dp[i + 1][j] >= dp[i][j + 1])) {
      emit('del', start + i++, null);
    } else {
      emit('add', null, start + j++);
    }
  }
  for (let k = 0; endA + k < a.length && hunks.length < limit; k++) emit('ctx', endA + k, endB + k);
  const added = b.length - unchanged, removed = a.length - unchanged;
  return { equal: !added && !removed, added, removed, unchanged,
    truncated: large || hunks.length < total, hunks };
}
