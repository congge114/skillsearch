# SkillSearch

一个零外部运行时依赖（Node.js >= 20）的多宿主 **Agent Skills (`SKILL.md`) 探索与预览插件**，原生适配 **Antigravity**、**Codex 桌面端左侧全局栏** 与 **Claude MCP Apps**。

## 核心特性

- **多宿主原生界面**：
  - **Antigravity**：官方 Sidecar UI，支持左侧栏入口（`SIDECAR_UI_ENTRYPOINT_SIDEBAR` `/global`）与右侧辅助面板（`SIDECAR_UI_ENTRYPOINT_AUX_PANE` `/pane`），自动跟随宿主深浅色主题。
  - **Codex 桌面端**：通过官方本地插件市场（`.codex-plugin/plugin.json` + `.mcp.json`）与 MCP Apps `openai/ui` 扩展（`entrypoints: [{ type: "global" }, { type: "thread" }]`），直接挂载到 **Codex 左侧全局导航栏与对话面板**。
  - **Claude Desktop / Claude Code**：通过标准 **MCP Apps**（`ui://skillsearch/explorer`，`text/html;profile=mcp-app`，`io.modelcontextprotocol/ui`）与 `.claude-plugin/plugin.json` / `claude_desktop_config.json` 接入，提供对话内交互式沙箱预览界面与 Skill 联动（注：Claude 桌面端目前未向第三方公开常驻主左侧栏 Tab API，遵循官方 MCP Apps 规范，不修改任何客户端本体）。
- **代码 + 仓库混合检索与有状态分页**：自动复用本机 `gh CLI` 登录态、`GITHUB_TOKEN` 或面板内保存的 Token，并行调用 GitHub Code Search（`filename:SKILL.md`）与 Repository Search，按查询缓冲溢出候选、跨页零重复，并展示命中片段与支持 `owner/repo` / GitHub URL 直达。
- **多 Skill 深度探测、已安装感知与安全速览**：自动扫描本机已安装的 Skill（`~/.gemini/config/skills/`、`~/.codex/skills/`、`~/.claude/skills/` 与工作区 `.agents/skills/`），展示结构与脚本安全摘要胶囊、多 Skill 筛选框、零 `innerHTML` 增强 Markdown 渲染（任务清单、嵌套列表、代码块复制、可滚表格）与带行号源码视图。
- **内置自动更新**：启动时后台节流检查 GitHub Releases 新版本并在顶栏提示；支持在设置面板或 `plugin.json` 配置更新源仓库，点击「一键更新」后下载校验并原子替换已安装副本（含失败自动回滚；开发 `--symlink` 软链接模式自动保护源码树并提示使用 `git pull`）。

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
- **本地读写**：仅在用户保存设置时以 `0600` 权限写入插件数据目录 `settings.json`；本机 Skill 扫描为只读；不修改任何宿主客户端二进制或 `app.asar`。
- **卸载**：

```sh
sh scripts/uninstall.sh --all            # 卸载全部宿主集成并清理数据
sh scripts/uninstall.sh --codex          # 仅卸载 Codex 集成
sh scripts/uninstall.sh --claude         # 仅卸载 Claude 集成
sh scripts/uninstall.sh --keep-data      # 保留已保存 Token 与更新源配置
```
