import { readFileSync } from 'node:fs';
import { createAiService } from './ai.mjs';
import { createGitHubClient } from './github.mjs';
import { computeLineDiff } from './frontmatter.mjs';
import { detectWorkspaceStack, inspectInstalledSkill, readInstalledSkillFile, scanInstalledSkills } from './installed-skills.mjs';
import { createTokenStore, resolveDataDir } from './token-store.mjs';
import { createUpdater } from './updater.mjs';

export function readPluginVersion() {
  try {
    return JSON.parse(readFileSync(new URL('../plugin.json', import.meta.url), 'utf8')).version || '0.1.0';
  } catch {
    return '0.1.0';
  }
}

const parseBool = value => value === true || value === 'true' || value === '1';

export function createSkillSearchService({
  env = process.env, version = env.SKILLSEARCH_VERSION || readPluginVersion(), standalone = false,
  tokenStore = createTokenStore({ dataDir: resolveDataDir(env) }),
  aiService, githubClient, updater, scanInstalled = scanInstalledSkills,
} = {}) {
  const aiClient = aiService ?? createAiService({ tokenStore, env });
  const ghClient = githubClient ?? createGitHubClient({ tokenStore, env, version, translateQuery: q => aiClient.translateQuery(q) });
  const updaterClient = updater ?? createUpdater({
    currentVersion: version, tokenStore, env,
    getAuth: () => tokenStore.getToken() || env.GITHUB_TOKEN || env.GH_TOKEN,
  });

  const parseWorkspaceUris = (args = {}) => {
    let workspaceUris = args.workspaceUris ?? (args.workspace ? [args.workspace] : []);
    if (typeof workspaceUris === 'string') {
      try { workspaceUris = JSON.parse(workspaceUris); } catch { workspaceUris = []; }
    }
    return workspaceUris;
  };

  const actions = {
    status: async (args = {}) => ({
      ...await ghClient.getStatus({ verifyUser: parseBool(args.verifyUser) }),
      ai: aiClient.getAiStatus(), version, standalone,
    }),
    search: (args = {}) => ghClient.searchSkills({
      ...args,
      query: args.query ?? args.q ?? '',
      noTranslate: parseBool(args.noTranslate),
      refresh: parseBool(args.refresh),
    }),
    installed: (args = {}) => scanInstalled({ env, workspaceUris: parseWorkspaceUris(args) }),
    installed_inspect: (args = {}) => inspectInstalledSkill({
      skillPath: args.skillPath, workspaceUris: parseWorkspaceUris(args), env,
    }),
    installed_file: (args = {}) => readInstalledSkillFile({
      skillPath: args.skillPath, filePath: args.path ?? args.filePath, workspaceUris: parseWorkspaceUris(args), env,
    }),
    library: () => tokenStore.getLibrary(),
    bookmarks_toggle: args => tokenStore.toggleBookmark(args.entry ?? args),
    recent: args => tokenStore.recordRecent(args.entry ?? args),
    recent_clear: () => tokenStore.clearRecent(),
    repo_skills_meta: args => ghClient.readSkillMetaBatch(args.owner, args.repo, args.paths, { ref: args.ref }),
    ai_test: args => aiClient.testConnection(args),
    workspace_recommend: (args = {}) => detectWorkspaceStack({ workspaceUris: parseWorkspaceUris(args) }),
    installed_diff: async args => {
      const options = { skillPath: args.skillPath, workspaceUris: parseWorkspaceUris(args), env };
      const local = args.localPath
        ? await readInstalledSkillFile({ ...options, filePath: args.localPath })
        : (await inspectInstalledSkill(options)).initialFile;
      const remotePath = args.remotePath ?? args.skillFilePath ?? args.path ?? local?.path;
      if (typeof local?.content !== 'string') throw Object.assign(new Error('Local text unavailable.'), { status: 422 });
      const remote = await ghClient.readRepoFile(args.owner, args.repo, remotePath, { ref: args.ref });
      if (typeof remote.content !== 'string') throw Object.assign(new Error('Remote text unavailable.'), { status: 422 });
      return {
        localPath: local.path,
        remotePath,
        remoteRef: args.ref || '',
        ...computeLineDiff(local.content, remote.content),
      };
    },
    repo: args => ghClient.inspectRepo(args.owner, args.repo, { ref: args.ref, preferredPath: args.preferredPath, pinCommit: parseBool(args.pinCommit) }),
    file: args => ghClient.readRepoFile(args.owner, args.repo, args.path, { ref: args.ref }),
    settings: args => ghClient.verifyAndSaveToken(args.token),
    update_status: (args = {}) => updaterClient.getStatus({ check: parseBool(args.check) }),
    update_check: (args = {}) => updaterClient.checkForUpdates({
      force: parseBool(args.force ?? true), repoOverride: args.repoOverride ?? args.repo,
    }),
    update_config: (args = {}) => Object.keys(args).length ? updaterClient.setUpdateConfig(args) : updaterClient.getUpdateConfig(),
    update_install: (args = {}) => updaterClient.installUpdate({
      expectedVersion: args.expectedVersion, repoOverride: args.repoOverride ?? args.repo,
    }),
    ai_status: () => aiClient.getAiStatus(),
    ai_config: (args = {}) => aiClient.setAiConfig({ ...args, clearKey: args.clearKey === true }),
    ai_summarize: async args => {
      let content = typeof args.content === 'string' ? args.content : '';
      let frontmatter = args.frontmatter && typeof args.frontmatter === 'object' ? args.frontmatter : {};
      if (!content && !parseBool(args.local) && args.owner && args.repo && args.path) {
        const loaded = await ghClient.readRepoFile(args.owner, args.repo, args.path, { ref: args.ref });
        content = loaded.content || '';
        if (loaded.frontmatter) frontmatter = loaded.frontmatter;
      }
      return aiClient.summarizeSkill({
        owner: args.owner,
        repo: args.repo,
        skillName: args.skillName,
        skillPath: args.path || args.skillPath,
        description: args.description,
        frontmatter,
        content,
        summary: args.summary,
      });
    },
  };
  return { actions, version, ghClient };
}
