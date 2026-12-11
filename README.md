# SkillSearch for Antigravity

一个原生的 **Antigravity (AGY) UI 扩展插件**：在 AGY 右侧辅助面板中自动检索 GitHub 上的 Agent Skills（`SKILL.md`），在线浏览仓库文件树与源码，并与当前对话 Agent 联动审查和安装。

## 核心特性

- **官方原生 Sidecar UI 面板**：通过 Antigravity `sidecar_sdk`（`SIDECAR_UI_ENTRYPOINT_AUX_PANE`）直接嵌入 AGY 界面，自动跟随深浅色主题，无需调试端口或修改客户端安装文件。
- **代码 + 仓库混合检索**：自动复用本机 `gh CLI` 登录态、环境变量 `GITHUB_TOKEN` 或面板内保存的 GitHub Token，同时调用 GitHub Code Search（精准定位 `filename:SKILL.md`）与 Repository Search 并去重排序；未认证时自动降级为仓库检索并提示配额。
- **多 Skill 仓库深度探测与源码预览**：自动扫描仓库内所有 `SKILL.md` 路径，解析 YAML Frontmatter，展示可切换范围的文件树与零 `innerHTML` 安全 Markdown 渲染 / 带行号源码视图。
- **对话联动**：内置 `skillsearch` Skill 与轻量 CLI（`scripts/cli.mjs`）。既可在聊天中直接让 Agent 搜 Skill 并弹出 `[SkillSearch](sidecar://skillsearch/explorer/)` 面板，也可在面板中点击 **「让 Agent 安装」** 将选中的 Skill 路径发送回当前对话审查与安装。

## 安装到 Antigravity

环境要求：Node.js >= 20，零外部运行时依赖（无需 `npm install`）。

```sh
sh scripts/install.sh
```

脚本会将插件安装到 `~/.gemini/config/plugins/skillsearch/`，不会改动其他插件或 `~/.gemini/config/config.json`。

如需开发联调（软链接到源码目录）：

```sh
sh scripts/install.sh --symlink
```

## 本地独立预览与测试

不启动 Antigravity 也可独立预览 Web UI 与运行测试套件：

```sh
npm test
npm run dev
# 访问 http://127.0.0.1:4399
```

CLI 快捷调用示例：

```sh
node scripts/cli.mjs status
node scripts/cli.mjs search "playwright" --limit 5
node scripts/cli.mjs inspect owner/repo
```

## 权限与隐私说明

- **网络访问**：仅在用户主动触发搜索/查看/验证 Token 时请求 `https://api.github.com`（头像图标可能加载 `https://avatars.githubusercontent.com`）。
- **本地读写**：仅在用户通过面板保存 GitHub Token 时写入 `~/.gemini/antigravity/plugin_data/skillsearch/settings.json`（或 Sidecar 专属数据目录），权限为 `0600`；不自动向 `~/.gemini/config/skills/` 写入任何文件。
- **卸载**：运行 `sh scripts/uninstall.sh`（加 `--keep-data` 可保留已存 Token）。
