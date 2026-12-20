# 和喜御南台业主大会指南与一户一档登记

本项目已经部署在 OpenWrt/iStoreOS 软路由上，形成不依赖第三方问卷平台的轻量自托管服务。

## 一、线上入口

```text
推荐业主入口：  https://sps.yy-gp.com/h3reo/i.html （用发布包根目录 i.html 覆盖）
管理员台账：    https://hexi.ominivita.ltd:8443/admin.html
后端接口：      https://hexi.ominivita.ltd:8443/api/progress
```

`ominivita.ltd` 未办理ICP备案，直接作为微信内顶级网页可能触发安全提醒。因此推荐把业主指南和登记表部署在已有的 `sps.yy-gp.com` 静态入口，页面在后台调用 `hexi.ominivita.ltd:8443/api/*`。后端域名只用于跨域接口，不直接发给业主在微信中打开。

业主入口使用 `/h3reo/i.html`。`/hklmf/i.html` 当前仍是旧的管理员页面，不要再作为指南链接发送给业主。静态服务器上必须用发布包根目录 `i.html` 覆盖 `/h3reo/i.html`，否则业主看到的仍是旧版指南。

当前后端只提供 IPv6 AAAA。支持 IPv6 的设备可以提交登记；只有 IPv4 的网络无法连接后端。管理员页面也只在需要管理时打开，不向业主群发布。

根目录 `i.html` 已采用参考公众号长文的窄栏卡片式阅读布局，保留活力橙提示和深色重点区，并把完整 Lucide 图标库裁剪为页面实际使用的图标子集。单文件约200 KB，不依赖外部图标 CDN。页面提供浏览器原生语音朗读，可暂停、继续、停止、选择中文音色和语速，并可点击朗读进度跳转；正文不会上传到第三方语音服务。

## 二、系统结构

```text
业主浏览器
  ├─ 阅读指南
  ├─ 选择期数、栋数、楼层、房号尾号
  ├─ 填写房产证面积、参与人姓名和身份
  └─ HTTPS POST /api/register
              │
              ▼
OpenWrt Caddy :8443
  ├─ /、/admin.html 静态页面
  └─ /api/* → 127.0.0.1:8787
              │
              ▼
Go 登记 API（仅本机监听）
              │
              ▼
SQLite /srv/hexi/data/registrations.sqlite3
              │
              └─ 每小时自动 VACUUM INTO 备份到 /srv/hexi/backups
```

登记资料只进入软路由私有 SQLite。公开接口 `/api/progress` 只查询汇总数字，不返回姓名、房号、逐户面积、回执或个人登记记录。

## 三、一户一档规则

唯一键为：

```text
期数|栋数|楼层|房号尾号
```

例如“二期、十七栋、十七层、02室”为 `二期|17|17|02`，标准房号为 `1702室`。SQLite 对 `household_key` 设置 UNIQUE 约束，同一户第二次提交返回 HTTP 409，不覆盖第一份成功记录。

房产证面积、参与人姓名和身份不是唯一键。填错时由管理员删除原记录后，业主再重新提交。

## 四、业主登记

业主打开 `https://hexi.ominivita.ltd:8443/`，点击“一户一档登记”，填写：

- 期数：一期、二期；
- 栋数：一栋至五十栋；
- 楼层：1层至20层；
- 房号尾号：01室至08室；
- 不动产权证或房产证载明建筑面积；
- 参与本次业主大会的业主代表姓名；
- 参与人身份：业主本人、共有权人推选代表、单位授权代表或书面委托代理人。

提交成功后只获得一个随机回执编号，页面不提供个人记录查询入口，其他业主不能查看登记内容。

## 五、管理员操作

打开 `https://hexi.ominivita.ltd:8443/admin.html`，输入管理员令牌文件中的内容：

```text
_管理员私密/cloudflare-admin-api-token.txt
```

令牌只保存在当前页面内存，不写入 localStorage。管理员可以：

- 实时查看 SQLite 全部登记；
- 对照正式业主清册核验或取消核验；
- 删除错误记录，释放唯一户号供重新填写；
- 导出含真实明细的本地 CSV；
- 设置正式业主代表总数和专有部分总面积；
- 自动计算“双三分之二”参与人数、参与面积最低门槛；
- 每次核验后公开汇总立即更新。

正式统计前，应依据正式业主清册填写业主代表总数和专有部分总面积。看板会公开这两个分母，以及不少于总数三分之二的参与人数、面积最低要求。管理员不能用测试数字代替正式基数；未配置完整时显示“待设置”。

看板另设“小区基础数据核验”区，公开总楼栋数、总户数、已售户数、未售户数、总专有面积、已售对应面积和未售对应面积，并自动校验“已售＋未售＝总数”。这些资料主要由建设单位按条例第二十五条提供、筹备组按第二十七条核对，物业公司配合核对交付和经营资料；不能把建设单位、筹备组的法定义务全部写成物业公司的公示义务。如实际包含安置房、自持房等其他类别，应先公开分类口径，不能为了闭合校验强行归入已售或未售。

管理员密码或令牌不能发到群、写入网页源码或提交 GitHub。原加密登记码与本地解密方式已停用。

系统实行操作留痕：提交、核验、取消核验、作废、保存/重置正式基数、导出真实CSV都会写入只追加的 `audit_logs`。作废必须填写原因，原记录保留为已作废状态并释放唯一户号，不能无痕删除。主要管理员持有完整权限；复核员令牌可查看和核验，但不能修改正式基数或导出真实明细。复核员令牌单独保存在 `_管理员私密/hexi-reviewer-token.txt`。

数据库、WAL、备份目录权限为700，文件权限为600。此前的测试基数已重置，真实登记记录未删除。

## 六、OpenWrt 服务

核心服务均由 procd 管理并设置开机启动：

```text
/usr/bin/ddns-go        /etc/init.d/ddns-go
/usr/bin/caddy          /etc/init.d/caddy
/usr/bin/hexi-api       /etc/init.d/hexi-api
```

配置文件：

```text
/etc/hexi/Caddyfile
/etc/hexi/tls/fullchain.pem
/etc/hexi/tls/key.pem
/etc/hexi/admin_token
/srv/hexi/data/registrations.sqlite3
```

`ddns-go` 监听局域网 `192.168.100.1:9876`，用于在软路由界面查看 AAAA 更新状态；不对公网开放。Caddy 仅开放 IPv6 TCP 8443。`hexi-api` 只监听 `127.0.0.1:8787`。实测宽带侧拦截标准443入站，因此保留8443专用端口。

## 七、IPv6 与 HTTPS

当前运营商分配公网 IPv6，未分配公网 IPv4。OpenWrt 已启用 DHCPv6-PD，并把 `/60` 中的 `/64` 分配给 LAN；路由器固定使用后缀 `::1`。

```text
hexi.ominivita.ltd AAAA → 当前 LAN 前缀 + ::1
TTL：600秒
```

前缀变化后由 `ddns-go` 每分钟检测并更新 DNSPod AAAA。HTTPS 证书由 acme.sh 使用 DNSPod DNS-01 签发，与 IPv6 地址变化无关；acme.sh 已安装 cron，续期后自动重载 Caddy。

## 八、备份与恢复

`hexi-api` 每小时使用 SQLite `VACUUM INTO` 生成一致性备份：

```text
/srv/hexi/backups/registrations-YYYYMMDD.sqlite3
```

备份保留约8天，权限 root-only。它们包含真实个人信息，只能保存在软路由私密目录或离线加密介质，不能上传 GitHub 或公开网盘。

OpenWrt 配置备份保存在本地：

```text
_管理员私密/openwrt-before-hexi.tar.gz
```

正式收集前应再备份一次部署后的配置。恢复 SQLite 前先停止 `hexi-api`，用已验证的备份文件替换数据库，再启动服务。

## 九、源码与部署

```text
site/                 指南、登记页、管理员页源文件
site/admin/           管理员前端
i.html                直接发布到静态服务器的业主单文件
dist/i.html           构建后的业主单文件
dist/admin.html       构建后的管理员单文件
hexi-api/             Go + SQLite API 源码
cloudflare-worker/    国内不可用的 Cloudflare 技术验证，已不在上线链路
```

构建前端：

```bash
node site/build.mjs
```

构建 x86_64 Linux API：

```bash
GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o hexi-api-linux-amd64 .
```

## 十、安全与使用边界

- 只开放 IPv6 TCP 8443；不开放 LuCI、SSH、ddns-go 管理页或 API 8787。
- 登记接口是公开写入端点，允许业主提交，但没有公开读取接口。
- 管理员接口必须携带高熵 Bearer Token，令牌只保存在 OpenWrt root-only 文件和当前管理员页面内存。
- 静态页面不能代替产权核验；管理员应使用正式业主清册核对，核验状态才计入公开汇总。
- 公开汇总不含个人明细，也不能替代正式签到、选票或法定计票。
- 家庭停电、软路由故障或运营商网络中断时服务会暂时不可用；重要数据应保留离线 SQLite 备份。
- 原始个人资料不得提交 GitHub。`dashboard/progress.json` 仅保留历史示例或可选脱敏快照。

指南的“候选人知情与核验”部分已详细说明十五日前公示、推荐来源、积极条件、不得任职情形、利益冲突、审核结论与原始隐私的边界、缴费任后监督和书面异议渠道。
