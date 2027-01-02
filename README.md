# Galgame 动画化大全 · 静态检索站点

面向个人收藏与检索的纯静态 PWA 应用（HTML + CSS + 原生 JavaScript），零构建步骤、零后端依赖、直接读取同目录 `galgame-catalog-data.json`（共 146 条记录：001–146，正表 136 条 + 附录待观察 10 条，原作厂商 71 家）、`covers.json`（146 条外链封面映射）与 `synopses.json`（146 条中文剧情简介）。

线上地址：https://fate213.github.io/galgame-catalog/

## 文件结构

```text
galgame-catalog/
├── index.html                  # 页面结构、Hero 拼贴区、居中详情浮层、回到顶部与移动端底部导航
├── styles.css                  # 统一视觉变量系统、3:4 海报墙、居中详情卡、微交互与深浅主题
├── app.js                      # 核心检索（含简介索引）/筛选/推荐/专题/报告/海报与详情逻辑
├── sw.js                       # Service Worker（外壳/JSON 预缓存 + 外链封面运行时缓存）
├── manifest.webmanifest        # PWA 应用清单（适配 GitHub Pages 子路径）
├── icons/                      # 网站与 PWA 图标（favicon.png / brand-icon.png / 192 / 512）
├── assets/whale/               # 鲸鱼娘主题开/关灯动画素材（idle / light-on / light-off WebP）
├── galgame-catalog-data.json   # 唯一目录数据源（146 条原始 JSON，含 #146 增补）
├── covers.json                 # 外链封面映射表（146/146 条远程 URL 与置信度）
├── cover-audit-report.md       # 146 条作品封面匹配明细审计表
├── synopses.json               # 146 条剧情简介映射表（Bangumi 中文 + VNDB 汉化兜底）
├── synopsis-audit-report.md    # 146 条剧情简介覆盖率、删节与抽查核对报告
├── scripts/
│   ├── validate-data.js        # 数据完整性只读校验脚本
│   ├── cover-overrides.json    # 封面人工兜底覆盖表
│   ├── synopsis-overrides.json # 剧情简介人工汉化覆盖表
│   ├── fetch-covers.mjs        # 无依赖封面匹配脚本（Bangumi 主源 + VNDB 兜底）
│   └── fetch-synopses.mjs      # 无依赖剧情简介抓取脚本（支持清洗/句末截断/成人向适度删节）
├── tests/catalog.test.js       # 自动化测试套件（19 项）
├── LICENSE                     # MIT 开源许可证（适用于站点代码与自绘图标）
├── CHANGELOG.md                # 版本变更日志
└── README.md                   # 本地运行、抓取脚本、PWA 安装与部署说明
```

## 核心功能

- **多视图与竖版海报墙**：支持 3:4 竖版海报墙（含「纯享」极简画廊切换，同图高斯模糊衬底 + 完整封面展示，无封面平滑回退占位）、表格（含缩略图列）与动画首播年份时间线三视图；支持按章节（21 组）、厂商、形式、类型、标签、年代、是否附录及个人收藏状态叠加筛选，计数统一带「部」单位。
- **三语与剧情检索**：支持中/日/英标题、厂商、标签、编号及剧情简介关键词即时模糊搜索（`/` 或 `Ctrl+K` 聚焦），命中词高亮、轻微拼写容错、最近搜索历史与热门标签快捷 chips。
- **居中详情浮层与剧情简介**：桌面端以居中浮动卡片展示左海报（含取景框角标与点击复制主题色标）右信息的双栏结构，移动端改为底部升起大圆角卡；完整呈现 146 部作品剧情简介（Bangumi 中文主源 + VNDB 汉化兜底）、原始字段、**内嵌同厂/同标签相似作品推荐**、外部数据库检索链接（VNDB / Bangumi / AniDB）、`?id=` 深链分享、上下条切换、**「自动放映」幻灯片轮播**与「再抽一部」。
- **成人向封面保护**：第 16 章及 VNDB `image.sexual >= 1` 作品默认使用居中毛玻璃海报卡遮罩保护，支持单张点击解锁、详情重新遮盖及左侧「模糊成人向封面」全局开关（`localStorage` 持久化）。
- **厂商专题、猜你想看与收藏报告**：支持点击厂商查看专属专题页；基于收藏与观看状态的「猜你想看」个性化推荐；支持个人收藏统计与 Canvas 纯文字渐变分享卡片导出（PNG）及 JSON 备份导入恢复。
- **外观、动效与 PWA 离线**：深蓝紫+粉深色主题与高对比浅色主题切换、Hero 拼贴横幅、右下角「回到顶部」悬浮按钮、移动端固定底部导航栏；支持安装至桌面/手机主屏幕与断网离线检索（详细版本记录见 [CHANGELOG.md](./CHANGELOG.md)）。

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
3. **离线缓存机制**：首次访问时 Service Worker（`./sw.js`）会自动预缓存页面外壳、`galgame-catalog-data.json`、`covers.json`、`synopses.json` 与图标；不预缓存 146 张外链封面图，仅对已浏览的 Bangumi/VNDB 封面保留上限 80 张的运行时缓存。断网后可直接打开页面、执行检索、筛选、查看简介/时间线/厂商专题及使用本地收藏功能，未缓存封面自动回退为渐变首字占位。
4. **版本更新**：当线上发布新版本后，页面顶部会显示「有新版本，点击刷新」横幅，点击后立即激活新缓存并重载。

## 封面与简介抓取脚本用法

`scripts/fetch-covers.mjs` 与 `scripts/fetch-synopses.mjs` 均仅使用 Node.js 内置模块（建议 Node 18+），无第三方依赖：

- **简介来源与处理**：优先按 `covers.json` 中 Bangumi ID 拉取 `GET /v0/subjects/{id}` 中文 `summary`，无中文或 VNDB/附录条目自动回退 `POST https://api.vndb.org/kana/vn` 英文 `description` 并支持通过 `scripts/synopsis-overrides.json` 进行中文覆盖；自动去除 HTML/BBCode、在句末截断至约 300 字内，并对第 16 章过细表述做适度删节；断点缓存存于 `scripts/.synopsis-cache.json`，输出 `synopses.json` 与 `synopsis-audit-report.md`。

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

## 开源许可与版权声明

- 本项目的网页源码（`index.html`、`styles.css`、`app.js`、`sw.js`）与工具测试脚本基于 [MIT License](./LICENSE) 开源。
- 仓库内的站点展示图标、作品封面外链（`covers.json`）与剧情简介文本（`synopses.json`）仅用于非商业性个人资料索引与检索展示，相应版权归原作品权利方以及 Bangumi / VNDB 贡献者所有，不适用上述 MIT 授权。如有版权疑义可随时联系移除。
