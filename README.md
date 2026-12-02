# FDE 清单

基于 Rust、Tauri v2、Vue 3 和 SQLite 的本地个人待办工具。Windows 优先，核心数据不依赖服务器。

当前版本为 0.4.1，在 0.4.0 导航与交互基础上完善跨平台构建、发布校验和 AI 字符限制。完整选定范围见 [功能选择](docs/FEATURE_SELECTION.md)，实际完成情况见 [实施进度](docs/IMPLEMENTATION_STATUS.md)。番茄专注、习惯打卡已按用户要求删除。

## 开发运行

环境：Node.js 22.12+、pnpm、Rust 1.94+、Visual Studio C++ Build Tools、Windows WebView2。

```powershell
pnpm install
pnpm desktop
```

Tauri 会自动启动前端开发服务。仅查看浏览器界面可运行 `pnpm dev`，访问终端显示的本机地址。

浏览器模式明确显示「界面预览」，使用独立的浏览器预览数据；它不连接桌面 SQLite，不能执行文件导入导出。正式桌面模式通过 Tauri commands 调用 Rust，所有核心数据保存在 SQLite。

## 构建

```powershell
pnpm tauri build --debug --no-bundle
pnpm tauri build --no-bundle
pnpm tauri build
```

第一条构建嵌入前端资源的调试可执行文件，第二条构建 Release 可执行文件，第三条构建当前平台安装包。生成位置分别在 `src-tauri/target/debug/` 和 `src-tauri/target/release/bundle/`。安装包是否已验证以实施进度中的实际结果为准。

跨平台发布包由 GitHub Actions 构建：Windows 生成 NSIS 安装包，macOS 生成 Intel 与 Apple Silicon DMG，Linux 生成 AppImage 与 DEB。推送 `v*` 标签会创建 GitHub Release，首页下载区始终链接到 `releases/latest`。

本次 0.4.0 交付文件为 `src-tauri/target/release/fde-todo-0.4.0.exe`（Windows x64 Release）。启动新版前先从托盘退出旧版，避免单实例机制只唤起旧窗口。

## 验证

```powershell
pnpm test
pnpm build
pnpm test:rust
node tests/browser-check.mjs
node tests/ai-browser-check.mjs
node tests/appearance-check.mjs
node tests/navigation-check.mjs
```

浏览器检查使用已安装的 Edge，在独立临时浏览器上下文中操作测试数据，临时启动本机 1428 端口服务。结果截图位于 `test-results/`，不会读取个人浏览器资料或滴答清单数据。

## 数据与备份

- 桌面数据库位于系统为 `app.fde.todo` 分配的应用数据目录，可在「设置与数据」查看确切路径。
- JSON 导出保存清单、文件夹、标签、任务、检查项和外观设置。合并导入保留本机外观设置，并可选择跳过或覆盖相同 ID。
- SQLite 备份通过一致性快照生成。恢复前检查文件与结构版本，并在应用数据目录的 `backups/` 下保存当前数据库。
- 文件导出要求使用新的文件名，避免覆盖已有文件。
- 关闭桌面窗口会留在托盘，通过托盘「退出」彻底退出。全局新增快捷键暂为 `Ctrl+Shift+Space`，注册冲突不阻止启动。
- 任务数据库未加密；AI API Key 单独使用 Windows DPAPI 加密。数据加密属于已保留的后续模块，不能将本地存储等同于已加密。

## 字体与布局

主界面使用导航与任务区两栏布局，取消常驻的装饰性日期侧栏。任务详情在宽屏中展开，较窄窗口使用侧边浮层。正文默认 15 px，桌面任务行默认至少 84 px，并增大表单与按钮间距。

在「设置与数据 → 外观与阅读」选择 Noto Sans 简体、霞鹜文楷或系统字体，可选择 15、16、17 px 字号。两款开源字体以 WOFF2 随应用内置，不从 CDN 加载；许可证和上游来源见 `public/fonts/`。字体、字号、配色和明暗模式独立保存。

## 主题与 AI

在「设置与数据 → 外观」选择六种配色之一，并独立选择浅色、深色或跟随系统。

在「设置与数据 → AI 来源与模型」添加来源：

1. 选择 OpenAI 兼容或 Ollama 原生协议，填写名称和 API 基础地址。OpenAI 兼容地址通常以 `/v1` 结尾；Ollama 示例为 `http://localhost:11434`。
2. 按服务要求填写 API Key。点击「拉取模型」获取可用模型列表，也可以手动输入模型 ID。Ollama 仅列出已安装模型，不下载模型权重。
3. 保存来源，可添加多个来源并指定默认项。编辑已保存来源时，密钥留空表示保留，勾选清除才会删除。更换地址或协议时需要重输或清除原密钥。
4. 左侧「AI 助手」生成任务，也可切到「自由提问」。自由问答的回答可复制；要保留时，展开「另存为任务」修改标题和清单后保存，不自动改写原任务。
5. 快速新增框的 AI 按钮会带入正在输入的想法；标题区「AI 规划」带入当前视图和筛选范围；勾选任务后的「AI 分析」只带入已选任务。视图/批量上下文最多取前 20 项，每项备注最多 500 字、检查项最多 8 项，总内容超过上限会在可编辑输入中提示截断。
6. 任务行悬停或键盘聚焦时可进入 AI；详情中可拆分检查项或整理备注，备注区域还支持对选中文字提问。应用内 `Ctrl+J` 可打开助手，选中文字后按该键只带入选择的内容。
7. 请求前可以编辑实际发送的内容；生成后可修改和勾选，确认后才会保存。整理备注可撤销。详情有未保存修改时，会阻止覆盖型 AI 操作；对选中文字的提问只返回回答，不改写原任务。

AI 只发送输入框中展示的内容和必要系统指令，不自动上传整个任务库。云端服务需要网络，服务费用和可用模型由来源提供方决定。本地 Ollama 需要用户事先安装并启动。当前支持 Chat Completions 和 Ollama Chat，不保证所有供应商专有协议或所有模型都兼容；未提供有效 JSON 的模型会提示重试，不写入任务。

AI 来源保存在应用数据目录下的 `ai-providers.sqlite3`，API Key 使用当前 Windows 账户的 DPAPI 加密，不在来源列表中返回明文。**任务 JSON 导出和任务数据库备份不包含 AI 配置或密钥**；换机后重新配置。任务本身仍使用原有未加密数据库。

AI 界面检查使用模拟 Tauri IPC；Rust 测试使用本地 HTTP 模拟服务，覆盖两个协议和错误处理，没有调用真实付费来源。

## 代码结构

```text
src/
  components/         任务详情、任务行、设置与对话框
  api.ts              Tauri 命令与独立浏览器预览适配
  domain.ts           日期、筛选与快速输入规则
  store.ts            串行写入和页面状态
src-tauri/src/
  model.rs            共享数据结构
  db.rs               SQLite、校验、导入与快照恢复
  lib.rs              原生命令、托盘与单实例
tests/                领域与浏览器检查
docs/                 开发计划、范围与实际进度
```

## 导航与交互（0.4.0）

- 侧栏标题右侧或工作区左上角按钮折叠 / 展开；收起后保留常用图标，文件夹图标打开完整清单和标签导航。
- 展开时拖动侧栏右边缘调宽（200–360 px）；双击恢复 240 px。分隔线可用 Tab 聚焦，左右键微调、Shift 加速、Home/End 到边界、Enter 恢复默认。
- 宽度、桌面折叠状态、清单 / 标签 / 文件夹展开状态保存在本地 SQLite。窗口不超过 960 px 时临时使用图标栏，展开为抽屉，不覆盖桌面偏好。
- Ctrl+K 搜索全部任务、清单、标签或操作，并用上下键 / Enter 跳转。Ctrl+F 只搜索当前视图。每个视图分别记住本次会话的关键词、排序、优先级、展示方式和滚动位置。
- 未保存的详情在离开前提供“取消 / 放弃修改 / 保存并继续”；保存失败保留草稿并显示原因。
- 详情根据侧栏之外的实际可用宽度在并排面板和抽屉之间切换。抽屉中的保存条始终可见；Esc 关闭最上层，关闭后恢复焦点。
- Ctrl+B 切换侧栏，Ctrl+N 快速新增，Ctrl+J 打开 AI 或对选中文字提问。弹窗打开时拦截工作区快捷键，避免误触后台操作。

界面偏好随当前设备数据库保留，不增加任务数据的联网依赖。字体、主题、AI 来源和导入导出能力延续 0.3.0。
