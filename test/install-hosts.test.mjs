import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  installAntigravity,
  installClaude,
  installCodex,
  removeCodexConfigToml,
  removeJsonMcpServer,
  uninstallAntigravity,
  uninstallClaude,
  uninstallCodex,
  upsertCodexConfigToml,
  upsertJsonMcpServer,
} from '../scripts/install-hosts.mjs';

test('upserts and removes Codex config.toml sections without altering unrelated entries', () => {
  const initial = [
    'model = "gpt-6.2-sol"',
    '',
    '[marketplaces.openai-bundled]',
    'source_type = "local"',
    'source = "/tmp/openai"',
    '',
    '[plugins."browser@openai-bundled"]',
    'enabled = true',
    '',
  ].join('\n');

  const added = upsertCodexConfigToml(initial, '/tmp/skillsearch-marketplace');
  assert.match(added, /model = "gpt-6\.2-sol"/);
  assert.match(added, /\[marketplaces\.openai-bundled\]/);
  assert.match(added, /\[marketplaces\.skillsearch-local\]/);
  assert.match(added, /source = "\/tmp\/skillsearch-marketplace"/);
  assert.match(added, /\[plugins\."skillsearch@skillsearch-local"\]\nenabled = true/);

  // Idempotent update replaces previous skillsearch path cleanly
  const updated = upsertCodexConfigToml(added, '/tmp/skillsearch-v2');
  assert.equal((updated.match(/\[marketplaces\.skillsearch-local\]/g) || []).length, 1);
  assert.match(updated, /source = "\/tmp\/skillsearch-v2"/);

  const removed = removeCodexConfigToml(updated);
  assert.doesNotMatch(removed, /skillsearch-local/);
  assert.match(removed, /\[marketplaces\.openai-bundled\]/);
  assert.match(removed, /\[plugins\."browser@openai-bundled"\]/);
});

test('upserts and removes Claude JSON mcpServers without clobbering sibling servers', () => {
  const initial = {
    theme: 'dark',
    mcpServers: {
      filesystem: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem'] },
    },
  };
  const next = upsertJsonMcpServer(initial, '/opt/skillsearch/mcp/server.mjs');
  assert.equal(next.theme, 'dark');
  assert.ok(next.mcpServers.filesystem);
  assert.deepEqual(next.mcpServers.skillsearch, {
    command: 'node',
    args: ['/opt/skillsearch/mcp/server.mjs'],
  });

  const removed = removeJsonMcpServer(next);
  assert.equal(removed.mcpServers.skillsearch, undefined);
  assert.ok(removed.mcpServers.filesystem);
});

test('installs and uninstalls Antigravity, Codex, and Claude bundles cleanly in isolated home', t => {
  const fakeHome = mkdtempSync(join(tmpdir(), 'skillsearch-hosts-'));
  t.after(() => rmSync(fakeHome, { recursive: true, force: true }));

  // Pre-seed Claude Code config and Codex config
  mkdirSync(join(fakeHome, '.codex'), { recursive: true });
  writeFileSync(join(fakeHome, '.codex', 'config.toml'), 'model = "gpt-6.2-sol"\n');
  writeFileSync(join(fakeHome, '.claude.json'), JSON.stringify({ mcpServers: { other: { command: 'echo' } } }));

  const env = { ...process.env, HOME: fakeHome, CODEX_HOME: join(fakeHome, '.codex'), XDG_CONFIG_HOME: join(fakeHome, '.config') };

  const agyDest = installAntigravity({ home: fakeHome });
  assert.ok(existsSync(join(agyDest, 'plugin.json')));
  assert.ok(existsSync(join(agyDest, '.codex-plugin', 'plugin.json')));

  const codexRes = installCodex({ home: fakeHome, env });
  assert.ok(existsSync(join(codexRes.marketplaceDir, '.agents', 'plugins', 'marketplace.json')));
  assert.ok(existsSync(join(codexRes.pluginDest, '.codex-plugin', 'plugin.json')));
  assert.ok(existsSync(join(codexRes.skillDest, 'SKILL.md')));
  assert.match(readFileSync(codexRes.configPath, 'utf8'), /\[plugins\."skillsearch@skillsearch-local"\]/);

  const claudeRes = installClaude({ home: fakeHome, env });
  assert.ok(existsSync(join(claudeRes.pluginDest, '.claude-plugin', 'plugin.json')));
  assert.ok(existsSync(join(claudeRes.skillDest, 'SKILL.md')));
  assert.ok(claudeRes.updatedConfigs.length >= 2);
  const claudeJson = JSON.parse(readFileSync(join(fakeHome, '.claude.json'), 'utf8'));
  assert.ok(claudeJson.mcpServers.other);
  assert.ok(claudeJson.mcpServers.skillsearch);

  uninstallAntigravity({ home: fakeHome });
  uninstallCodex({ home: fakeHome, env });
  uninstallClaude({ home: fakeHome, env });

  assert.equal(existsSync(agyDest), false);
  assert.equal(existsSync(codexRes.marketplaceDir), false);
  assert.doesNotMatch(readFileSync(codexRes.configPath, 'utf8'), /skillsearch-local/);
  assert.equal(existsSync(claudeRes.pluginDest), false);
  const afterClaude = JSON.parse(readFileSync(join(fakeHome, '.claude.json'), 'utf8'));
  assert.equal(afterClaude.mcpServers.skillsearch, undefined);
  assert.ok(afterClaude.mcpServers.other);
});

test('Codex config edits preserve comments, multiline prompt text and unrelated tables', () => {
  const prompt = 'instructions = """\n[marketplaces.skillsearch-local]\n\n\ntext\n"""\n';
  const profile = '[profiles.dev] # user profile\nmodel = "sample"\n';
  const original = prompt + '[marketplaces.skillsearch-local] # local\nsource = "old"\n' + profile;
  const updated = upsertCodexConfigToml(original, '/tmp/new');
  assert.equal(removeCodexConfigToml(updated), prompt + profile);
  assert.equal(upsertCodexConfigToml(updated, '/tmp/new'), updated);
});

test('Claude validates all configs before installing any component', t => {
  const home = mkdtempSync(join(tmpdir(), 'skillsearch-invalid-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  for (const invalid of ['{"mcpServers":', '[]', '{"mcpServers":"unexpected"}']) {
    writeFileSync(join(home, '.claude.json'), invalid);
    assert.throws(() => installClaude({ home, env: { APPDATA: home } }));
    assert.equal(readFileSync(join(home, '.claude.json'), 'utf8'), invalid);
    assert.equal(existsSync(join(home, '.claude')), false);
  }
});
