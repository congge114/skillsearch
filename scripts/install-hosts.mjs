#!/usr/bin/env node
import { chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_DIR = resolve(SCRIPT_DIR, '..');

const BUNDLE_FILES = ['plugin.json', 'package.json', 'README.md', '.mcp.json'];
const BUNDLE_DIRS = ['assets', 'lib', 'mcp', 'sidecars', 'skills', 'scripts', '.codex-plugin', '.claude-plugin', '.agents'];

function atomicWriteText(targetPath, content) {
  mkdirSync(dirname(targetPath), { recursive: true });
  const tmp = join(dirname(targetPath), `.skillsearch-${randomUUID()}.tmp`);
  try {
    writeFileSync(tmp, content, { mode: existsSync(targetPath) ? statSync(targetPath).mode & 0o777 : 0o600 });
    renameSync(tmp, targetPath);
  } finally {
    rmSync(tmp, { force: true });
  }
}

function escapeTomlString(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

// Mask strings and comments while tracking multiline values. A line resembling
// a table header inside a prompt or nested array is ordinary configuration data.
function stripTomlSections(content) {
  const section = /^\s*\[(.+?)\]\s*(?:#.*)?$/;
  const owned = /^(?:["']?marketplaces["']?\s*\.\s*["']?skillsearch-local["']?|["']?plugins["']?\s*\.\s*["']skillsearch@skillsearch-local["'])$/;
  let quote = '', depth = 0, skipping = false;
  const kept = [];
  for (const line of content.match(/[^\n]*\n|[^\n]+$/g) || []) {
    const header = !quote && !depth && section.exec(line.trimEnd());
    if (header) skipping = owned.test(header[1].trim());
    if (!skipping) kept.push(line);
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quote) {
        if (c === '\\' && quote[0] === '"') i++;
        else if (line.startsWith(quote, i)) {
          i += quote.length - 1;
          if (quote.length === 3) while (line[i + 1] === quote[0]) i++;
          quote = '';
        }
      } else if (c === '#') break;
      else if (c === '"' || c === "'") {
        quote = line.startsWith(c.repeat(3), i) ? c.repeat(3) : c;
        i += quote.length - 1;
      } else if (c === '[' || c === '{') depth++;
      else if (c === ']' || c === '}') depth--;
    }
  }
  return kept.join('');
}

export function upsertCodexConfigToml(existingContent, marketplaceDir) {
  const cleaned = stripTomlSections(existingContent || '');
  const block = [
    '[marketplaces.skillsearch-local]',
    'source_type = "local"',
    `source = "${escapeTomlString(marketplaceDir)}"`,
    '',
    '[plugins."skillsearch@skillsearch-local"]',
    'enabled = true',
  ].join('\n');
  return cleaned + (cleaned && !cleaned.endsWith('\n') ? '\n' : '') + block + '\n';
}

export function removeCodexConfigToml(existingContent) {
  const cleaned = stripTomlSections(existingContent || '');
  return cleaned;
}

export function upsertJsonMcpServer(existingJson, serverEntryPath, nodeCommand = 'node') {
  const root = existingJson && typeof existingJson === 'object' && !Array.isArray(existingJson)
    ? { ...existingJson }
    : {};
  const mcpServers = root.mcpServers && typeof root.mcpServers === 'object' && !Array.isArray(root.mcpServers)
    ? { ...root.mcpServers }
    : {};
  mcpServers.skillsearch = {
    command: nodeCommand,
    args: [serverEntryPath],
  };
  root.mcpServers = mcpServers;
  return root;
}

export function removeJsonMcpServer(existingJson) {
  if (!existingJson || typeof existingJson !== 'object' || Array.isArray(existingJson)) return existingJson;
  const root = { ...existingJson };
  if (root.mcpServers && typeof root.mcpServers === 'object' && !Array.isArray(root.mcpServers)) {
    const nextServers = { ...root.mcpServers };
    delete nextServers.skillsearch;
    root.mcpServers = nextServers;
  }
  return root;
}

function copyBundle(sourceDir, targetDir) {
  mkdirSync(dirname(targetDir), { recursive: true });
  const tmpDir = `${targetDir}.tmp.${process.pid}.${Date.now()}`;
  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true });
  try {
    for (const file of BUNDLE_FILES) {
      const src = join(sourceDir, file);
      if (existsSync(src)) copyFileSync(src, join(tmpDir, file));
    }
    for (const dir of BUNDLE_DIRS) {
      const src = join(sourceDir, dir);
      if (existsSync(src)) cpSync(src, join(tmpDir, dir), { recursive: true });
    }
    for (const exe of ['scripts/cli.mjs', 'scripts/install.sh', 'scripts/uninstall.sh', 'scripts/install-hosts.mjs', 'mcp/server.mjs']) {
      const p = join(tmpDir, exe);
      if (existsSync(p)) {
        try { chmodSync(p, 0o755); } catch {}
      }
    }
    const backup = targetDir + '.bak.' + randomUUID();
    const existing = lstatSync(targetDir, { throwIfNoEntry: false });
    if (existing) renameSync(targetDir, backup);
    try {
      renameSync(tmpDir, targetDir);
    } catch (error) {
      if (existing) renameSync(backup, targetDir);
      throw error;
    }
    if (existing) rmSync(backup, { recursive: true, force: true });
  } catch (err) {
    rmSync(tmpDir, { recursive: true, force: true });
    throw err;
  }
}

function isSymlink(path) {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

function removeInstalledPath(targetPath, label) {
  if (!existsSync(targetPath) && !isSymlink(targetPath)) return;
  rmSync(targetPath, { recursive: true, force: true });
  console.log(`Removed ${label}: ${targetPath}`);
}

function installDir(sourceDir, targetDir, mode) {
  mkdirSync(dirname(targetDir), { recursive: true });
  if (mode === 'symlink') {
    rmSync(targetDir, { recursive: true, force: true });
    symlinkSync(sourceDir, targetDir, process.platform === 'win32' ? 'junction' : 'dir');
    return;
  }
  copyBundle(sourceDir, targetDir);
}

function installSkillFolder(sourceSkillDir, targetSkillDir, mode) {
  mkdirSync(dirname(targetSkillDir), { recursive: true });
  rmSync(targetSkillDir, { recursive: true, force: true });
  if (mode === 'symlink') {
    symlinkSync(sourceSkillDir, targetSkillDir, process.platform === 'win32' ? 'junction' : 'dir');
  } else {
    cpSync(sourceSkillDir, targetSkillDir, { recursive: true });
  }
}

function resolveClaudeDesktopConfigPath(home, env = process.env) {
  if (process.platform === 'darwin') {
    return join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
  }
  if (process.platform === 'win32') {
    return join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'Claude', 'claude_desktop_config.json');
  }
  return join(env.XDG_CONFIG_HOME || join(home, '.config'), 'Claude', 'claude_desktop_config.json');
}

function backupOnce(filePath) {
  if (!existsSync(filePath)) return;
  const bakPath = `${filePath}.skillsearch.bak`;
  if (!existsSync(bakPath)) {
    try { copyFileSync(filePath, bakPath); } catch {}
  }
}

function readJsonSafe(filePath) {
  if (!existsSync(filePath)) return {};
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    throw new Error(`Refusing to overwrite invalid JSON config: ${filePath}`);
  }
}

export function installAntigravity({ repoDir = REPO_DIR, targetDir, mode = 'copy', home = homedir() } = {}) {
  const dest = targetDir || join(home, '.gemini', 'config', 'plugins', 'skillsearch');
  installDir(repoDir, dest, mode);
  console.log(`${mode === 'symlink' ? 'Linked' : 'Installed'} Antigravity plugin -> ${dest}`);
  return dest;
}

export function installCodex({ repoDir = REPO_DIR, mode = 'copy', home = homedir(), env = process.env } = {}) {
  const codexHome = env.CODEX_HOME ? resolve(env.CODEX_HOME) : join(home, '.codex');
  const marketplaceDir = join(codexHome, 'plugins', 'local', 'skillsearch-marketplace');
  const pluginDest = join(marketplaceDir, 'plugins', 'skillsearch');
  const marketJsonPath = join(marketplaceDir, '.agents', 'plugins', 'marketplace.json');

  installDir(repoDir, pluginDest, mode);
  mkdirSync(dirname(marketJsonPath), { recursive: true });
  copyFileSync(join(repoDir, '.agents', 'plugins', 'marketplace.json'), marketJsonPath);

  const configPath = join(codexHome, 'config.toml');
  const currentToml = existsSync(configPath) ? readFileSync(configPath, 'utf8') : '';
  backupOnce(configPath);
  atomicWriteText(configPath, upsertCodexConfigToml(currentToml, marketplaceDir));

  const skillDest = join(codexHome, 'skills', 'skillsearch');
  installSkillFolder(join(repoDir, 'skills', 'skillsearch'), skillDest, mode);

  console.log(`${mode === 'symlink' ? 'Linked' : 'Installed'} Codex plugin & sidebar marketplace -> ${pluginDest}`);
  console.log(`Updated Codex config -> ${configPath}`);
  console.log(`Installed Codex skill -> ${skillDest}`);
  return { marketplaceDir, pluginDest, configPath, skillDest };
}

export function installClaude({ repoDir = REPO_DIR, mode = 'copy', home = homedir(), env = process.env } = {}) {
  const claudeDir = join(home, '.claude');
  const pluginDest = join(claudeDir, 'plugins', 'skillsearch');
  const skillDest = join(claudeDir, 'skills', 'skillsearch');
  const serverPath = join(pluginDest, 'mcp', 'server.mjs');
  const updatedConfigs = [resolveClaudeDesktopConfigPath(home, env)];
  const codeConfig = join(home, '.claude.json');
  if (existsSync(codeConfig)) updatedConfigs.push(codeConfig);

  const writes = new Map([
    [pluginDest, stage => installDir(repoDir, stage, mode)],
    [skillDest, stage => installSkillFolder(join(repoDir, 'skills', 'skillsearch'), stage, mode)],
  ]);
  for (const path of updatedConfigs) {
    const config = readJsonSafe(path);
    if (!config || typeof config !== 'object' || Array.isArray(config) ||
        ('mcpServers' in config && (!config.mcpServers || typeof config.mcpServers !== 'object' || Array.isArray(config.mcpServers)))) {
      throw new Error('Invalid MCP configuration: ' + path);
    }
    const json = JSON.stringify(upsertJsonMcpServer(config, serverPath), null, 2);
    writes.set(path, stage => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(stage, json + '\n', { mode: existsSync(path) ? statSync(path).mode & 0o777 : 0o600 });
    });
  }
  const changes = [];
  try {
    for (const [path, prepare] of writes) {
      const stage = path + '.' + randomUUID();
      const change = { path, stage, backup: stage + '.old', saved: false, installed: false };
      changes.push(change);
      prepare(stage);
    }
    for (const path of updatedConfigs) backupOnce(path);
    for (const change of changes) {
      if (existsSync(change.path) || isSymlink(change.path)) {
        renameSync(change.path, change.backup);
        change.saved = true;
      }
      renameSync(change.stage, change.path);
      change.installed = true;
    }
  } catch (error) {
    for (const change of changes.reverse()) {
      if (change.installed) rmSync(change.path, { recursive: true, force: true });
      if (change.saved) renameSync(change.backup, change.path);
    }
    throw error;
  } finally {
    for (const change of changes) rmSync(change.stage, { recursive: true, force: true });
  }
  for (const change of changes) if (change.saved) rmSync(change.backup, { recursive: true, force: true });

  console.log(`${mode === 'symlink' ? 'Linked' : 'Installed'} Claude plugin & MCP Apps server -> ${pluginDest}`);
  console.log(`Installed Claude skill -> ${skillDest}`);
  for (const cfg of updatedConfigs) console.log(`Updated Claude MCP config -> ${cfg}`);
  return { pluginDest, skillDest, updatedConfigs };
}

export function uninstallAntigravity({ targetDir, keepData = false, home = homedir() } = {}) {
  const dest = targetDir || join(home, '.gemini', 'config', 'plugins', 'skillsearch');
  removeInstalledPath(dest, 'Antigravity plugin');
  if (!keepData) {
    removeInstalledPath(join(home, '.gemini', 'antigravity', 'plugin_data', 'skillsearch'), 'plugin data directory');
  }
}

export function uninstallCodex({ home = homedir(), env = process.env } = {}) {
  const codexHome = env.CODEX_HOME ? resolve(env.CODEX_HOME) : join(home, '.codex');
  removeInstalledPath(join(codexHome, 'plugins', 'local', 'skillsearch-marketplace'), 'Codex marketplace plugin');
  removeInstalledPath(join(codexHome, 'skills', 'skillsearch'), 'Codex skill');
  const configPath = join(codexHome, 'config.toml');
  if (existsSync(configPath)) {
    const nextToml = removeCodexConfigToml(readFileSync(configPath, 'utf8'));
    atomicWriteText(configPath, nextToml);
    console.log(`Cleaned Codex config: ${configPath}`);
  }
}

export function uninstallClaude({ home = homedir(), env = process.env } = {}) {
  const claudeDir = join(home, '.claude');
  removeInstalledPath(join(claudeDir, 'plugins', 'skillsearch'), 'Claude plugin');
  removeInstalledPath(join(claudeDir, 'skills', 'skillsearch'), 'Claude skill');
  for (const cfg of [resolveClaudeDesktopConfigPath(home, env), join(home, '.claude.json')]) {
    if (!existsSync(cfg)) continue;
    try {
      const next = removeJsonMcpServer(readJsonSafe(cfg));
      atomicWriteText(cfg, `${JSON.stringify(next, null, 2)}\n`);
      console.log(`Cleaned Claude MCP config: ${cfg}`);
    } catch {
      // Leave unparseable config untouched.
    }
  }
}

function parseCli(argv) {
  const opts = {
    action: 'install',
    mode: 'copy',
    targetDir: '',
    keepData: false,
    hosts: new Set(),
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--uninstall') opts.action = 'uninstall';
    else if (arg === '--symlink') opts.mode = 'symlink';
    else if (arg === '--keep-data') opts.keepData = true;
    else if (arg === '--target') opts.targetDir = argv[++i] || '';
    else if (arg === '--antigravity') opts.hosts.add('antigravity');
    else if (arg === '--codex') opts.hosts.add('codex');
    else if (arg === '--claude') opts.hosts.add('claude');
    else if (arg === '--all') {
      opts.hosts.add('antigravity');
      opts.hosts.add('codex');
      opts.hosts.add('claude');
    } else if (arg === '-h' || arg === '--help') opts.help = true;
    else throw new Error(`Unknown option: ${arg}`);
  }
  if (opts.hosts.size === 0) opts.hosts.add('antigravity');
  return opts;
}

function printHelp() {
  console.log(`Usage:
  node scripts/install-hosts.mjs [--antigravity] [--codex] [--claude] [--all] [--symlink] [--target <dir>]
  node scripts/install-hosts.mjs --uninstall [--antigravity] [--codex] [--claude] [--all] [--keep-data] [--target <dir>]`);
}

function isDirectRun() {
  if (!process.argv[1]) return false;
  const norm = p => {
    try { return realpathSync(p); } catch { return resolve(p); }
  };
  return norm(process.argv[1]) === norm(fileURLToPath(import.meta.url));
}

if (isDirectRun()) {
  try {
    const opts = parseCli(process.argv.slice(2));
    if (opts.help) {
      printHelp();
      process.exit(0);
    }
    if (!existsSync(join(REPO_DIR, 'plugin.json'))) {
      throw new Error(`plugin.json not found in ${REPO_DIR}`);
    }
    if (opts.action === 'uninstall') {
      if (opts.hosts.has('antigravity')) uninstallAntigravity({ targetDir: opts.targetDir, keepData: opts.keepData });
      if (opts.hosts.has('codex')) uninstallCodex();
      if (opts.hosts.has('claude')) uninstallClaude();
    } else {
      if (opts.hosts.has('antigravity')) installAntigravity({ targetDir: opts.targetDir, mode: opts.mode });
      if (opts.hosts.has('codex')) installCodex({ mode: opts.mode });
      if (opts.hosts.has('claude')) installClaude({ mode: opts.mode });
      console.log('');
      console.log('Next steps:');
      if (opts.hosts.has('antigravity')) {
        console.log('  - Antigravity: Open Customizations -> Plugins and ensure SkillSearch is enabled.');
      }
      if (opts.hosts.has('codex')) {
        console.log('  - Codex Desktop: Restart Codex to load SkillSearch in the left sidebar & thread panel.');
      }
      if (opts.hosts.has('claude')) {
        console.log('  - Claude Desktop / Claude Code: Restart Claude to enable the SkillSearch MCP App & skill.');
      }
    }
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}
