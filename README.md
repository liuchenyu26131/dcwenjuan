# 和喜御南台业主大会指南与登记看板

本仓库只保存可公开的静态页面源码和去标识化汇总数据，不保存腾讯文档原始回答、姓名、房号、电话、逐户面积、委托书、选票或者任何访问令牌。

## 先从这里开始：每天只做四步

第一次操作可以严格按下面顺序做，不需要写代码，也不需要把每个填写者的身份证、姓名、房号、电话、面积或者每日答案写进 GitHub。

### 第 1 步：腾讯文档负责接收原始登记

在腾讯文档中分别建立匿名意见问卷和实名服务登记表。原始答案保存在腾讯文档受限后台，只给指定管理员和备份管理员权限。

“每人每天最多登记一次”应在腾讯文档的填写限制或者受控登记服务中解决。GitHub Pages 和本仓库的静态页面不能可靠识别同一填写者，不能仅靠浏览器缓存防止重复提交。

### 第 2 步：授权管理员汇总当天数字

每天或每半天由授权管理员从腾讯文档导出结果，在本地受控环境与正式业主清册核对、去重、核验委托状态，得到**只含人数的统计数字**。

不要将腾讯文档导出的原始表、逐户明细或者单人每日答案提交到本仓库。Git 历史会保留曾经提交过的个人信息，删除最新文件也不能保证清除历史、缓存或者副本。

### 第 3 步：在 GitHub 网页填写一个汇总 CSV

1. 打开 `tools/input/latest.template.csv`；
2. 复制该文件，在同一目录建立 `tools/input/latest.csv`；
3. 把模板里的中文提示逐项替换为当天统计数字；
4. 在 GitHub 网页提交 `tools/input/latest.csv` 到 `main` 分支。

模板中的比例不需要填写，脚本会根据人数和正式基数计算。面积、协助需求等没有时填 `0`。公开说明文字中不能填写手机号、身份证号、房号、姓名或者具体个人面积。

### 第 4 步：等待自动发布并检查看板

提交 `tools/input/latest.csv` 后，`.github/workflows/publish-progress.yml` 自动执行：

```bash
python tools/publish_progress.py --input tools/input/latest.csv --repo-root .
```

脚本校验数字关系、剔除未允许字段，并生成：

```text
dashboard/progress.json                 看板实时主源
dashboard/history/YYYY-MM-DD.json       当日最新一份快照
```

工作流把这两个结果提交回仓库。页面通过 GitHub API 读取新的 `progress.json`，通常几分钟内显示新数据；管理员可以手动点击看板“刷新数据”。如果校验失败，工作流会报错且不会覆盖线上最新汇总。

同一天再次提交 `latest.csv`，会以当天最后一次有效汇总覆盖当日历史快照；`progress.json` 同步更新。`latest.csv` 始终只是公开的汇总输入，不是个人明细数据库。

### 本地先试运行

复制模板并填好数字后，可以先在本地执行：

```bash
python tools/publish_progress.py --input tools/input/latest.csv --dry-run
```

该命令只在屏幕输出将要生成的 JSON，不写仓库。确认无误后再提交到 GitHub，或者在本机运行：

```bash
python tools/publish_progress.py --input tools/input/latest.csv
```

本地模式会写 `dashboard/progress.json` 和 `dashboard/history/日期.json`，但不会自动提交 Git。本工具只处理标准库，不需要安装第三方 Python 包。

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
  history/                    每日公开汇总快照
tools/
  publish_progress.py         校验并生成公开 JSON
  input/latest.template.csv   每日汇总填写模板
.github/workflows/publish-progress.yml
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
