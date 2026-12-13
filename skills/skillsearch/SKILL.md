---
name: skillsearch
description: Search GitHub for Antigravity, Codex, and Claude Agent Skills (SKILL.md), inspect repository file trees and security summaries, open the embedded SkillSearch panel, check for SkillSearch updates, and safely review/install a selected skill on user confirmation. Activate when the user asks to find, search, discover, or install a skill from GitHub (e.g. "帮我找一个...的 skill", "GitHub 搜 skill", "find a skill on GitHub", "审查并安装这个 GitHub Skill").
---

# SkillSearch — GitHub Skill Discovery & Inspection

Use this skill whenever the user wants to find a Skill (`SKILL.md`) on GitHub, compare candidate skill repositories, inspect a GitHub skill's contents, or review and install a skill handed off from the SkillSearch UI panel (in Antigravity, Codex Desktop, or Claude).

## Tooling (MCP Tools or Bundled CLI)

- **When SkillSearch MCP tools are available** (Codex / Claude): prefer calling `skillsearch_open` (opens the interactive sidebar/panel UI), `skillsearch_search`, `skillsearch_repo`, `skillsearch_file`, and `skillsearch_installed`.
- **Otherwise use the bundled CLI**: locate it at `~/.gemini/config/plugins/skillsearch/scripts/cli.mjs`, `~/.codex/plugins/local/skillsearch-marketplace/plugins/skillsearch/scripts/cli.mjs`, `~/.claude/plugins/skillsearch/scripts/cli.mjs`, or `./scripts/cli.mjs` inside the repository. It automatically reuses the saved SkillSearch token, `GITHUB_TOKEN`, or local `gh` CLI login, falling back to anonymous search when unauthenticated.

### 1. Search GitHub for Skills

```bash
node ~/.gemini/config/plugins/skillsearch/scripts/cli.mjs search "<english keywords>" --limit 8 --json
```

- Prefer concise English keywords matching the domain (e.g. `"playwright e2e"`, `"react tailwind"`, `"git commit"`, `"pdf"`), optionally adding `--category frontend|backend|testing|devops|ai|collections` or `--sort stars|updated`.
- Inspect the top 2–3 promising candidates so recommendations are backed by real `SKILL.md` frontmatter and directory contents rather than repo titles alone:

```bash
node ~/.gemini/config/plugins/skillsearch/scripts/cli.mjs inspect <owner>/<repo> --json
```

### 2. Present Results & Surface the Side Panel

Summarize the top 3–5 verified skills concisely (repo link, star count, exact `SKILL.md` path, what the skill actually provides, and whether it bundles executable scripts).

- **In Antigravity**: if the `skillsearch` plugin is installed and enabled, include a single clickable pill once per relevant turn:
  ```markdown
  [SkillSearch](sidecar://skillsearch/explorer/pane)
  ```
- **In Codex / Claude**: invoke `skillsearch_open` with optional `{ query, category, sort }`. Pass `owner` and `repo` with optional `ref` and `preferredPath` to open a repository directly. Use `view` set to `installed` or `bookmarks` for the corresponding drawer.

### 3. Review & Install a Selected Skill (Only After Explicit User Confirmation)

When the user asks to review or install a specific GitHub skill (including handoff prompts sent from the SkillSearch UI):

Use the same commit SHA for every review and installation read when provided. Check any files omitted from a truncated tree. In review-only mode, summarize purpose, dependencies, risks and suitability without executing scripts or installing anything. Stop after step 2.

1. Inspect the repository tree and read `SKILL.md` (plus any scripts in `scripts/`):
   ```bash
   node ~/.gemini/config/plugins/skillsearch/scripts/cli.mjs inspect <owner>/<repo> --json
   node ~/.gemini/config/plugins/skillsearch/scripts/cli.mjs read <owner>/<repo> <skill-file-path>
   ```
2. Report a brief safety check:
   - Confirm whether a standard `SKILL.md` actually exists (if not, warn and stop unless the user explicitly asks to adapt it).
   - Summarize what the skill instructs the agent to do.
   - Highlight executable scripts (`scripts/`, `.sh`, `.py`, `.mjs`), hooks, or external network calls, and flag anything suspicious.
3. Ask the user to confirm the installation scope before writing files (unless already specified):
   - **Global (Antigravity)**: `~/.gemini/config/skills/<skill-name>/`
   - **Global (Codex)**: `~/.codex/skills/<skill-name>/`
   - **Global (Claude)**: `~/.claude/skills/<skill-name>/`
   - **Current workspace (shared)**: `.agents/skills/<skill-name>/`
4. After confirmation, copy ONLY the verified skill directory files into the target directory, never overwriting existing unrelated skills without asking.
5. Write `.skillsearch-source.json` in each installed skill directory with the source repository (`owner/repo`), original skill path, ref and verified commit SHA for provenance.
6. Verify `SKILL.md` exists at the destination path and inform the user that the agent will pick up the new skill on the next turn.
