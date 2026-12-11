import { constants } from 'node:fs';
import { lstat, open, opendir, readFile, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeSkillStructure, buildFileTree, parseSkillFrontmatter } from './frontmatter.mjs';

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

export async function scanInstalledSkills({ globalDir, extraGlobalDirs = [], workspaceUris = [], env = process.env } = {}) {
  const home = env.HOME || env.USERPROFILE || homedir();
  const globals = globalDir === undefined ? [
    { dir: join(home, '.gemini/config/skills'), host: 'antigravity' },
    { dir: join(home, '.codex/skills'), host: 'codex' },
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
        skills.push({ dirName: entry.name, name, scope, host, path, skillPath: path, description, frontmatter });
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
  return { skills, byName: Object.fromEntries([...names].map(([key, scopes]) => [key, [...scopes]])) };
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
