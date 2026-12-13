/**
 * Zero-dependency optional AI service for SkillSearch:
 * 1. On-demand concise Chinese summaries of SKILL.md (with instant structured local fallback when unconfigured).
 * 2. Semantic Chinese-to-English GitHub search query translation (with instant dictionary fallback).
 *
 * Supports OpenAI-compatible endpoints (OpenAI, DeepSeek, OpenRouter, Ollama, LM Studio),
 * Google Gemini REST API, and Anthropic Messages API.
 */
import { createHash } from 'node:crypto';
import { parseSkillFrontmatter } from './frontmatter.mjs';
import { maskToken } from './token-store.mjs';
import { containsCjk, noTranslation, translateQueryHeuristic } from './query-translator.mjs';

const PROVIDERS = new Set(['openai', 'gemini', 'anthropic']);
const DEFAULT_BASE_URLS = {
  openai: 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  anthropic: 'https://api.anthropic.com/v1',
};
const DEFAULT_MODELS = {
  openai: 'gpt-4o-mini',
  gemini: 'gemini-2.5-flash',
  anthropic: 'claude-3-5-haiku-latest',
};

const MODEL_APIS = {
  openai: {
    label: 'AI 接口',
    request: (base, { model, apiKey }, system, user, maxTokens) => ({
      url: /\/chat\/completions$/i.test(base) ? base : `${base}/chat/completions`,
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
      body: { model, temperature: 0.1, max_tokens: maxTokens,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }] },
    }),
    parse: data => String(data?.choices?.[0]?.message?.content ?? ''),
  },
  gemini: {
    label: 'Gemini API ',
    request: (base, { model, apiKey }, system, user, maxTokens) => ({
      url: `${base}/models/${encodeURIComponent(model)}:generateContent`,
      headers: apiKey ? { 'x-goog-api-key': apiKey } : {},
      body: {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { temperature: 0.1, maxOutputTokens: maxTokens },
      },
    }),
    parse: data => (data?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join(''),
  },
  anthropic: {
    label: 'Anthropic API ',
    request: (base, { model, apiKey }, system, user, maxTokens) => ({
      url: `${base}/messages`,
      headers: { 'anthropic-version': '2023-06-01', ...(apiKey && { 'x-api-key': apiKey }) },
      body: { model, max_tokens: maxTokens, temperature: 0.1, system, messages: [{ role: 'user', content: user }] },
    }),
    parse: data => (data?.content || []).filter(c => c.type === 'text').map(c => c.text).join(''),
  },
};

function requestError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function isLoopbackHost(hostname) {
  return ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(hostname.toLowerCase());
}

export function validateAiBaseUrl(rawUrl) {
  const value = String(rawUrl ?? '').trim().replace(/\/+$/, '');
  if (!value) return '';
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw requestError(400, 'INVALID_AI_URL', 'AI 接口地址格式无效。');
  }
  if (parsed.username || parsed.password) {
    throw requestError(400, 'INVALID_AI_URL', 'AI 接口地址不能包含内嵌账号密码。');
  }
  const isLoopback = isLoopbackHost(parsed.hostname);
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw requestError(400, 'INVALID_AI_URL', 'AI 接口地址仅支持 HTTPS 或本机 loopback (http://127.0.0.1 / localhost)。');
  }
  return value;
}

function isLoopbackUrl(url) {
  try {
    const parsed = new URL(url);
    return isLoopbackHost(parsed.hostname);
  } catch {
    return false;
  }
}

function parseJsonObject(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return null;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  const candidate = (fenced ? fenced[1] : raw).trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function extractHeadings(markdown, limit = 4) {
  const headings = [];
  for (const line of String(markdown || '').split(/\r?\n/)) {
    const match = /^#{1,3}\s+(.+)$/.exec(line.trim());
    if (!match) continue;
    const text = match[1].replace(/[*`[\]]/g, '').trim();
    if (!text || text.length > 64) continue;
    if (!headings.includes(text)) headings.push(text);
    if (headings.length >= limit) break;
  }
  return headings;
}

function extractFirstParagraph(markdown) {
  const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
  const buf = [];
  let inFence = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (/^(?:```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (!line) {
      if (buf.length) break;
      continue;
    }
    if (/^(?:#{1,6}\s|[-*+]\s|\d+\.\s|>\s|\|)/.test(line)) {
      if (buf.length) break;
      continue;
    }
    buf.push(line);
    if (buf.join(' ').length >= 180) break;
  }
  const text = buf.join(' ').replace(/[`*_]/g, '').trim();
  return text.length > 180 ? `${text.slice(0, 180)}…` : text;
}

export function buildLocalSummary({ skillName = '', description = '', frontmatter = {}, content = '', summary = null } = {}) {
  const parsed = content ? parseSkillFrontmatter(content) : { frontmatter: {}, body: '' };
  const mergedFm = { ...(parsed.frontmatter || {}), ...(frontmatter || {}) };
  const fmDesc = typeof mergedFm?.description === 'string' ? mergedFm.description.trim() : '';
  const body = parsed.hasFrontmatter ? parsed.body : String(content || '');
  const firstPara = extractFirstParagraph(body);
  const headline = fmDesc || description || firstPara || `${skillName || '该 Skill'} 暂无详细描述，请直接查看下方 SKILL.md 正文。`;

  const headings = extractHeadings(body, 4);
  const bullets = [];
  if (headings.length) {
    bullets.push(`核心章节：${headings.join(' / ')}`);
  }
  if (summary && typeof summary.fileCount === 'number') {
    if (summary.hasScripts) {
      const exts = summary.scriptExts?.length ? `（${summary.scriptExts.join(' / ')}）` : '';
      bullets.push(`包含 ${summary.scriptCount} 个可执行脚本${exts}，共 ${summary.fileCount} 个文件。`);
    } else {
      bullets.push(`纯指令文档型 Skill（无可执行脚本），共 ${summary.fileCount} 个文件。`);
    }
  }
  if (summary?.hasReferences) {
    bullets.push('附带参考资料目录（references/docs），适合作为规范或模板库。');
  }
  if (!bullets.length && firstPara && firstPara !== headline) {
    bullets.push(firstPara);
  }

  let caution = '未检测到脚本或 hooks，安装前快速核对触发词与指令即可。';
  if (summary?.hasScripts || summary?.hasHooks) {
    caution = '包含可执行脚本或 hooks 配置，安装前建议审查脚本内容及外网访问行为。';
  }

  return {
    mode: 'local',
    configured: false,
    headline: headline.length > 180 ? `${headline.slice(0, 180)}…` : headline,
    bullets: bullets.slice(0, 3),
    bestFor: typeof mergedFm?.name === 'string' && mergedFm.name
      ? `需要「${mergedFm.name}」相关工作流时可按需触发。`
      : '适合需要该仓库对应工作流与提示规范的场景。',
    caution,
    model: '',
  };
}

export function createAiService({
  tokenStore,
  fetchImpl = globalThis.fetch,
  env = process.env,
} = {}) {
  const translateCache = new Map();
  const summaryCache = new Map();

  function putLru(map, key, value, max = 60) {
    map.delete(key);
    map.set(key, value);
    if (map.size > max) map.delete(map.keys().next().value);
  }

  function resolveEffectiveConfig() {
    const settings = tokenStore?.getSettings ? tokenStore.getSettings() : {};
    const autoSummary = Boolean(settings.aiAutoSummary);

    function makeConfig(source, provider, baseUrl, model, apiKey) {
      return {
        configured: source !== 'none', source, provider, autoSummary, apiKey,
        baseUrl: baseUrl || DEFAULT_BASE_URLS[provider], model: model || DEFAULT_MODELS[provider],
      };
    }

    const saved = key => typeof settings[key] === 'string' ? settings[key].trim() : '';
    const savedProvider = PROVIDERS.has(settings.aiProvider) ? settings.aiProvider : 'openai';
    const savedBase = saved('aiBaseUrl');
    const savedModel = saved('aiModel');
    const savedKey = saved('aiApiKey');
    if (savedKey || (savedBase && isLoopbackUrl(savedBase))) {
      return makeConfig(savedKey ? 'settings' : 'local', savedProvider, savedBase, savedModel, savedKey);
    }

    const envValue = key => String(env[key] || '').trim();
    const envProvider = envValue('SKILLSEARCH_AI_PROVIDER').toLowerCase();
    const envBase = envValue('SKILLSEARCH_AI_BASE_URL');
    const envModel = envValue('SKILLSEARCH_AI_MODEL');
    const envKey = envValue('SKILLSEARCH_AI_API_KEY');
    if (envKey || (envBase && isLoopbackUrl(envBase))) {
      const provider = PROVIDERS.has(envProvider) ? envProvider : 'openai';
      return makeConfig(envKey ? 'env' : 'local', provider, envBase, envModel, envKey);
    }
    for (const [provider, key] of [['openai', 'OPENAI_API_KEY'], ['gemini', 'GEMINI_API_KEY'], ['anthropic', 'ANTHROPIC_API_KEY']]) {
      if (env[key]) {
        const base = envBase || (provider === 'openai' && env.OPENAI_BASE_URL);
        return makeConfig('env', provider, base, envModel, env[key].trim());
      }
    }
    return makeConfig('none', savedProvider, savedBase, savedModel, '');
  }

  function getAiStatus() {
    const cfg = resolveEffectiveConfig();
    return {
      configured: cfg.configured,
      source: cfg.source,
      provider: cfg.provider,
      baseUrl: cfg.baseUrl,
      model: cfg.model,
      maskedKey: maskToken(cfg.apiKey),
      autoSummary: cfg.autoSummary,
    };
  }

  function setAiConfig({ provider, baseUrl, model, apiKey, clearKey = false, autoSummary } = {}) {
    const patch = {};
    if (provider !== undefined) {
      const clean = String(provider).trim().toLowerCase();
      if (clean && !PROVIDERS.has(clean)) {
        throw requestError(400, 'INVALID_AI_PROVIDER', '不支持的 AI 服务类型。');
      }
      patch.aiProvider = clean || 'openai';
    }
    if (baseUrl !== undefined) {
      patch.aiBaseUrl = validateAiBaseUrl(baseUrl);
    }
    if (model !== undefined) {
      const cleanModel = String(model).trim().slice(0, 120);
      patch.aiModel = cleanModel;
    }
    if (clearKey) {
      patch.aiApiKey = '';
    } else if (typeof apiKey === 'string' && apiKey.trim()) {
      patch.aiApiKey = apiKey.trim();
    } else if (provider !== undefined || baseUrl !== undefined) {
      const old = resolveEffectiveConfig();
      const nextProvider = patch.aiProvider ?? old.provider;
      const nextBase = (patch.aiBaseUrl ?? old.baseUrl) || DEFAULT_BASE_URLS[nextProvider];
      if (nextProvider !== old.provider || validateAiBaseUrl(nextBase) !== validateAiBaseUrl(old.baseUrl)) {
        patch.aiApiKey = '';
      }
    }
    if (typeof autoSummary === 'boolean') {
      patch.aiAutoSummary = autoSummary;
    }
    tokenStore?.updateSettings?.(patch);
    translateCache.clear();
    summaryCache.clear();
    return getAiStatus();
  }

  async function callModel(cfg, { systemPrompt, userPrompt, maxTokens = 260, timeoutMs = 15_000 }) {
    const base = validateAiBaseUrl(cfg.baseUrl);
    if (!base) throw requestError(400, 'AI_UNCONFIGURED', '未配置 AI 接口地址。');
    const adapter = MODEL_APIS[cfg.provider];
    const { url, headers, body } = adapter.request(base, cfg, systemPrompt, userPrompt, maxTokens);
    let res;
    try {
      res = await fetchImpl(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
        signal: AbortSignal.timeout(timeoutMs), body: JSON.stringify(body),
      });
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
        throw requestError(504, 'AI_TIMEOUT', 'AI 服务响应超时。');
      }
      throw requestError(502, 'AI_UNAVAILABLE', '无法连接到 AI 服务。');
    }
    if (!res.ok) throw requestError(res.status, 'AI_REQUEST_FAILED', `${adapter.label}返回 HTTP ${res.status}`);
    return adapter.parse(await res.json()).trim();
  }

  async function testConnection(override = {}) {
    const saved = resolveEffectiveConfig();
    const clean = key => typeof override[key] === 'string' ? override[key].trim() : '';
    const provider = clean('provider').toLowerCase() || saved.provider;
    if (!PROVIDERS.has(provider)) throw requestError(400, 'INVALID_AI_PROVIDER', '不支持的 AI 服务类型。');
    const sameProvider = provider === saved.provider;
    const baseUrl = validateAiBaseUrl(clean('baseUrl') || (sameProvider ? saved.baseUrl : DEFAULT_BASE_URLS[provider]));
    const model = clean('model').slice(0, 120) || (sameProvider ? saved.model : DEFAULT_MODELS[provider]);
    // Keep saved credentials scoped to the configured endpoint.
    const reuse = sameProvider && baseUrl === validateAiBaseUrl(saved.baseUrl);
    const apiKey = override.clearKey === true ? '' : clean('apiKey') || (reuse ? saved.apiKey : '');
    const start = Date.now();
    const reply = await callModel({ provider, baseUrl, model, apiKey }, {
      systemPrompt: 'Reply with OK.', userPrompt: 'Reply with OK.', maxTokens: 16, timeoutMs: 8000,
    });
    return { ok: true, provider, model, baseUrl, latencyMs: Date.now() - start, reply };
  }

  async function translateQuery(rawQuery) {
    const original = String(rawQuery ?? '').trim();
    if (!original || !containsCjk(original)) {
      return { ...noTranslation(original), reason: '' };
    }

    const cfg = resolveEffectiveConfig();
    const cacheKey = `${cfg.configured ? `${cfg.provider}:${cfg.model}` : 'dict'}:${original}`;
    if (translateCache.has(cacheKey)) return translateCache.get(cacheKey);

    const heuristic = translateQueryHeuristic(original);
    if (!cfg.configured) {
      putLru(translateCache, cacheKey, heuristic);
      return heuristic;
    }

    try {
      const text = await callModel(cfg, {
        systemPrompt: [
          'You convert Chinese user requests into concise English GitHub search keywords for finding Agent Skills (SKILL.md repositories).',
          'Return ONLY strict JSON: {"query":"2-3 concise English keywords","fallback":"1-2 broader English keywords","category":"all|frontend|backend|testing|devops|ai|collections","reason":"short Chinese summary <= 15 chars"}.',
          'Rules: output pure English ASCII keywords in query/fallback, no quotes/operators, omit generic words like "skill" or "agent" unless core to the topic.',
        ].join(' '),
        userPrompt: original,
        maxTokens: 120,
        timeoutMs: 4500,
      });
      const parsed = parseJsonObject(text);
      const cleanEn = s => String(s ?? '')
        .replace(/[^\x20-\x7e]/g, ' ')
        .replace(/["'`]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .split(' ')
        .slice(0, 4)
        .join(' ');
      const translated = cleanEn(parsed?.query);
      if (translated && /[A-Za-z]{2,}/.test(translated)) {
        const fallbackQuery = cleanEn(parsed?.fallback);
        const validCats = new Set(['all', 'frontend', 'backend', 'testing', 'devops', 'ai', 'collections']);
        const result = {
          original,
          translated,
          fallbackQuery: fallbackQuery && fallbackQuery.toLowerCase() !== translated.toLowerCase()
            ? fallbackQuery
            : (heuristic.translated !== translated ? heuristic.translated : ''),
          changed: true,
          method: 'ai',
          keywords: translated.toLowerCase().split(' '),
          suggestedCategory: validCats.has(parsed?.category) && parsed.category !== 'all'
            ? parsed.category
            : heuristic.suggestedCategory,
          reason: typeof parsed?.reason === 'string' ? parsed.reason.trim().slice(0, 30) : '',
        };
        putLru(translateCache, cacheKey, result);
        return result;
      }
    } catch {
      // Gracefully fall back to heuristic dictionary without slowing or failing search.
    }

    putLru(translateCache, cacheKey, heuristic);
    return heuristic;
  }

  async function summarizeSkill({ owner = '', repo = '', skillName = '', skillPath = '', description = '', frontmatter = {}, content = '', summary = null } = {}) {
    const local = buildLocalSummary({ skillName, description, frontmatter, content, summary });
    const cfg = resolveEffectiveConfig();
    if (!cfg.configured) {
      return { ...local, cached: false };
    }

    const digest = createHash('sha256')
      .update(`${owner}/${repo}:${skillPath}:${cfg.provider}:${cfg.model}:${String(content || '').slice(0, 4000)}`)
      .digest('hex')
      .slice(0, 16);
    if (summaryCache.has(digest)) {
      return { ...summaryCache.get(digest), cached: true };
    }

    const snippet = String(content || '').slice(0, 4500);
    const structNote = summary
      ? `文件数: ${summary.fileCount}, 可执行脚本数: ${summary.scriptCount} (${(summary.scriptExts || []).join('/') || '无'}), hooks: ${Boolean(summary.hasHooks)}, 参考文档: ${Boolean(summary.hasReferences)}`
      : '未知';

    try {
      const text = await callModel(cfg, {
        systemPrompt: [
          '你是资深开发者助手，专门用简洁准确的简体中文解读 GitHub Agent Skill（SKILL.md）。',
          '严格只返回 JSON 对象：{"headline":"一句话中文定位(<=32字)","bullets":["核心能力1(<=36字)","核心能力2(<=36字)","核心能力3(<=36字)"],"bestFor":"适用场景(<=42字)","caution":"依赖/脚本/安全注意点(<=42字)"}。',
          '禁止编造未出现的功能，语言克制、客观、高信息密度。',
        ].join(' '),
        userPrompt: [
          `仓库：${owner}/${repo}`,
          `Skill 名称：${skillName || '未知'}`,
          `路径：${skillPath || 'SKILL.md'}`,
          `仓库简介：${description || '无'}`,
          `结构信息：${structNote}`,
          '--- 内容节选 ---',
          snippet || '(无正文)',
        ].join('\n'),
        maxTokens: 320,
        timeoutMs: 15_000,
      });

      const parsed = parseJsonObject(text);
      if (parsed && typeof parsed.headline === 'string' && parsed.headline.trim()) {
        const result = {
          mode: 'ai',
          configured: true,
          headline: parsed.headline.trim().slice(0, 120),
          bullets: Array.isArray(parsed.bullets)
            ? parsed.bullets.map(b => String(b || '').trim()).filter(Boolean).slice(0, 4)
            : local.bullets,
          bestFor: typeof parsed.bestFor === 'string' && parsed.bestFor.trim()
            ? parsed.bestFor.trim().slice(0, 140)
            : local.bestFor,
          caution: typeof parsed.caution === 'string' && parsed.caution.trim()
            ? parsed.caution.trim().slice(0, 140)
            : local.caution,
          model: `${cfg.provider}/${cfg.model}`,
          cached: false,
        };
        putLru(summaryCache, digest, result);
        return result;
      }
      if (text) {
        const result = {
          mode: 'ai',
          configured: true,
          headline: text.split(/\r?\n/)[0].slice(0, 120),
          bullets: text.split(/\r?\n/).slice(1).map(s => s.replace(/^[-*•\d.]+\s*/, '').trim()).filter(Boolean).slice(0, 3),
          bestFor: local.bestFor,
          caution: local.caution,
          model: `${cfg.provider}/${cfg.model}`,
          cached: false,
        };
        putLru(summaryCache, digest, result);
        return result;
      }
    } catch (error) {
      return {
        ...local,
        configured: true,
        aiError: error.message || 'AI 简介生成失败，已回退为本地结构速览。',
        cached: false,
      };
    }

    return { ...local, configured: true, cached: false };
  }

  return { getAiStatus, setAiConfig, testConnection, translateQuery, summarizeSkill };
}
