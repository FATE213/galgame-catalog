# Galgame 动画化大全 · 静态检索站点（v2）

面向个人收藏与检索的纯静态 PWA 应用（HTML + CSS + 原生 JavaScript），零构建步骤、零后端依赖、直接读取同目录 `galgame-catalog-data.json`（共 145 条记录：001–145，正表 135 条 + 附录待观察 10 条，原作厂商 71 家）。

线上地址：https://fate213.github.io/galgame-catalog/

## 文件结构

```text
galgame-catalog/
├── index.html                  # 页面结构、PWA 清单挂载、各视图与详情抽屉
├── styles.css                  # 深浅主题变量、吸顶工具栏、卡片占位封面、时间线与报告样式
├── app.js                      # 核心检索/筛选/推荐/厂商专题/收藏报告/PWA 注册逻辑
├── sw.js                       # Service Worker（页面外壳与 JSON 离线缓存 + 更新提示）
├── manifest.webmanifest        # PWA 应用清单（适配 GitHub Pages 子路径）
├── icons/                      # 自绘无版权矢量与 PNG 图标（icon.svg / 192 / 512）
├── galgame-catalog-data.json   # 唯一数据源（145 条原始 JSON）
├── scripts/validate-data.js    # 数据完整性只读校验脚本
├── tests/catalog.test.js       # 逻辑与 v2 新特性自动化测试套件
├── CHANGELOG.md                # v1 -> v2 变更日志
└── README.md                   # 本地运行、PWA 安装与部署说明
```

## v2 核心功能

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
3. **离线缓存机制**：首次访问时 Service Worker（`./sw.js`）会自动预缓存页面外壳、`galgame-catalog-data.json` 与图标；断网后可直接打开页面、执行检索、筛选、查看时间线/厂商专题及使用本地收藏功能（外部数据库跳转需联网）。
4. **版本更新**：当线上发布新版本后，页面顶部会显示「有新版本，点击刷新」横幅，点击后立即激活新缓存并重载。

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

# 运行全套单元测试（搜索、筛选、排序、备份、推荐、深链、迁移、厂商统计）
node --test tests/catalog.test.js
```

## 快捷键

- `/`：聚焦搜索框
- `Esc`：关闭详情抽屉或移动端筛选抽屉
- `←` / `→`：在详情抽屉中切换上一条 / 下一条作品
