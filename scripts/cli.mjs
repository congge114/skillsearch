#!/usr/bin/env node
import { createSkillSearchService } from '../lib/service.mjs';

function parseArgs(argv) {
  const BOOL_FLAGS = new Set(['help', 'json', 'raw', 'refresh', 'pin']);
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (BOOL_FLAGS.has(key) || !next || next.startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i++;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function splitRepo(spec) {
  const clean = String(spec || '').replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '');
  const [owner, repo] = clean.split('/');
  if (!owner || !repo) {
    throw Object.assign(new Error('Expected <owner>/<repo> (e.g. owner/repo).'), { status: 400 });
  }
  return { owner, repo };
}

function printHelp() {
  console.log(`Usage:
  node scripts/cli.mjs status [--json]
  node scripts/cli.mjs search "<query>" [--category all|frontend|backend|testing|devops|ai|collections] [--sort relevance|trending-day|trending-week|trending-month|stars|updated] [--limit 8] [--refresh] [--json]
  node scripts/cli.mjs inspect <owner/repo> [--ref <branch>] [--preferred <path>] [--pin] [--json]
  node scripts/cli.mjs read <owner/repo> <path> [--ref <branch>] [--json]
  node scripts/cli.mjs update check [--repo <owner/repo>] [--json]
  node scripts/cli.mjs update install [--repo <owner/repo>] [--json]`);
}

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const command = positional[0];
  if (!command || flags.help || command === 'help') {
    printHelp();
    return;
  }

  const { actions, ghClient } = createSkillSearchService();

  if (command === 'status') {
    const status = await ghClient.getStatus({ verifyUser: true });
    if (flags.json) {
      console.log(JSON.stringify(status, null, 2));
      return;
    }
    console.log(`Auth: ${status.auth.source}${status.auth.login ? ` (@${status.auth.login})` : ''}`);
    if (status.rateLimit.limit != null) {
      console.log(`Rate limit: ${status.rateLimit.remaining}/${status.rateLimit.limit}`);
    }
    return;
  }

  if (command === 'search') {
    const query = positional.slice(1).join(' ');
    const res = await actions.search({
      query,
      category: flags.category || 'all',
      sort: flags.sort || 'relevance',
      page: Number(flags.page || 1),
      perPage: Number(flags.limit || 8),
      noTranslate: Boolean(flags.raw),
      refresh: Boolean(flags.refresh),
    });
    if (flags.json) {
      console.log(JSON.stringify(res, null, 2));
      return;
    }
    console.log(`Mode: ${res.searchMode} | Shown: ${res.shownCount ?? res.items.length} | Repos: ~${res.repoTotalCount ?? res.totalCount}`);
    if (res.queryTranslation) {
      console.log(`Translated (${res.queryTranslation.method}): "${res.queryTranslation.original}" -> "${res.queryTranslation.effective}"`);
    }
    if (res.notice) console.log(`Notice: ${res.notice}`);
    if (res.authHint) console.log(`Hint: ${res.authHint}`);
    for (const item of res.items) {
      const hits = item.matchedSkillPaths.length ? ` | SKILL.md: ${item.matchedSkillPaths.slice(0, 3).join(', ')}` : '';
      console.log(`- ${item.fullName} (★${item.stars})${hits}`);
      if (item.description) console.log(`  ${item.description}`);
      console.log(`  ${item.url}`);
    }
    return;
  }

  if (command === 'inspect') {
    const { owner, repo } = splitRepo(positional[1]);
    const detail = await actions.repo({ owner, repo, ref: flags.ref, preferredPath: flags.preferred, pinCommit: flags.pin });
    if (flags.json) {
      console.log(JSON.stringify(detail, null, 2));
      return;
    }
    if (detail.shortSha) console.log('Commit: ' + detail.shortSha);
    console.log(`${detail.fullName} (★${detail.stars}, ref: ${detail.ref})`);
    if (detail.description) console.log(detail.description);
    console.log(`Discovered skills (${detail.skills.length}):`);
    for (const skill of detail.skills) {
      const name = skill.frontmatter?.name || skill.dirName || 'root';
      const desc = skill.frontmatter?.description || '';
      console.log(`- ${name} [${skill.skillFilePath}]${desc ? `: ${desc}` : ''}`);
    }
    return;
  }

  if (command === 'read') {
    const { owner, repo } = splitRepo(positional[1]);
    const filePath = positional[2];
    const file = await actions.file({ owner, repo, path: filePath, ref: flags.ref });
    if (flags.json) {
      console.log(JSON.stringify(file, null, 2));
      return;
    }
    if (file.tooLarge) {
      console.log(`File too large (${file.size} bytes). View on GitHub: ${file.htmlUrl || ''}`);
      return;
    }
    if (file.isBinary) {
      console.log(`Binary file (${file.size} bytes).`);
      return;
    }
    process.stdout.write(file.content || '');
    return;
  }

  if (command === 'update') {
    const sub = positional[1] || 'check';
    if (sub === 'check' || sub === 'status') {
      const res = await actions.update_check({ force: true, repoOverride: flags.repo });
      if (flags.json) {
        console.log(JSON.stringify(res, null, 2));
        return;
      }
      console.log(`Current: v${res.currentVersion} | Status: ${res.status}${res.latestVersion ? ` | Latest: v${res.latestVersion}` : ''}`);
      if (res.updateRepo) console.log(`Repo: ${res.updateRepo}`);
      if (res.releaseUrl) console.log(`Release: ${res.releaseUrl}`);
      if (res.error) console.log(`Note: ${res.error}`);
      return;
    }
    if (sub === 'install') {
      const res = await actions.update_install({ repoOverride: flags.repo });
      if (flags.json) {
        console.log(JSON.stringify(res, null, 2));
        return;
      }
      console.log(`Updated SkillSearch to v${res.installedVersion || res.latestVersion}. Restart Antigravity / Codex / Claude to apply.`);
      return;
    }
  }

  printHelp();
  process.exitCode = 1;
}

main().catch(err => {
  console.error(`Error: ${err.message}`);
  process.exitCode = 1;
});
