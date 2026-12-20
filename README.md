# 和喜御南台业主大会指南与登记看板

本仓库只保存可公开的静态页面源码和去标识化汇总数据，不保存腾讯文档原始回答、姓名、房号、电话、逐户面积、委托书、选票或者任何访问令牌。

## 目录

```text
site/                         页面和样式源文件
  style.css                   指南源样式
  index.html                  指南模板
  guide.js                    指南交互
  dashboard-config.js         看板读取配置
  dashboard.js                看板读取、缓存和统计展示
  assets/lucide.min.js        本地图标库
  survey/                     问卷预览源码
  build.mjs                   单文件构建脚本
dist/
  i.html                      可部署的指南单文件
  survey.html                 可部署的问卷预览单文件
dashboard/
  progress.json               公开脱敏进度汇总
.github/workflows/build-site.yml
```

## 修改样式

指南样式只修改 `site/style.css`；问卷预览样式只修改 `site/survey/style.css`。不要直接手工编辑 `dist/i.html` 或 `dist/survey.html`，它们是构建产物。

推送到 `main` 后，GitHub Actions 会运行：

```bash
node site/build.mjs
```

工作流将更新后的 `dist/i.html`、`dist/survey.html` 自动提交回仓库。需要本地构建时，在仓库根目录运行同一命令。

部署到已有静态服务器时，只需取构建后的 `dist/i.html` 和 `dist/survey.html`，放在同一目录并保留文件名。CSS、JavaScript 和图标已经内嵌，不需要额外上传。

## 看板数据读取

`site/dashboard-config.js` 指向本仓库 `dashboard/progress.json`。读取顺序：

1. GitHub Contents API 实时主源，失败重试；
2. Fastly、Gcore、jsDelivr 与 gh-proxy 镜像兜底；
3. 浏览器 `localStorage` 保存上次成功数据；
4. 比较 `updatedAt`，较旧镜像不能覆盖本机新数据。

浏览器只读公开数据，不携带 GitHub 或腾讯文档密钥。API 匿名调用有每小时限额，因此自动刷新间隔为 30 分钟，页面也可手动刷新。

## 更新进度数据

由授权管理员从腾讯文档导出原始结果，在本地受控环境与正式业主清册核对、去重、汇总后，只把统计结果写入 `dashboard/progress.json`。

- `dataMode: "sample"` 显示“示例数据”；
- 正式数据改为 `dataMode: "live"`；
- 更新 `updatedAt` 为带时区的 ISO 8601 时间；
- 不提交任何个人明细或原始导出文件。

字段结构参见现有 `dashboard/progress.json`。面积预测只用于参会工作参考，不能代替依法核定的专有部分面积或者正式计票。

## 当前边界

`survey.html` 是问卷交互预览，不会上传或集中保存答案。正式收集应在腾讯文档建立收集表，再把公开填写链接配置为指南按钮目标。不得把腾讯文档原始结果表地址、登录态或者带口令链接写入本仓库。
