import { constants } from 'node:fs';
import { lstat, open, opendir, readFile, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGitHubRepo } from './updater.mjs';
import { analyzeScriptSignals, analyzeSkillStructure, buildFileTree, parseSkillFrontmatter } from './frontmatter.mjs';

const MAX_LOCAL_FILE_SIZE = 512 * 1024;
const MAX_LOCAL_ENTRIES = 200;
const SKIP_DIRS = new Set(['.git', 'node_modules', '__pycache__', '.DS_Store']);

function localError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function isWithinRoot(rootReal, targetReal) {
  const rel = relative(rootReal, targetReal);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

async function resolveVerifiedInstalledSkill(skillPath, options) {
  const target = resolve(String(skillPath || ''));
  const { skills } = await scanInstalledSkills(options);
  const matched = skills.find(s => resolve(s.skillPath) === target);
  if (!matched) {
    throw localError(404, 'INSTALLED_SKILL_NOT_FOUND', '未找到对应的已安装 Skill，或路径不在已安装目录内。');
  }
  const rootReal = await realpath(matched.skillPath);
  return { skill: matched, rootReal };
}

async function collectLocalEntries(rootReal, currentDir = rootReal, depth = 0, out = []) {
  if (depth > 6 || out.length >= MAX_LOCAL_ENTRIES) return { entries: out, truncated: out.length >= MAX_LOCAL_ENTRIES };
  let truncated = false;
  let dir;
  try {
    dir = await opendir(currentDir);
  } catch {
    return { entries: out, truncated };
  }
  for await (const entry of dir) {
    if (SKIP_DIRS.has(entry.name)) continue;
    if (out.length >= MAX_LOCAL_ENTRIES) {
      truncated = true;
      break;
    }
    const full = join(currentDir, entry.name);
    let real;
    let st;
    try {
      real = await realpath(full);
      if (!isWithinRoot(rootReal, real)) continue;
      st = await stat(real);
    } catch {
      continue;
    }
    const rel = relative(rootReal, full).split(sep).join('/');
    if (!rel) continue;
    if (st.isDirectory()) {
      out.push({ path: rel, type: 'tree', size: 0 });
      const nested = await collectLocalEntries(rootReal, full, depth + 1, out);
      if (nested.truncated) truncated = true;
    } else if (st.isFile()) {
      out.push({ path: rel, type: 'blob', size: st.size });
    }
  }
  return { entries: out, truncated };
}

async function readLocalFileWithin(rootReal, relPath) {
  const clean = String(relPath || '').replace(/^\/+/, '');
  if (!clean || clean.includes('\\') || clean.split('/').includes('..')) {
    throw localError(400, 'INVALID_PATH', '无效的本地文件路径。');
  }
  const full = resolve(rootReal, clean);
  if (!isWithinRoot(rootReal, full)) {
    throw localError(403, 'FORBIDDEN_PATH', '禁止访问 Skill 目录之外的文件。');
  }
  let real;
  let st;
  try {
    real = await realpath(full);
    if (!isWithinRoot(rootReal, real)) {
      throw localError(403, 'FORBIDDEN_PATH', '禁止访问 Skill 目录之外的符号链接。');
    }
    st = await stat(real);
  } catch (err) {
    if (err.status) throw err;
    throw localError(404, 'NOT_FOUND', '本地文件不存在。');
  }
  if (!st.isFile()) {
    throw localError(400, 'IS_DIRECTORY', '请求路径是目录，不是文件。');
  }
  const result = {
    path: clean,
    ref: 'local',
    size: st.size,
    content: null,
    tooLarge: false,
    isBinary: false,
    htmlUrl: null,
    rawUrl: null,
  };
  if (st.size > MAX_LOCAL_FILE_SIZE) return { ...result, tooLarge: true };
  const buffer = await readFile(real);
  if (buffer.subarray(0, 8192).includes(0)) return { ...result, isBinary: true };
  result.content = buffer.toString('utf8');
  result.signals = analyzeScriptSignals(result.content, clean).signals;
  if (/\.mdx?$/i.test(clean)) Object.assign(result, parseSkillFrontmatter(result.content));
  return result;
}

async function readManifest(dir) {
  for (const filename of ['SKILL.md', 'skill.md']) {
    let file;
    try {
      const flags = constants.O_RDONLY | (constants.O_NONBLOCK || 0);
      file = await open(join(dir, filename), flags);
      if (!(await file.stat()).isFile()) continue;
      const buffer = Buffer.alloc(16 * 1024);
      const { bytesRead } = await file.read(buffer);
      return parseSkillFrontmatter(buffer.toString('utf8', 0, bytesRead)).frontmatter;
    } catch {
      // The manifest may be missing, inaccessible, or linked elsewhere.
    } finally {
      await file?.close();
    }
  }
}

async function readSmallJson(path) {
  let file;
  try {
    file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const info = await file.stat();
    if (!info.isFile() || info.size > 65536) return {};
    const buffer = Buffer.alloc(info.size);
    const { bytesRead } = await file.read(buffer);
    return JSON.parse(buffer.toString('utf8', 0, bytesRead)) ?? {};
  } catch {
    return {};
  } finally {
    await file?.close();
  }
}

async function readProvenance(dir, frontmatter) {
  const meta = await readSmallJson(join(dir, '.skillsearch-source.json'));
  const pair = meta.owner && meta.repo ? meta.owner + '/' + meta.repo : '';
  const sourceRepo = [meta.sourceRepo, meta.fullName, pair, frontmatter.repository, frontmatter.repo, frontmatter.source]
    .filter(value => typeof value === 'string').map(value => parseGitHubRepo(value.trim())).find(Boolean) || '';
  const path = typeof meta.skillFilePath === 'string' ? meta.skillFilePath.trim() : '';
  const sourceSkillPath = path.length <= 500 && !/[\\\x00-\x1f]/.test(path) &&
    path.split('/').every(part => part && part !== '.' && part !== '..') ? path : '';
  const commitSha = typeof meta.commitSha === 'string' && /^[a-f0-9]{7,40}$/i.test(meta.commitSha) ? meta.commitSha : '';
  const sourceRef = typeof meta.ref === 'string' && meta.ref.length <= 256 &&
    !/[\s\x00-\x1f\x7f-\x9f]|\.\./.test(meta.ref) ? meta.ref : '';
  return { sourceRepo, sourceSkillPath, sourceRef, commitSha };
}

export async function scanInstalledSkills({ globalDir, extraGlobalDirs = [], workspaceUris = [], env = process.env } = {}) {
  const home = env.HOME || env.USERPROFILE || homedir();
  const codexHome = env.CODEX_HOME ? resolve(env.CODEX_HOME) : join(home, '.codex');
  const globals = globalDir === undefined ? [
    { dir: join(home, '.gemini/config/skills'), host: 'antigravity' },
    { dir: join(codexHome, 'skills'), host: 'codex' },
    { dir: join(home, '.claude/skills'), host: 'claude' },
  ] : [{ dir: globalDir, host: 'antigravity' }];
  const roots = new Map();
  for (const item of [...globals, ...extraGlobalDirs]) {
    const dir = typeof item === 'string' ? item : item.dir;
    roots.set(resolve(dir), { scope: 'global', host: item.host || 'global' });
  }
  for (const uri of Array.isArray(workspaceUris) ? workspaceUris : []) {
    if (typeof uri !== 'string') continue;
    try {
      const workspace = uri.startsWith('file:') ? fileURLToPath(uri) : uri;
      if (!isAbsolute(workspace)) continue;
      for (const parent of ['.agents', '.agent']) {
        const dir = resolve(workspace, parent);
        if ((await lstat(dir).catch(() => null))?.isDirectory()) roots.set(join(dir, 'skills'), { scope: 'workspace', host: 'workspace' });
      }
    } catch {
      // Ignore invalid workspace URIs.
    }
  }
  const skills = [];
  const names = new Map();
  const byRepo = {};
  for (const [root, { scope, host }] of roots) {
    try {
      if (!(await lstat(root)).isDirectory()) continue;
      let scanned = 0;
      for await (const entry of await opendir(root)) {
        if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
        if (++scanned > 200) break;
        const path = join(root, entry.name);
        if (entry.isSymbolicLink() && !(await stat(path).catch(() => null))?.isDirectory()) continue;
        const frontmatter = await readManifest(path);
        if (!frontmatter) continue;
        const name = typeof frontmatter.name === 'string' && frontmatter.name.trim() || entry.name;
        const description = typeof frontmatter.description === 'string' ? frontmatter.description.trim() : '';
        const provenance = await readProvenance(path, frontmatter);
        const skill = { dirName: entry.name, name, scope, host, path, skillPath: path, description, frontmatter, ...provenance };
        skills.push(skill);
        if (skill.sourceRepo) (byRepo[skill.sourceRepo.toLowerCase()] ??= []).push(skill);
        for (const alias of [name, entry.name]) {
          const key = alias.toLowerCase();
          if (!names.has(key)) names.set(key, new Set());
          names.get(key).add(scope);
        }
      }
    } catch {
      // A skill root may disappear or be unreadable.
    }
  }
  return { skills, byRepo, byName: Object.fromEntries([...names].map(([key, scopes]) => [key, [...scopes]])) };
}

export async function inspectInstalledSkill({ skillPath, globalDir, extraGlobalDirs = [], workspaceUris = [], env = process.env } = {}) {
  const { skill, rootReal } = await resolveVerifiedInstalledSkill(skillPath, { globalDir, extraGlobalDirs, workspaceUris, env });
  const { entries, truncated } = await collectLocalEntries(rootReal);
  const tree = buildFileTree(entries);
  const summary = analyzeSkillStructure(entries);
  const skillFile = entries.find(e => e.type === 'blob' && e.path === 'SKILL.md')?.path
    || entries.find(e => e.type === 'blob' && e.path === 'skill.md')?.path
    || '';
  const initialFile = skillFile ? await readLocalFileWithin(rootReal, skillFile) : null;
  const frontmatter = initialFile?.frontmatter || skill.frontmatter || {};
  const hostLabel = skill.scope === 'workspace' ? '当前项目' : skill.host;
  return {
    local: true,
    fullName: skill.name || skill.dirName,
    owner: skill.host || skill.scope,
    repo: skill.dirName,
    skillPath: skill.skillPath,
    scope: skill.scope,
    host: skill.host,
    sourceRepo: skill.sourceRepo || '',
    sourceRef: skill.sourceRef || '',
    sourceSkillPath: skill.sourceSkillPath || '',
    commitSha: skill.commitSha || '',
    ref: `已安装 · ${hostLabel}`,
    description: skill.description || frontmatter.description || '',
    url: '',
    stars: null,
    forks: null,
    skills: skillFile ? [{
      skillFilePath: skillFile,
      skillDir: '',
      dirName: skill.dirName,
      frontmatter,
      hasFrontmatter: Boolean(initialFile?.hasFrontmatter),
      summary,
      tree,
    }] : [],
    repoSummary: summary,
    tree,
    treeTruncated: truncated,
    initialFile,
  };
}

export async function readInstalledSkillFile({ skillPath, filePath, globalDir, extraGlobalDirs = [], workspaceUris = [], env = process.env } = {}) {
  const { rootReal } = await resolveVerifiedInstalledSkill(skillPath, { globalDir, extraGlobalDirs, workspaceUris, env });
  return readLocalFileWithin(rootReal, filePath);
}

export async function detectWorkspaceStack({ workspaceUris = [] } = {}) {
  const roots = new Set(), chips = new Map();
  function add(label, category, reason) {
    const id = label.toLowerCase().replaceAll('.', '').replaceAll(' ', '-');
    if (!chips.has(id) && chips.size < 8) chips.set(id, { id, label, query: label, category, reason });
  }
  for (const uri of Array.isArray(workspaceUris) ? workspaceUris : []) {
    if (typeof uri !== 'string') continue;
    try {
      const path = uri.startsWith('file:') ? fileURLToPath(uri) : uri;
      if (!isAbsolute(path)) continue;
      const root = await realpath(path);
      if (roots.has(root)) continue;
      const files = new Set();
      let github = false;
      for await (const entry of await opendir(root)) {
        if (entry.isFile()) files.add(entry.name);
        if (entry.name === '.github' && entry.isDirectory()) github = true;
      }
      roots.add(root);
      const pkg = files.has('package.json') ? await readSmallJson(join(root, 'package.json')) : {};
      const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies };
      for (const [label, dep, config, category = 'frontend'] of [
        ['Next.js', 'next', 'next'], ['React', 'react'], ['Vue', 'vue'], ['Vite', 'vite', 'vite'],
        ['Tailwind', 'tailwindcss', 'tailwind'], ['Playwright', '@playwright/test', 'playwright', 'testing'],
        ['Express', 'express', '', 'backend'], ['Vitest', 'vitest', '', 'testing'],
      ]) {
        const match = config && [...files].find(name => name.startsWith(config + '.config.'));
        if (match || Object.hasOwn(deps, dep) || (config && Object.hasOwn(deps, config))) {
          add(label, category, match || 'package.json · ' + dep);
        }
      }
      for (const [file, label, category] of [
        ['pyproject.toml', 'Python', 'backend'], ['Cargo.toml', 'Rust', 'backend'],
        ['go.mod', 'Go', 'backend'], ['Dockerfile', 'Docker', 'devops'],
      ]) {
        if (files.has(file)) add(label, category, file);
      }
      if (github && (await lstat(join(root, '.github/workflows')).catch(() => null))?.isDirectory()) {
        add('GitHub Actions', 'devops', '.github/workflows');
      }
      if (files.has('package.json')) add('Node.js', 'backend', 'package.json');
    } catch {
      // Ignore inaccessible workspaces and non-local URIs.
    }
  }
  return { workspaceCount: roots.size, recommendations: [...chips.values()] };
}
