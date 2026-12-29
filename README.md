# Galgame 动画化大全 · 静态检索站点（v5）

面向个人收藏与检索的纯静态 PWA 应用（HTML + CSS + 原生 JavaScript），零构建步骤、零后端依赖、直接读取同目录 `galgame-catalog-data.json`（共 145 条记录：001–145，正表 135 条 + 附录待观察 10 条，原作厂商 71 家）、`covers.json`（145 条外链封面映射）与 `synopses.json`（145 条剧情简介）。

线上地址：https://fate213.github.io/galgame-catalog/

## 文件结构

```text
galgame-catalog/
├── index.html                  # 页面结构、Hero 拼贴区、居中详情浮层、回到顶部与移动端底部导航
├── styles.css                  # 统一视觉变量系统、3:4 海报墙、居中详情卡、微交互与深浅主题
├── app.js                      # 核心检索（含简介索引）/筛选/推荐/专题/报告/海报与详情逻辑
├── sw.js                       # Service Worker（v5.0.0 外壳/JSON 预缓存 + 外链封面运行时缓存）
├── manifest.webmanifest        # PWA 应用清单（适配 GitHub Pages 子路径）
├── icons/                      # 自绘无版权鲸鱼图标与 PNG 图标（icon.svg / 192 / 512）
├── galgame-catalog-data.json   # 唯一目录数据源（145 条原始 JSON，未改写）
├── covers.json                 # 外链封面映射表（145/145 条远程 URL 与置信度）
├── cover-audit-report.md       # 145 条作品封面匹配明细审计表
├── synopses.json               # 145 条剧情简介映射表（Bangumi 中文 + VNDB 英文兜底）
├── synopsis-audit-report.md    # 145 条剧情简介覆盖率、删节与抽查核对报告
├── scripts/
│   ├── validate-data.js        # 数据完整性只读校验脚本
│   ├── cover-overrides.json    # 封面人工兜底覆盖表
│   ├── fetch-covers.mjs        # 无依赖封面匹配脚本（Bangumi 主源 + VNDB 兜底）
│   └── fetch-synopses.mjs      # 无依赖剧情简介抓取脚本（支持清洗/句末截断/成人向适度删节）
├── tests/catalog.test.js       # 核心逻辑与 v2/v3/v5 自动化测试套件（17 项）
├── CHANGELOG.md                # v1 -> v5 变更日志
└── README.md                   # 本地运行、抓取脚本、PWA 安装与部署说明
```

## v5 居中详情浮层、剧情简介与回到顶部

- **居中浮层详情卡**：桌面端采用居中浮动卡片（最大宽 `740px`、最大高 `90vh`），四周透出毛玻璃背景下的海报墙；内部分为左竖版海报 + 右标题/收藏/观看状态/分享双栏头区，下方通栏呈现「剧情简介」、字段明细与外部检索；移动端改为底部升起的大圆角卡片，延续 `Esc`/遮罩点击/关闭按钮、`aria-modal`、焦点锁定及「上一条 / 下一条 / 再抽一部」操作。
- **145 部作品剧情简介与搜索联动**：由 `scripts/fetch-synopses.mjs` 抓取 Bangumi `summary`（中文 116 部）与 VNDB `description`（英文兜底 29 部），去标签清洗并在句末自然截断，第 16 章条目过细描写做适度删节；详情页标注来源跳转链接，并将简介文本接入本地搜索索引。
- **一键回到顶部**：右下角悬浮按钮在滚动超过 `600px` 后淡入显示（z-index 低于详情浮层、移动端避开底部导航栏），支持深浅双主题专属配色与 `prefers-reduced-motion` 直达滚动。

## v4 视觉美化与体验升级

- **3:4 竖版海报墙**：卡片封面由横幅升级为 `aspect-ratio: 3/4` 竖版海报容器，桌面端 5–6 列、移动端 2 列排列；内部采用「同图高斯模糊衬底 + 前景 `object-fit: contain`」完整呈现封面的头脚与全部画面，编号与附录作为角标悬浮在海报上方。
- **首页编辑风 Hero 横幅**：展示站名大字、副标题与馆藏核心指标（`145` 部收录 / `71` 家厂商 / 动画跨度 / 收藏数），背景自动选取非成人向封面拼接渐变遮罩（严格排除第 16 章及 `sexual >= 1` 作品）。
- **流媒体详情头图与微交互**：详情抽屉顶部内置 `290px` 封面同源高斯模糊衬底与立体海报展示；加入视图淡入、首屏卡片交错入场（仅前 12 张错峰防卡顿）、收藏弹性心跳、3:4 海报骨架屏与 SVG 空状态插画，全程尊重 `prefers-reduced-motion`。
- **统一视觉 Token 与移动端体验**：梳理深色（深蓝紫 + 柔和粉点缀）与浅色双主题的色彩、字号、圆角与阴影阶梯，自定义细滚动条与选中文本色；移动端新增固定底部导航栏（目录/推荐/报告/统计）及顶部滚动收缩毛玻璃效果，图标全采用内联 SVG（零 emoji、零外部字体/CDN）。

## v3 封面与核心功能

- **外链封面体系（零本地版权图）**：`covers.json` 仅保存来自 Bangumi 番组计划（动画主源）与 VNDB（原作兜底及附录作品）的公开 API 封面 URL、条目 ID、来源页链接、VNDB `sexual` 分级与匹配置信度；前端通过 `loading="lazy"` 与 `referrerpolicy="no-referrer"` 按需加载，无封面或加载失败时无缝回退至渐变首字占位，不产生破图或布局跳动。
- **全视图封面联动**：卡片网格、表格首列缩略图、详情抽屉大图（含背景模糊衬底与可点击的 Bangumi/VNDB 来源徽章）、时间线可选「显示小封面」开关，以及厂商专题/「猜你想看」卡片均同步展示。
- **成人向封面保护**：对 VNDB `image.sexual >= 1` 及第 16 章（成人向独立索引）作品封面默认应用高强度模糊与「成人向封面，点击显示」全遮罩；支持点击单张解锁、详情页重新遮盖，左侧「模糊成人向封面」全局开关默认开启并由 `localStorage` 记住。
- **PWA 离线兼容**：Service Worker 仅预缓存页面外壳与本地 JSON，不预缓存 145 张外链封面（使用独立运行期缓存 `galgame-covers-v3` 且上限 80 张）；断网时未缓存封面自动回退占位图，核心检索完全可用。

- **多视图检索**：卡片 / 表格 / 年份时间线三视图，支持按章节（21 组）、厂商、形式、类型、标签、年代、是否附录及个人收藏状态叠加筛选。
- **搜索体验升级**：三语标题模糊搜索（`/` 快捷键聚焦），命中关键词高亮、轻微拼写容错（编辑距离匹配）、最近搜索历史（`localStorage`）与热门标签快捷 chips。
- **详情深链与外部检索**：支持 `?id=001` 深链直达、一键复制链接与系统分享（Web Share API 降级复制）、上下条切换（`←`/`→`）以及 VNDB / Bangumi / AniDB 站内搜索跳转。
- **厂商专题页**：点击任意厂商标签进入该厂商专属视图，查看作品数、年份跨度、动画形式分布、常用标签与全部收录条目，URL 可分享。
- **个性化推荐「猜你想看」**：依据个人收藏与「看过 / 在看 / 想看」的标签与厂商权重推荐未标记作品并附理由，无收藏数据时降级为热门标签精选，支持「换一批」。
- **我的收藏报告**：统计收藏与通关进度、最爱厂商/标签与年代分布，支持 Canvas 纯文字渐变分享图导出下载（PNG）。
- **PWA 离线可用**：支持桌面端与手机浏览器安装至主屏幕；断网后仍可正常打开、搜索与筛选，检测到新版本时弹出「有新版本，点击刷新」提示。

## 本地运行

由于浏览器出于安全策略不允许 `file://` 协议直接 `fetch` 本地 JSON 或注册 Service Worker，请使用任意静态 HTTP 服务器打开本目录：

### 方法一：Python 内置服务器（推荐）

```bash
cd galgame-catalog
python -m http.server 8080
```

浏览器访问：`http://localhost:8080/`

### 方法二：Node.js `serve`

```bash
cd galgame-catalog
npx serve .
```

### 方法三：VS Code Live Server

用 VS Code 打开 `galgame-catalog` 文件夹，右键 `index.html` 选择 **Open with Live Server**。

## PWA 安装与离线说明

1. **桌面端安装（Chrome / Edge）**：打开 `https://fate213.github.io/galgame-catalog/`（或 `http://localhost:8080/`），点击地址栏右侧「安装应用」图标即可作为独立窗口应用运行。
2. **手机端安装**：
   - Android Chrome / Edge：浏览器菜单 →「添加到主屏幕」或「安装应用」。
   - iOS Safari：点击底部分享按钮 →「添加到主屏幕」。
3. **离线缓存机制**：首次访问时 Service Worker（`./sw.js`）会自动预缓存页面外壳、`galgame-catalog-data.json`、`covers.json`、`synopses.json` 与图标；不预缓存 145 张外链封面图，仅对已浏览的 Bangumi/VNDB 封面保留上限 80 张的运行时缓存。断网后可直接打开页面、执行检索、筛选、查看简介/时间线/厂商专题及使用本地收藏功能，未缓存封面自动回退为渐变首字占位。
4. **版本更新**：当线上发布新版本后，页面顶部会显示「有新版本，点击刷新」横幅，点击后立即激活新缓存并重载。

## 封面与简介抓取脚本用法

`scripts/fetch-covers.mjs` 与 `scripts/fetch-synopses.mjs` 均仅使用 Node.js 内置模块（建议 Node 18+），无第三方依赖：

- **简介来源与处理**：优先按 `covers.json` 中 Bangumi ID 拉取 `GET /v0/subjects/{id}` 中文 `summary`，无中文或 VNDB/附录条目自动回退 `POST https://api.vndb.org/kana/vn` 英文 `description`；自动去除 HTML/BBCode、在句末截断至约 300 字内，并对第 16 章过细表述做适度删节；断点缓存存于 `scripts/.synopsis-cache.json`，输出 `synopses.json` 与 `synopsis-audit-report.md`。

```bash
cd galgame-catalog
# 如在代理环境下运行，请启用 Node 代理环境变量（Node 22+/24+）：
# PowerShell:
# $env:HTTP_PROXY="http://127.0.0.1:7897"; $env:HTTPS_PROXY="http://127.0.0.1:7897"; $env:NODE_USE_ENV_PROXY="1"
node scripts/fetch-covers.mjs
node scripts/fetch-synopses.mjs
```

## 部署到 GitHub Pages

1. 将本目录内全部文件推送到 GitHub 仓库的 `main` 分支根目录。
2. 打开仓库的 **Settings → Pages**：
   - **Source** 选择 **Deploy from a branch**
   - **Branch** 选择 `main` / `/ (root)` 并保存。
3. 本站点全部资源、清单与 Service Worker 均使用相对路径（`./`），可直接运行在 `https://<用户名>.github.io/<仓库名>/` 子路径下。

## 数据校验与自动化测试

```bash
cd galgame-catalog
# 只读校验 galgame-catalog-data.json 完整性与格式规范
node scripts/validate-data.js

# 运行全套单元测试（17 项：含搜索/筛选/排序/备份/推荐/深链/迁移/封面/简介/回到顶部/PWA）
node --test tests/catalog.test.js
```

## 快捷键

- `/`：聚焦搜索框
- `Esc`：关闭详情抽屉或移动端筛选抽屉
- `←` / `→`：在详情抽屉中切换上一条 / 下一条作品
