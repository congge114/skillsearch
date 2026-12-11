/**
 * Zero-dependency Chinese-to-English query translator for GitHub Agent Skills (SKILL.md) discovery.
 * Converts natural-language Chinese needs into concise high-recall English keywords while
 * preserving explicit technical ASCII tokens.
 */

const CJK_RE = /[\u3400-\u9fff]/;

// Ordered phrase/keyword table (longest match first at runtime).
// Keep English outputs concise (1-2 strong GitHub search terms per concept).
const DICTIONARY = [
  // Frontend & Design
  ['前端设计', 'frontend design', 'frontend'],
  ['界面设计', 'ui design', 'frontend'],
  ['网页设计', 'web design', 'frontend'],
  ['交互设计', 'ux interaction', 'frontend'],
  ['设计系统', 'design system', 'frontend'],
  ['响应式布局', 'responsive css', 'frontend'],
  ['深色模式', 'dark mode', 'frontend'],
  ['暗黑模式', 'dark mode', 'frontend'],
  ['微交互', 'animation micro-interaction', 'frontend'],
  ['动效', 'animation motion', 'frontend'],
  ['动画', 'animation', 'frontend'],
  ['组件库', 'ui components', 'frontend'],
  ['样式', 'css tailwind', 'frontend'],
  ['排版', 'typography layout', 'frontend'],
  ['图标', 'svg icon', 'frontend'],
  ['原型图', 'wireframe prototype', 'frontend'],
  ['落地页', 'landing page', 'frontend'],
  ['前端', 'frontend', 'frontend'],
  ['页面', 'web ui', 'frontend'],
  ['网页', 'web', 'frontend'],
  ['界面', 'ui', 'frontend'],
  ['配色', 'color theme', 'frontend'],
  ['主题', 'theme', 'frontend'],
  ['可视化', 'visualization chart', 'frontend'],
  ['图表', 'chart diagram', 'frontend'],
  ['流程图', 'mermaid diagram', 'frontend'],
  ['架构图', 'architecture diagram', 'frontend'],
  ['思维导图', 'mindmap diagram', 'frontend'],

  // Testing, QA & Browser Automation
  ['端到端测试', 'playwright e2e', 'testing'],
  ['端到端', 'e2e playwright', 'testing'],
  ['单元测试', 'unit test', 'testing'],
  ['集成测试', 'integration test', 'testing'],
  ['回归测试', 'regression test', 'testing'],
  ['自动化测试', 'test automation', 'testing'],
  ['压力测试', 'load testing', 'testing'],
  ['性能测试', 'performance benchmark', 'testing'],
  ['安全审计', 'security audit', 'testing'],
  ['漏洞扫描', 'security vulnerability', 'testing'],
  ['代码审查', 'code review', 'testing'],
  ['代码评审', 'code review', 'testing'],
  ['代码质量', 'code quality lint', 'testing'],
  ['找bug', 'debug bug', 'testing'],
  ['排查bug', 'debug troubleshoot', 'testing'],
  ['查bug', 'debug bug', 'testing'],
  ['修bug', 'debug fix', 'testing'],
  ['浏览器自动化', 'browser playwright', 'testing'],
  ['网页抓取', 'web scraping', 'testing'],
  ['爬虫', 'scraper crawl', 'testing'],
  ['截图', 'screenshot browser', 'testing'],
  ['测试', 'testing', 'testing'],
  ['调试', 'debug', 'testing'],
  ['重构', 'refactor', 'testing'],
  ['性能优化', 'performance optimize', 'testing'],

  // Backend, API & Data
  ['数据库迁移', 'database migration', 'backend'],
  ['数据库设计', 'database schema', 'backend'],
  ['数据库', 'database sql', 'backend'],
  ['接口文档', 'openapi swagger', 'backend'],
  ['接口', 'api', 'backend'],
  ['后端', 'backend api', 'backend'],
  ['微服务', 'microservice', 'backend'],
  ['鉴权', 'auth oauth', 'backend'],
  ['认证', 'authentication', 'backend'],
  ['支付', 'stripe payment', 'backend'],
  ['缓存', 'redis cache', 'backend'],
  ['队列', 'queue worker', 'backend'],
  ['数据分析', 'data analysis', 'backend'],
  ['数据清洗', 'data cleaning', 'backend'],
  ['表格', 'xlsx spreadsheet', 'all'],

  // DevOps, Git & Infra
  ['提交信息', 'git commit', 'devops'],
  ['代码提交', 'git commit', 'devops'],
  ['合并请求', 'pull request', 'devops'],
  ['版本发布', 'release changelog', 'devops'],
  ['更新日志', 'changelog release', 'devops'],
  ['持续集成', 'ci github-actions', 'devops'],
  ['自动化部署', 'deploy ci-cd', 'devops'],
  ['容器化', 'docker container', 'devops'],
  ['容器', 'docker', 'devops'],
  ['部署', 'deploy', 'devops'],
  ['运维', 'devops', 'devops'],
  ['监控', 'observability monitoring', 'devops'],
  ['日志', 'logging', 'devops'],
  ['服务器', 'server linux', 'devops'],
  ['脚本', 'shell script', 'devops'],
  ['命令行', 'cli terminal', 'devops'],
  ['终端', 'terminal shell', 'devops'],
  ['分支', 'git branch', 'devops'],

  // AI, Agents & Prompting
  ['多智能体', 'multi-agent swarm', 'ai'],
  ['智能体', 'agent', 'ai'],
  ['工作流', 'workflow automation', 'ai'],
  ['提示词', 'prompt engineering', 'ai'],
  ['知识库', 'rag knowledge', 'ai'],
  ['向量检索', 'rag vector', 'ai'],
  ['记忆', 'memory context', 'ai'],
  ['插件开发', 'plugin extension', 'ai'],
  ['技能编写', 'skill creator', 'ai'],
  ['写skill', 'skill creator', 'ai'],
  ['做skill', 'skill creator', 'ai'],
  ['创建skill', 'skill creator', 'ai'],
  ['评测', 'eval benchmark', 'ai'],
  ['大模型', 'llm', 'ai'],

  // Documents, Office & Productivity
  ['幻灯片', 'pptx slides', 'all'],
  ['演示文稿', 'pptx presentation', 'all'],
  ['文档处理', 'docx pdf', 'all'],
  ['文档', 'docs markdown', 'all'],
  ['笔记', 'notes obsidian', 'all'],
  ['会议纪要', 'meeting notes', 'all'],
  ['待办事项', 'todo task', 'all'],
  ['项目管理', 'project management', 'all'],
  ['需求文档', 'prd specification', 'all'],
  ['产品需求', 'prd product', 'all'],
  ['技术方案', 'rfc architecture', 'all'],
  ['简历', 'resume cv', 'all'],
  ['邮件', 'email gmail', 'all'],
  ['日历', 'calendar schedule', 'all'],
  ['日程', 'calendar schedule', 'all'],
  ['周报', 'report summary', 'all'],
  ['日报', 'daily report', 'all'],
  ['翻译', 'translate i18n', 'all'],
  ['国际化', 'i18n localization', 'all'],
  ['写作', 'writing copywriting', 'all'],
  ['文案', 'copywriting marketing', 'all'],
  ['润色', 'editing proofreading', 'all'],
  ['论文', 'academic paper latex', 'all'],
  ['学术', 'academic research', 'all'],
  ['文献', 'literature citation', 'all'],
  ['调研', 'research', 'all'],
  ['搜索', 'search', 'all'],

  // Media, Mobile & Platforms
  ['视频剪辑', 'video ffmpeg', 'all'],
  ['视频生成', 'video generation', 'all'],
  ['视频', 'video ffmpeg', 'all'],
  ['音频', 'audio speech', 'all'],
  ['语音转文字', 'transcription whisper', 'all'],
  ['配音', 'tts voice', 'all'],
  ['图片处理', 'image sharp', 'all'],
  ['图片生成', 'image generation', 'all'],
  ['图片', 'image', 'all'],
  ['绘图', 'image diagram', 'all'],
  ['海报', 'poster design', 'frontend'],
  ['浏览器插件', 'chrome extension', 'frontend'],
  ['桌面应用', 'electron desktop', 'frontend'],
  ['小程序', 'miniprogram wechat', 'frontend'],
  ['苹果开发', 'ios swift', 'frontend'],
  ['安卓开发', 'android kotlin', 'frontend'],
  ['移动端', 'mobile flutter', 'frontend'],
  ['游戏开发', 'game unity godot', 'all'],
  ['合集', 'awesome collection', 'collections'],
  ['精选', 'awesome', 'collections'],
  ['金融', 'finance stock', 'all'],
  ['股票', 'stock finance', 'all'],
  ['法律', 'legal contract', 'all'],
  ['财务', 'accounting finance', 'all'],
  ['营销', 'marketing seo', 'all'],
  ['社媒', 'social media', 'all'],
  ['小红书', 'social media content', 'all'],
  ['公众号', 'wechat article', 'all'],
  ['飞书', 'feishu lark', 'all'],
  ['钉钉', 'dingtalk', 'all'],
  ['微信', 'wechat', 'all'],
];

const SORTED_DICT = [...DICTIONARY].sort((a, b) => b[0].length - a[0].length);

const NOISE_ASCII = new Set(['skill', 'skills', 'agent', 'agents', 'help', 'find', 'search', 'best', 'good', 'use', 'with', 'for', 'the', 'and']);

export function containsCjk(text) {
  return CJK_RE.test(String(text ?? ''));
}

export function noTranslation(original) {
  return { original, translated: original, fallbackQuery: '', changed: false, method: 'none', keywords: [], suggestedCategory: null };
}

export function translateQueryHeuristic(rawQuery) {
  const original = String(rawQuery ?? '').trim();
  if (!original || !containsCjk(original)) {
    return noTranslation(original);
  }

  // Extract explicit ASCII technical terms first (e.g., react, playwright, pdf, next.js)
  const rawAscii = original.match(/[A-Za-z][A-Za-z0-9.+#-]{1,24}/g) || [];
  const asciiTerms = [];
  const seen = new Set();

  function addTerm(term) {
    const clean = term.trim().toLowerCase();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    asciiTerms.push(clean);
  }

  for (const token of rawAscii) {
    const lower = token.toLowerCase();
    if (!NOISE_ASCII.has(lower)) addTerm(lower);
  }

  // Match Chinese phrases longest-first without double-consuming matched spans
  let remaining = original.toLowerCase();
  const mappedTerms = [];
  const categoryVotes = new Map();

  for (const [zh, en, cat] of SORTED_DICT) {
    if (!remaining.includes(zh)) continue;
    remaining = remaining.split(zh).join(' ');
    if (cat && cat !== 'all') {
      categoryVotes.set(cat, (categoryVotes.get(cat) || 0) + 1);
    }
    for (const part of en.split(/\s+/)) {
      const clean = part.trim().toLowerCase();
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      mappedTerms.push(clean);
    }
  }

  // Prioritize explicit ASCII technical terms + top mapped terms, capped to 3-4 words for GitHub recall
  const combined = [...asciiTerms, ...mappedTerms];
  if (!combined.length) {
    return noTranslation(original);
  }

  const primary = combined.slice(0, 3);
  const fallback = combined.slice(0, Math.min(2, primary.length));
  const translated = primary.join(' ');
  const fallbackQuery = fallback.join(' ') !== translated ? fallback.join(' ') : primary[0];

  let suggestedCategory = null;
  let maxVotes = 0;
  for (const [cat, votes] of categoryVotes) {
    if (votes > maxVotes) {
      maxVotes = votes;
      suggestedCategory = cat;
    }
  }

  return {
    original,
    translated,
    fallbackQuery: fallbackQuery === translated ? '' : fallbackQuery,
    changed: translated.toLowerCase() !== original.toLowerCase(),
    method: 'dictionary',
    keywords: primary,
    suggestedCategory,
  };
}
