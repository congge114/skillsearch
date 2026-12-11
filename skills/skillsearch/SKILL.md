---
name: skillsearch
description: Search GitHub for Antigravity and Agent Skills (SKILL.md), inspect repository file trees and skill source code, open the embedded SkillSearch side panel, and safely review/install a selected skill on user confirmation. Activate when the user asks to find, search, discover, or install a skill from GitHub (e.g. "帮我找一个...的 skill", "GitHub 搜 skill", "find a skill on GitHub", "审查并安装这个 GitHub Skill").
---

# SkillSearch — GitHub Skill Discovery & Inspection

Use this skill whenever the user wants to find a Skill (`SKILL.md`) on GitHub, compare candidate skill repositories, inspect a GitHub skill's contents, or review and install a skill handed off from the SkillSearch side panel.

## Bundled CLI

Locate the plugin CLI at `~/.gemini/config/plugins/skillsearch/scripts/cli.mjs` (or `./scripts/cli.mjs` when inside the `skillsearch` repository itself). It automatically reuses the user's saved SkillSearch token, `GITHUB_TOKEN`, or local `gh` CLI login, falling back to anonymous search when unauthenticated.

### 1. Search GitHub for Skills

```bash
node ~/.gemini/config/plugins/skillsearch/scripts/cli.mjs search "<english keywords>" --limit 8 --json
```

- Prefer concise English keywords matching the domain (e.g. `"playwright e2e"`, `"react tailwind"`, `"git commit"`, `"pdf"`), optionally adding `--category frontend|backend|testing|devops|ai|collections` or `--sort stars|updated`.
- Inspect the top 2–3 promising candidates so recommendations are backed by real `SKILL.md` frontmatter and directory contents rather than repo titles alone:

```bash
node ~/.gemini/config/plugins/skillsearch/scripts/cli.mjs inspect <owner>/<repo> --json
```

### 2. Present Results & Surface the Side Panel Pill

Summarize the top 3–5 verified skills concisely (repo link, star count, exact `SKILL.md` path, what the skill actually provides, and whether it bundles executable scripts).

If the `skillsearch` plugin is installed and enabled, include a single clickable pill so the user can browse the full file tree and source preview visually inside Antigravity's right auxiliary pane:

```markdown
[SkillSearch](sidecar://skillsearch/explorer/)
```

Only emit the pill once per relevant turn and never emit it if the plugin is disabled.

### 3. Review & Install a Selected Skill (Only After Explicit User Confirmation)

When the user asks to review or install a specific GitHub skill (including handoff prompts sent from the SkillSearch side panel):

1. Inspect the repository tree and read `SKILL.md` (plus any scripts in `scripts/`):
   ```bash
   node ~/.gemini/config/plugins/skillsearch/scripts/cli.mjs inspect <owner>/<repo> --json
   node ~/.gemini/config/plugins/skillsearch/scripts/cli.mjs read <owner>/<repo> <skill-file-path>
   ```
2. Report a brief safety check:
   - What the skill instructs the agent to do.
   - Whether the skill directory contains executable scripts (`scripts/`), hooks, or external network calls, and flag anything suspicious.
3. Ask the user to confirm the installation scope before writing files (unless they already specified it):
   - **Global (all projects)**: `~/.gemini/config/skills/<skill-name>/`
   - **Current workspace only**: `.agents/skills/<skill-name>/`
4. After confirmation, download ONLY the verified skill directory files (e.g., via `git clone --depth 1 --filter=blob:none --sparse` into a temp dir and copying the validated skill folder, or fetching each file in the skill's tree via `scripts/cli.mjs read`) into the target directory, never overwriting existing unrelated skills without asking.
5. Verify that `SKILL.md` is present at the destination path and inform the user that Antigravity will pick up the new skill on the next turn.
