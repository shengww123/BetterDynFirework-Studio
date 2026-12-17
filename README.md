# BetterDynFirework Studio

**BetterDynFirework Studio** 是配套 **[BetterDynFirework](https://github.com/shengww123/BetterDynFirework)**（Paper 插件 + Fabric 客户端伴侣）的本地图形化 Minecraft 烟花演出编辑器：在浏览器或 Windows 桌面应用中拖拽编排整场演出，实时预览效果，并一键导出可直接部署到服务器的数据包 zip。

- **零第三方依赖（网页版）**：纯 Python 标准库（3.10+，已测试 3.14）本地 HTTP 服务 + 原生 HTML/CSS/JS 单页应用，无需 Node.js、不联网（仅监听 `127.0.0.1`）。
- **桌面版**：基于 pywebview + PyInstaller 的原生窗口封装，复用同一套后端与前端。
- **所见即所得**：主预览、纯净演出预览与导出数据包共用同一套随机解析器（`/api/resolve`）。
- **纯烟花数据包**：不生成 `title` / `tellraw` / `actionbar` 报幕命令；可导出纯烟花命令 + `/schedule` 调度链。

> 本项目由原 DynFirework Studio 更名并整理而来，内部标识、标题/API 版本标识、桌面数据目录与 localStorage 键名已统一为 **BetterDynFirework Studio**（旧 localStorage 与旧桌面数据会自动迁移）。配套插件与客户端 Mod 已更名为 **BetterDynFirework**（原 DynFireworkPaper / dynfirework-client）。

---

## 快速开始

### 网页版（Windows 双击或命令行）

```bash
# 需要 Python 3.10+
python better_dynfirework_studio.py                # 启动并自动打开 http://127.0.0.1:8765/
python better_dynfirework_studio.py --port 9000    # 指定端口（被占用自动顺延）
python better_dynfirework_studio.py --no-browser   # 不自动打开浏览器
python better_dynfirework_studio.py --output-dir D:\shows
```

Windows 也可双击 `start.bat`。

首次打开（无本地存档时）默认是**空白项目**：时间轴里没有示例事件；点击顶栏「示例」可载入 5 个事件的演示，或「打开项目」载入 `examples/` 下的示例工程。编辑内容自动保存到浏览器 localStorage。

### 桌面版（Windows）

最新构建：**`desktop/dist/BetterDynFireworkStudio-1.0.0.exe`**（单文件、无控制台窗口；也可从 [GitHub Releases · v1.0.0](https://github.com/shengww123/BetterDynFirework-Studio/releases/tag/v1.0.0) 下载）。

- 需要系统自带 **Microsoft Edge WebView2 Runtime**（Windows 11 内置；Windows 10 缺失时可从微软官网安装）。
- 数据目录：`%APPDATA%\BetterDynFireworkStudio\`（`data\templates.json`、`data\library.json`、`webview\`、`server.log`、`output\`）
  - 首次启动若检测到旧版 `%APPDATA%\DynFireworkStudio`，会自动迁移其中的模板、模板库配置与 WebView 数据（旧版数据不会被修改）。
- 桌面版默认端口 **18765**（占用时自动递增），与网页版（8765）互不干扰。
- 桌面版源码在 `desktop/`，详见下文“桌面版构建”。

---

## 功能概览

### 工作区与面板

- **PR 式多面板布局**：左侧「模板与发射点」、中间「预览监视器」、右侧「属性检查器」、底部「演出时间轴」。
- **可拖拽调宽**：主界面左右侧栏边界各有分隔条，可拖拽调整宽度；双击分隔条恢复默认（模板与发射点 264px、属性检查器 420px）；宽度随面板布局持久化，窗口变窄时自动收缩并保证预览区 ≥ 约 300px。
- **面板管理**：面板可浮动、停靠、关闭、打开；点击标题栏 `⧉` 可拆分为**独立系统窗口**（桌面版为原生子窗口，浏览器为新弹窗，可拖到副屏），独立窗口内可一键停靠回主界面；`?panel=library|preview|timeline|inspector` 页面兼容模式保留。
- **多窗口同步**：多窗口/独立面板间通过 BroadcastChannel + localStorage 共享项目、选择、播放头与面板布局。
- **页内确认弹窗**：所有确认操作（新建/载入示例覆盖当前项目、删除带烟花的发射点、删除含模板的自定义分类、删除自定义模板）均使用页内 `#modal-confirm`，不调用浏览器原生 `confirm`/`alert`；删除烟花事件与清空时间轴仍直接执行并可撤销。
- **撤销/重做**：顶栏 ↶/↷ 或 Ctrl+Z / Ctrl+Y，最多 **100 步**，覆盖编辑、拖拽、批量、清空时间轴等操作。

### 发射点与模板库（左侧）

- **发射点**：支持多个发射点；左侧列出发射点（名称/颜色/烟花数），`＋` 新增、`管理` 批量生成一排发射点（数量/间距/轴向 X/Z/起始坐标/名称前缀）及逐个编辑；预览中拖动发射点会自动对齐**水平线**（同高）与**垂直中线**（世界中线坐标 0 或发射点阵列中线，显示黄色虚线与「中线」标签，Alt 关闭吸附）；移动发射点会带动所属烟花的起点与终点一起移动。
- **模板库分类**：`基础球形`（6）、`特殊形态`（7）、`射线扫射`（2：平行射线 + 射线扫射）、`名场面花形`（**6**：巨型牡丹、巨型双层牡丹、金色棕榈、终章礼花、星河瀑布、棕榈椰果）、`自定义模板`，以及用户自建分类。
  - 分类分组标题可点击**收缩/展开**，状态持久化；搜索时自动展开。
  - 其他旧模板（20 个：旧点阵形状/旧组合模板/已精简的名场面花形）永久隐藏但后端仍可解析旧项目。
- **模板库管理（「分类」按钮）**：
  - 添加/删除自定义分类（删除时其中模板自动移回原分类或「自定义模板」）；
  - 把任意模板改归到其它/自定义分类；
  - 从模板库移除/恢复模板（写入 `data/library.json`）；
  - 「＋ 新增名场面花形模板」直接打开编辑器并预选分类「名场面花形」。
- **点击模板卡片**：在当前播放头时间与当前活动发射点添加烟花事件。

### 预览监视器（中间）

- 多视角切换：侧视 横X/纵Y、侧视 横Z/纵Y、俯视 横X/纵Z、俯视 横Z/纵X、侧视 横Y/纵Z；滚轮缩放、拖空白平移、**`重置位置`**（原「适配」按钮，恢复默认缩放与居中）。
- 显示轨迹线、发射点标记、起终点、选中高亮与近似粒子播放；播放时按解析结果触发粒子近似动画。
- 可直接在画布中拖动发射点与烟花终点（多选时拖动单个选中终点会一起平移所选终点）；按当前视角生效并同步检查器。
- **烟花轨迹垂直粘滞**：在纵轴为 Y 的侧视图中拖动烟花终点，当终点水平坐标靠近其发射点正上方（约 10px 范围内）时自动吸附为**三维垂直轨迹**（X、Z 同时对齐发射点，Y 仍可自由拖动），显示「垂直轨迹 · 轴 = 值」黄色参考线；按住 Alt 关闭吸附。
- **发射点垂直中线粘滞与对称粘滞**：拖动发射点时水平地面轴（X 或 Z）除了吸附到其它发射点共用列外，还会吸附到**世界中线 0** 与**发射点阵列中线**（最左/最右发射点中点）；同时会把其它发射点关于这两条中线做镜像（`2×中线 − 该点坐标`），靠近镜像位置时自动吸附，显示「X/Z 中线 = 值」或「X/Z 对称 = 值（关于中线 C）」参考线，方便布置关于垂直中线对称的两个发射点；Alt 关闭。
- **纯净演出预览**：顶栏「▶ 演出预览」进入全屏纯净播放模式，只绘制烟花粒子与弹体/拖尾，不显示网格、坐标点、轨迹线或编辑标记；支持播放/暂停、重播、进度条、循环、视角切换、全屏、独立预览页面（`?panel=show`），Esc 退出并恢复编辑状态。

### 属性检查器（右侧）

选中事件后可编辑：

- **头部**：事件名称、模板切换、`▶ 试放`、复制/删除；**修改范围**：仅此烟花 / 所有同模板烟花 / 同发射点烟花——修改爆炸效果/飞行/随机/音效/子烟花覆盖时可同步到范围内全部事件。
- **时间与发射轨迹**：发射时间、飞行模式（`none`/`launch`/`spiral`/`launchspark`）、飞行时长、阻力系数、质量、轨迹粒子寿命/密度/颜色、螺旋参数、炮弹开关/颜色/大小、爆炸延迟。
- **起点与终点坐标**：所属发射点、发射起点、爆炸终点。
- **随机性**：时间/飞行/爆炸随机量、起点随机偏移、终点模式（fixed/offset/region）、额外高度随机、终点唯一；以及 6 类参数的「批量应用到其他同种烟花」与自动同步。
- **爆炸效果参数**：随模板自动生成的字段（颜色、速度、粒子数、时长、寿命、角度等）；组合/自定义烟花可展开每个子烟花并覆盖其延迟、偏移、事件颜色与全部参数（保存在事件 `step_overrides`）。
  - 颜色字段 = 色块 + 自适应 HEX 输入框；子烟花与多选参数区采用单列布局；「结束颜色」「水平方向角」等输入框不会被挤出面板。
- **音效**：发射/爆炸音效开关与半径。
- **多选检查器**：时间轴框选/Shift·Ctrl 多选后批量编辑启用状态、模板、发射点、飞行模式、音效、时间整体偏移、组间时间间隔重排与共同模板爆炸参数。
- **解析结果**：实际发射/爆炸时间、实际起终点、随机偏移与警告（轨迹不可达、初速度超限等）。

### 演出时间轴（底部）

- 每个事件条长度按实际解析时间（发射 → 最后一个爆炸动作）自适应；条内有爆炸时刻标记。
- 有发射点时默认按发射点分轨，可上下拖动改派发射点/手动分轨；左右拖动修改时间（0.05s 步进，多选一起平移）。
- **列吸附与对齐**：拖动时自动吸附其它烟花的发射时刻/爆炸时刻、播放头与自适应列网格；吸附显示黄色参考线与标签；按住 **Alt** 临时关闭吸附。
- **框选**：空白处拖框多选，默认「追加框选」开启（可关闭或持久化，Shift/Ctrl 追加、Alt 替换）。
- **时间间隔编辑**：多选后按发射时间分组，输入组间间隔重排；同一时间发射的烟花保持同时，间隔 0 可全部同时发射。
- 工具栏：追加框选开关、自动整理轨道、清空时间轴（保留发射点，可撤销）、缩放 `− / +`。
- 支持 Ctrl+C / Ctrl+V 复制粘贴发射点或烟花（发射点复制带所属烟花；粘贴保持相对时间/坐标关系）。

### 烟花样式 / 自定义烟花编辑器（顶栏「自定义烟花」）

- 全屏三栏：左侧「我的自定义烟花」与「内置烟花模板（只读复制）」；中间大预览监视器实时循环预览 + 步骤条；右侧草稿参数（名称/图标/颜色/分类/描述）+ 每个步骤的完整参数卡片。
- 支持从任意内置模板复制、新建自定义烟花、增删/复制/上下移动步骤、为步骤覆盖全部原子参数；保存后立即归入所选分类（可选「名场面花形」或自建分类），并持久化到 `data/templates.json`。
- 支持嵌套组合（解析时递归展开，最深 8 层）。

### 导出可部署数据包

1. 顶栏选择 MC 版本：`Minecraft 26.4` → 数据包格式 129.0；`Minecraft 1.21.11` → 94.1。
2. 可选勾选「不含音效」：把所有事件音效视为关闭，不生成 `playsound`。
3. 点击「导出数据包」：浏览器下载 zip 并同时在 `output/`（或 `--output-dir`）保存副本；弹窗显示统计与保存路径。
4. 数据包内只有 `df ...` / `dfpbatch ...` 烟花命令与 `/schedule` 调度链；**报幕功能已彻底移除**（即使旧工程 JSON 残留 `announce` 也会被忽略）。

部署步骤：
1. 服务端安装 **BetterDynFirework 2.2.0+** Paper 插件（支持 MC 1.21.11 / 26.4），客户端安装对应版本的 **better-dynfirework-client** 伴侣 Mod；
2. 将导出的 zip 解压或直接放入 `world/datapacks/`（同命名空间只保留一个包）；
3. 重启或 `/reload`，执行 `/function <namespace>:0` 开始演出（需要 OP 权限，权限节点 `betterdynfirework.use`）。

---

## 内置模板分类

| 分类 | 数量 | 说明 |
|---|---|---|
| 基础球形 | 6 | 单层、双层、集束、定向喷射、扩散球面、星云 |
| 特殊形态 | 7 | 球面+集束、旋转光环、双螺旋、光束、持续喷射、二次爆炸×2 |
| 射线扫射 | 2 | **平行射线**（单轮多道平行 `df beam`，X/Z 轴向 + 左右方向，RTL 时射线反向）；**射线扫射**（同点依次发射形成扇形） |
| 名场面花形 | 6 | 巨型牡丹、巨型双层牡丹、金色棕榈、终章礼花、星河瀑布、棕榈椰果（后两者采用自定义副本效果） |
| 自定义模板 | 用户保存 | 可在模板库管理中归入任意分类 |

> 名场面花形仅保留上述 6 个；其余原名场面花形、旧组合模板与点阵形状共 20 个标记为隐藏（不显示在模板库/选择器，但旧项目仍可解析导出）。

---

## 目录结构

```
BetterDynFirework-Studio/
├── README.md
├── LICENSE                      GPL-3.0
├── better_dynfirework_studio.py 网页版启动入口（--port/--no-browser/--output-dir）
├── start.bat                    Windows 启动脚本
├── studio/                      Python 后端
│   ├── templates.py             模板定义、参数 schema、内置命令构建
│   ├── generator.py             随机解析、命令生成、稀疏 tick 数据包导出
│   └── server.py                本地 HTTP 服务与 REST API
├── web/                         单页前端（index.html / style.css / app.js）
├── data/templates.json          自定义模板持久化（首次为示例/空列表）
├── examples/                    示例工程 .dfshow.json
├── output/                      默认导出目录（运行时生成）
├── desktop/                     桌面版（pywebview + PyInstaller）
│   ├── desktop_app.py           桌面壳：数据迁移、本地服务、WebView2 窗口、JS API、菜单
│   ├── build_desktop.py         PyInstaller 构建与自检脚本
│   ├── requirements.txt         pywebview + pyinstaller
│   ├── start_desktop.bat
│   ├── assets/                  应用图标
│   └── dist/                    BetterDynFireworkStudio-1.0.0.exe（构建产物）
├── tests/
│   ├── test_generator.py        21 个 Python 单元测试
│   └── cdp/                     17 个浏览器端到端回归脚本（Node.js + Edge CDP）
```

---

## 桌面版构建

```powershell
cd desktop
pip install -r requirements.txt
python build_desktop.py --name BetterDynFireworkStudio-1.0.0   # 产物: desktop/dist/BetterDynFireworkStudio-1.0.0.exe
python build_desktop.py --smoke-only --name BetterDynFireworkStudio-1.0.0  # 仅对已有 exe 跑自检
```

- 桌面壳以 `desktop/` 的上级目录（本项目根目录）为 Studio 源码路径，PyInstaller 收集 `studio.server/generator/templates`、`web/` 前端与 `desktop/assets` 图标。
- 产物默认输出到 `desktop/dist/`；`--windowed` 无控制台，服务日志写入数据目录 `server.log`。
- 常用参数：`--port`、`--data-dir`、`--output-dir`、`--debug`、`--smoke-test`、`--gui-smoke-test`、`--smoke-out`。
- 打包后自动用临时数据目录运行 headless 自检（meta / 首页 / resolve / export）与隐藏 GUI 自检（WebView2 加载、JS 桥、独立面板接口）。

---

## API 与数据文件

**项目文件 `.dfshow.json`**：`{name, mc_version, namespace, seed, defaults:{start,end}, launch_points:[...], events:[...], custom_templates:[...]}`。
**模板库配置 `data/library.json`**：`{hidden, categories, template_categories}`（桌面版位于 `%APPDATA%\BetterDynFireworkStudio\data\library.json`）。

| 方法与路径 | 说明 |
|---|---|
| `GET /api/meta` | 基础/组合/自定义模板、MC 版本、默认值、模板库配置 `library` |
| `GET /api/templates` | 读取自定义模板列表 |
| `POST /api/templates` | `{action:"save", template}`（保留 `category`）/ `{action:"delete", id}`（同步清理 library）/ `{action:"list"}` |
| `POST /api/resolve` | `{project}` 返回解析后的事件、动作、警告、最大 tick 与时长 |
| `POST /api/export` | `{project}` 返回数据包 zip 二进制，响应头 `X-Export-Path` / `X-Export-Stats` |
| `GET /api/library` | 读取模板库配置 |
| `POST /api/library` | 保存模板库配置（自动清理保留分类名/重复项） |

---

## 测试

```bash
# Python 单元测试（21 项全部通过）
python -m unittest discover -s tests
```

浏览器端到端回归（位于 `tests/cdp/`，需要 Node.js 与 Microsoft Edge；脚本默认连接 `http://127.0.0.1:8790/` 并会修改模板库/模板数据，建议先备份 `data/` 或使用临时数据目录启动服务）：

```bash
python -c "import sys; sys.path.insert(0,'.'); from studio import server; server.configure_paths(data_dir='tests/tmp_data'); httpd,url=server.create_server(8790); httpd.serve_forever()"
node tests/cdp/library.mjs
```

当前 18 个脚本共 **260 项检查**全部通过（multiwindow 曾偶发一次时序波动，重跑通过）：

| 脚本 | 覆盖内容 | 项数 |
|---|---|---|
| `confirm.mjs` | 页内确认弹窗替代原生 confirm/alert（新建/删除发射点/删除分类/删除模板/载入示例） | 23 |
| `layout.mjs` | 属性检查器加宽 420px、字段不溢出、左右侧栏拖拽调宽/持久化/极窄窗口 | 23 |
| `library.mjs` | 模板库分类、名场面花形精简、自定义分类、归类/移除/恢复、新增名场面花形、无报幕导出、射线 RTL | 28 |
| `features2.mjs` | 顶部栏响应式、视口适配、批量类别 | 17 |
| `features3.mjs` | 射线模板 UI、模板编辑器实时预览、批量参数类别 | 20 |
| `fixes.mjs` | 布局与交互修复回归 | 13 |
| `workspace2.mjs` | 发射点、复制粘贴、框选、多选、作用域、子烟花覆盖、模板编辑器、撤销 | 30 |
| `workspace3.mjs` | 轨道改派、批量模板、子烟花同步 | 8 |
| `marquee.mjs` | 追加框选、Alt 替换、Shift 加选、偏好持久化 | 7 |
| `endpoint.mjs` | 预览拖动烟花终点（单选/多选/不同视角/检查器同步/撤销） | 9 |
| `pad_snap_move.mjs` | 发射点水平吸附、Alt 关闭、带动终点、移动原点 | 12 |
| `vertical_snap.mjs` | 烟花轨迹垂直粘滞、发射点垂直中线粘滞与关于中线的对称粘滞（世界中线/阵列中线/Alt 关闭）、`重置位置` 按钮 | 9 |
| `dock.mjs` | 面板浮动/停靠/关闭/打开、拖动缩放、空位占满、面板管理、布局持久化 | 13 |
| `detached.mjs` | 面板独立窗口弹出、停靠回主界面、关闭检测 | 8 |
| `multiwindow.mjs` | 多窗口状态、选择、播放、时间轴拖动同步 | 12 |
| `show.mjs` | 纯净演出预览浮层、控制条、独立 `?panel=show` 页面 | 10 |
| `timeline_snap.mjs` | 片段时长与爆炸标记、列吸附/爆炸对齐、框选间隔重排 | 9 |
| `requests6.mjs` | 视角标签、清空时间轴+撤销、删除无确认、连续撤销、射线方向 UI | 9 |

---

## 许可证与致谢

- 本项目以 **GPL-3.0** 发布，详见 [LICENSE](LICENSE)。
- 烟花模板与数据包生成思路参考/源自开源项目 **DynFirework**（作者 TianKong_y 与贡献者）及 **DynFirework Mod**；服务端插件与客户端伴侣现统一命名为 **[BetterDynFirework](https://github.com/shengww123/BetterDynFirework)**。
