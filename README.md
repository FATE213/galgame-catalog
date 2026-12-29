# Galgame 动画化大全 · 静态检索站点

面向个人收藏与检索的纯静态站点（HTML + CSS + 原生 JavaScript），零构建步骤、零后端依赖、直接读取同目录 `galgame-catalog-data.json`（共 145 条记录：001–145，正表 135 条 + 附录待观察 10 条）。

## 文件结构

```text
galgame-catalog/
├── index.html                  # 页面结构与详情抽屉/统计区
├── styles.css                  # 深浅主题变量、卡片占位封面、表格与响应式样式
├── app.js                      # 数据加载、多维筛选、排序、统计图表、收藏备份与 URL 同步
├── galgame-catalog-data.json   # 唯一数据源（145 条原始 JSON）
├── scripts/validate-data.js    # 数据完整性校验脚本
├── tests/catalog.test.js       # 搜索/筛选/排序/备份自动化测试
└── README.md                   # 本地运行与 GitHub Pages 部署说明
```

## 本地运行

由于浏览器出于安全策略不允许 `file://` 协议直接 `fetch` 本地 JSON，请使用任意静态 HTTP 服务器打开本目录：

### 方法一：Python 内置服务器（推荐）

```bash
cd galgame-catalog
python -m http.server 8080
```

浏览器访问：`http://localhost:8080/`

### 方法二：Node.js `serve` / `http-server`

```bash
cd galgame-catalog
npx serve .
```

### 方法三：VS Code Live Server

用 VS Code 打开 `galgame-catalog` 文件夹，右键 `index.html` 选择 **Open with Live Server**。

## 部署到 GitHub Pages

1. 在 GitHub 新建一个仓库（例如 `galgame-catalog`）。
2. 将本目录内全部文件（`index.html`、`styles.css`、`app.js`、`galgame-catalog-data.json`、`README.md`）推送到仓库的 `main` 分支根目录。
3. 打开仓库的 **Settings → Pages**：
   - **Source** 选择 **Deploy from a branch**
   - **Branch** 选择 `main` / `/ (root)` 并保存。
4. 等待约 1 分钟后即可通过 `https://<你的用户名>.github.io/galgame-catalog/` 访问。

## 数据校验与自动化测试

```bash
cd galgame-catalog
# 只读校验 galgame-catalog-data.json 完整性与格式规范
node scripts/validate-data.js

# 运行搜索、筛选、异常年份排序与收藏导入导出单元测试
node --test tests/catalog.test.js
```

## 快捷键与使用说明

- `/`：快速聚焦搜索框（支持中/日/英标题、厂商、标签、编号模糊检索）。
- `Esc`：关闭详情抽屉或移动端筛选抽屉。
- 个人收藏与「想看 / 在看 / 看过」状态保存在浏览器 `localStorage` 中，可通过侧边栏「导出 JSON / 导入恢复」跨设备迁移。
