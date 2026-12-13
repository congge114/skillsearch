# SkillSearch

一个零外部运行时依赖（Node.js >= 20）的多宿主 **Agent Skills (`SKILL.md`) 探索与预览插件**，原生适配 **Antigravity**、**Codex 桌面端左侧全局栏** 与 **Claude MCP Apps**。

## 核心特性

- **多宿主原生界面**：
  - **Antigravity**：官方 Sidecar UI，支持左侧栏入口（`SIDECAR_UI_ENTRYPOINT_SIDEBAR` `/global`）与右侧辅助面板（`SIDECAR_UI_ENTRYPOINT_AUX_PANE` `/pane`），自动跟随宿主深浅色主题。
  - **Codex 桌面端**：通过官方本地插件市场（`.codex-plugin/plugin.json` + `.mcp.json`）与 MCP Apps `openai/ui` 扩展（`entrypoints: [{ type: "global" }, { type: "thread" }]`），直接挂载到 **Codex 左侧全局导航栏与对话面板**。
  - **Claude Desktop / Claude Code**：通过标准 **MCP Apps**（`ui://skillsearch/explorer`，`text/html;profile=mcp-app`，`io.modelcontextprotocol/ui`）与 `.claude-plugin/plugin.json` / `claude_desktop_config.json` 接入，提供对话内交互式沙箱预览界面与 Skill 联动（注：Claude 桌面端目前未向第三方公开常驻主左侧栏 Tab API，遵循官方 MCP Apps 规范，不修改任何客户端本体）。
- **代码 + 仓库混合检索、热门榜单与中译英**：自动复用本机 `gh CLI` 登录态、`GITHUB_TOKEN` 或面板内保存的 Token，并行调用 GitHub Code Search（`filename:SKILL.md`）与 Repository Search，支持本日/本周/本月新热排序、手动刷新、空结果一键放宽周期、中译英检索与分类推荐胶囊、按需 AI 连接测试与服务商模板，以及 `owner/repo` / GitHub 深链接直达。
- **沉浸式阅读、安全评估与版本锁定**：支持仓库内 Markdown 相对链接面板内直开（带返回上一文件与大纲目录）、多 Skill 仓库按需分批补全简介、Commit SHA 审查/安装版本锁定、脚本一键循环直达与中立源码行为信号定位、大仓库截断诚实提示，以及独立的「仅审查」与「安装作用域预选」接力。
- **收藏夹、已安装管理与本地/远端 Diff**：独立持久化 Skill 粒度收藏夹与最近浏览（`0600` + 跨进程文件锁）；已安装抽屉按宿主（Antigravity / Codex / Claude / 当前项目）清晰标记与筛选，基于来源记录区分「已安装」与「本地同名」，支持面板内本地与上游 `SKILL.md` 逐行对比，以及用户手动触发的只读「贴合当前项目」技术栈推荐。
- **多宿主直达与内置自动更新**：`skillsearch_open` 支持直达指定仓库/Skill/视图；启动时后台节流检查 GitHub Releases 新版本并在顶栏提示，点击「一键更新」后校验 SHA-256 并原子替换已安装副本（含失败自动回滚；开发 `--symlink` 软链接模式自动保护源码树）。

## 安装

环境要求：Node.js >= 20，零外部运行时依赖（无需 `npm install`）。

```sh
# 仅安装到 Antigravity（默认，兼容旧命令）
sh scripts/install.sh

# 一键安装到 Antigravity + Codex 左侧栏 + Claude MCP Apps
sh scripts/install.sh --all

# 按需单独安装到 Codex 或 Claude
sh scripts/install.sh --codex
sh scripts/install.sh --claude

# 开发联调模式（软链接到源码目录）
sh scripts/install.sh --all --symlink
```

安装路径：
- Antigravity：`~/.gemini/config/plugins/skillsearch/`
- Codex：`~/.codex/plugins/local/skillsearch-marketplace/`（并在 `~/.codex/config.toml` 注册局部 `[marketplaces.skillsearch-local]` 与启用项，同时安装 Skill 至 `~/.codex/skills/skillsearch/`）
- Claude：`~/.claude/plugins/skillsearch/`（并合并 `mcpServers.skillsearch` 至 `claude_desktop_config.json` / `~/.claude.json`，同时安装 Skill 至 `~/.claude/skills/skillsearch/`）

## 自动更新配置

1. 将本仓库推送到 GitHub 并发布 Release（可附带 `.tar.gz` 与可选 `SHA256SUMS` 资产，或直接使用 GitHub 自动生成的源码归档）。
2. 在 SkillSearch 右上角设置弹窗的 **「插件自动更新」** 中填入仓库地址（如 `owner/skillsearch`），或在 [plugin.json](plugin.json) 设置 `"updateRepo": "owner/skillsearch"` / 环境变量 `SKILLSEARCH_UPDATE_REPO`。
3. 也可通过 CLI 检查与安装更新：

```sh
node scripts/cli.mjs update check --repo owner/skillsearch
node scripts/cli.mjs update install --repo owner/skillsearch
```

## 本地独立预览、MCP 调试与测试

```sh
npm test        # 运行完整测试套件
npm run dev     # 独立 Web UI 预览 http://127.0.0.1:4399
npm run mcp     # 直接启动 stdio MCP Apps 服务端
```

CLI 快捷调用示例：

```sh
node scripts/cli.mjs status
node scripts/cli.mjs search "playwright" --limit 5
node scripts/cli.mjs inspect anthropics/skills --preferred skills/pdf/SKILL.md
```

## 权限、隐私与卸载

- **网络访问**：仅在搜索/查看/验证 Token/检查或下载更新时访问 `https://api.github.com`（与 GitHub Release 下载域名、头像 `https://avatars.githubusercontent.com`）。
- **本地读写**：仅在用户保存设置、收藏夹或最近浏览时以 `0600` 权限写入插件数据目录 `settings.json` / `library.json`（含跨进程文件锁）；本机 Skill 与项目技术栈扫描均为只读；不修改任何宿主客户端二进制或 `app.asar`。
- **卸载**：

```sh
sh scripts/uninstall.sh --all            # 卸载全部宿主集成并清理数据
sh scripts/uninstall.sh --codex          # 仅卸载 Codex 集成
sh scripts/uninstall.sh --claude         # 仅卸载 Claude 集成
sh scripts/uninstall.sh --keep-data      # 保留已保存 Token 与更新源配置
```
