import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildLocalSummary, createAiService, validateAiBaseUrl } from '../lib/ai.mjs';
import { createGitHubClient } from '../lib/github.mjs';
import { containsCjk, translateQueryHeuristic } from '../lib/query-translator.mjs';
import { createTokenStore } from '../lib/token-store.mjs';
import { createMcpServer } from '../mcp/server.mjs';

test('translates natural-language Chinese requests into concise English GitHub keywords', () => {
  assert.equal(containsCjk('playwright e2e'), false);
  assert.equal(containsCjk('帮我找前端动画设计'), true);

  const en = translateQueryHeuristic('react tailwind');
  assert.equal(en.changed, false);

  const ui = translateQueryHeuristic('帮我找一个能做前端设计和动效的 skill');
  assert.equal(ui.changed, true);
  assert.equal(ui.method, 'dictionary');
  assert.doesNotMatch(ui.translated, /[\u3400-\u9fff]/);
  assert.match(ui.translated, /frontend|design|animation/);
  assert.equal(ui.suggestedCategory, 'frontend');

  const mixed = translateQueryHeuristic('把 pdf 表格转成 markdown 文档');
  assert.equal(mixed.changed, true);
  assert.match(mixed.translated, /^pdf\b/);
  assert.ok(mixed.keywords.length <= 3);
});

test('GitHub search auto-translates Chinese queries, retries fallback on zero hits, and honors noTranslate', async () => {
  const seenQueries = [];
  const client = createGitHubClient({
    env: {},
    execGhImpl: async () => { throw new Error('no gh'); },
    fetchImpl: async input => {
      const url = new URL(input);
      const q = url.searchParams.get('q') || '';
      seenQueries.push(q);
      if (q.includes('e2e') && q.includes('playwright') && q.includes('screenshot')) {
        return Response.json({ total_count: 0, items: [] });
      }
      return Response.json({
        total_count: 1,
        items: [{ full_name: 'org/playwright-skill', stargazers_count: 120, default_branch: 'main' }],
      });
    },
  });

  const translated = await client.searchSkills({ query: '帮我做端到端测试和截图' });
  assert.equal(translated.items[0].fullName, 'org/playwright-skill');
  assert.ok(translated.queryTranslation);
  assert.equal(translated.queryTranslation.original, '帮我做端到端测试和截图');
  assert.doesNotMatch(translated.queryTranslation.effective, /[\u3400-\u9fff]/);
  assert.ok(seenQueries.some(q => /playwright/i.test(q)));

  const raw = await client.searchSkills({ query: '前端测试', noTranslate: true });
  assert.equal(raw.queryTranslation, undefined);
  assert.ok(seenQueries.at(-1).includes('前端测试'));
});

test('AI service validates base URLs, translates with LLM + fallback, summarizes skills and caches', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'skillsearch-ai-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tokenStore = createTokenStore({ dataDir: dir });

  assert.equal(validateAiBaseUrl('http://127.0.0.1:11434/v1'), 'http://127.0.0.1:11434/v1');
  assert.throws(() => validateAiBaseUrl('http://example.com/v1'), { code: 'INVALID_AI_URL' });
  assert.throws(() => validateAiBaseUrl('https://user:pass@api.openai.com/v1'), { code: 'INVALID_AI_URL' });

  const localBrief = buildLocalSummary({
    skillName: 'pdf-tools',
    content: '---\nname: pdf-tools\ndescription: Extract text and tables from PDF files.\n---\n# PDF Tools\n## Usage\n## Scripts\n',
    summary: { fileCount: 5, scriptCount: 2, scriptExts: ['py'], hasScripts: true, hasReferences: true, hasHooks: false },
  });
  assert.equal(localBrief.mode, 'local');
  assert.match(localBrief.headline, /Extract text/);
  assert.match(localBrief.caution, /可执行脚本/);

  let calls = 0;
  const ai = createAiService({
    tokenStore,
    env: {},
    fetchImpl: async (url, init) => {
      calls++;
      const body = JSON.parse(init.body);
      if (url.includes('/chat/completions') && body.messages[0].content.includes('GitHub search keywords')) {
        return Response.json({
          choices: [{ message: { content: '{"query":"meeting transcription notes","fallback":"transcription","category":"ai","reason":"会议转写整理"}' } }],
        });
      }
      return Response.json({
        choices: [{ message: { content: '```json\n{"headline":"用于自动化提取 PDF 表格与文本","bullets":["支持批量解析 PDF","内置 Python 抽取脚本"],"bestFor":"处理扫描或复杂排版 PDF 时","caution":"含 2 个 Python 脚本，建议审查"}\n```' } }],
      });
    },
  });

  // Unconfigured summary returns local brief without calling network
  const unconfigured = await ai.summarizeSkill({ owner: 'a', repo: 'b', skillPath: 'SKILL.md', content: '# Demo\nHello world' });
  assert.equal(unconfigured.mode, 'local');
  assert.equal(calls, 0);

  // Configure OpenAI-compatible provider
  const status = ai.setAiConfig({
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    apiKey: 'sk-test1234567890',
    autoSummary: false,
  });
  assert.equal(status.configured, true);
  assert.equal(status.maskedKey, 'sk-t••••7890');

  // AI Chinese -> English query translation
  const tr = await ai.translateQuery('帮我把会议录音整理成带待办事项的文档');
  assert.equal(tr.method, 'ai');
  assert.equal(tr.translated, 'meeting transcription notes');
  assert.equal(tr.reason, '会议转写整理');

  // AI Chinese summary + cache hit on second call
  const s1 = await ai.summarizeSkill({ owner: 'org', repo: 'pdf', skillPath: 'SKILL.md', content: '# PDF\nExtract tables' });
  assert.equal(s1.mode, 'ai');
  assert.equal(s1.cached, false);
  assert.match(s1.headline, /PDF/);
  const callsAfterFirst = calls;
  const s2 = await ai.summarizeSkill({ owner: 'org', repo: 'pdf', skillPath: 'SKILL.md', content: '# PDF\nExtract tables' });
  assert.equal(s2.cached, true);
  assert.equal(calls, callsAfterFirst);

  // MCP server exposes skillsearch_ai_summarize cleanly
  const mcp = createMcpServer({ tokenStore, aiService: ai, env: {} });
  const res = await mcp.handleMessage({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'skillsearch_ai_summarize', arguments: { owner: 'org', repo: 'pdf', path: 'SKILL.md', content: '# PDF\nExtract tables' } },
  });
  assert.equal(res.result.structuredContent.mode, 'ai');
  assert.equal(res.result.structuredContent.cached, true);
});

test('AI connection test merges temporary options and scopes credentials to the saved URL', async () => {
  const requests = [];
  const ai = createAiService({
    env: {}, tokenStore: { getSettings: () => ({ aiApiKey: 'saved', aiModel: 'default' }) },
    fetchImpl: async (url, options) => {
      requests.push(options);
      return Response.json({ choices: [{ message: { content: ' OK ' } }] });
    },
  });
  const result = await ai.testConnection({ model: ' demo ', apiKey: '' });
  assert.equal(result.ok, true);
  assert.equal(result.model, 'demo');
  assert.equal(result.reply, 'OK');
  assert.ok(result.latencyMs >= 0);
  assert.equal(requests[0].headers.Authorization, 'Bearer saved');
  const body = JSON.parse(requests[0].body);
  assert.equal(body.max_tokens, 16);
  assert.equal(body.messages.at(-1).content, 'Reply with OK.');
  await ai.testConnection({ baseUrl: 'https://example.org/v1' });
  assert.equal(requests[1].headers.Authorization, undefined);
  assert.equal(ai.getAiStatus().model, 'default');
  await assert.rejects(ai.testConnection({ provider: 'invalid' }), { status: 400 });
  await assert.rejects(ai.testConnection({ baseUrl: 'http://example.org' }), { status: 400 });
});
