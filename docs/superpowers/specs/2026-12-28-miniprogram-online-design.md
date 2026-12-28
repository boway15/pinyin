# 微信小程序联网开发版设计

日期：2026-12-28
状态：已确认

## 目标

在现有离线小程序原型上增加联网模式，供自己用开发版体验：微信一键登录、录音评分、练习记录。后端沿用现有服务，部署在 scm-agent 所在的 Win11 服务器，经 Cloudflare Tunnel 由 `https://py.al6s.cn` 访问。

### 不做的事

- 不做小程序内注册、支付、发音评测、今天的练习、兔兔陪练。
- 不提交审核。离线模式保留，供以后个人主体提审。
- 不改评分算法，不开启云端评测。
- 不自动迁移本机的练习数据。

## 两种模式

`miniprogram/config.js` 新增 `mode` 和 `apiBase`：

| | `offline` | `online`（开发版默认） |
|---|---|---|
| 登录 | 无 | 微信登录 |
| 录音 | 只留在手机 | 上传评分，手机上的临时文件照旧清理 |
| 记录 | 无 | 有 |
| 网络请求 | 不发起 | 只访问 `https://py.al6s.cn` |

两种模式都使用包内的 Kokoro 示范音，不使用 `msedge-tts`。「使用说明与隐私」和录音旁的提示按模式显示，联网模式不能再写“录音不会上传”。

`project.config.json` 的 `appid` 改为 `wx09610ae67a8dd15d`。

## 登录

1. 小程序调用 `wx.login` 取得 `code`，发到 `POST /api/auth/wechat`。
2. 服务端用 AppID 和 AppSecret 向微信换取 `openid`。
3. 已绑定：返回登录令牌。
4. 未绑定：返回一次性绑定凭证，小程序显示家庭账号和密码输入框，提交到 `POST /api/auth/wechat/bind`。验证通过后绑定并返回令牌。

以后打开小程序会自动登录。没有家庭账号的人无法进入。管理员先在浏览器打开同一地址的网页，用 `.env` 中的管理员账号登录并创建孩子档案，小程序再绑定这个账号。

规则：

- 一个微信只能绑定一个家庭，一个家庭可以绑定多个微信。
- 绑定凭证 10 分钟有效，绑定成功后立即失效，保存在内存中。
- 绑定接口沿用现有账号登录的限流；`/api/auth/wechat` 按 IP 限流。
- 新表 `wechat_bindings` 只保存 `openid` 的哈希值、家庭编号和绑定时间。`session_key` 不保存，也不返回。
- 家庭被停用时不能登录。修改家庭密码时，同时清除该家庭的微信绑定。
- 小程序可以解除绑定：重新取得 `code`，确认属于当前家庭后删除绑定并退出。
- 令牌沿用现有机制，30 天有效，保存在小程序本地存储中，通过 `Authorization: Bearer` 发送。

服务端新增环境变量 `WECHAT_APP_ID`、`WECHAT_APP_SECRET`。未配置时接口返回 503 和“尚未配置微信登录”。AppSecret 只放在服务器的 `.env` 中，不写入小程序、日志或 Git。

## 练习和评分

1. 首次录音前，如果家庭还没有同意隐私说明，先显示说明；同意后调用现有的 `/api/family/consent`。已同意的不重复调用，避免改动云端评测授权。
2. 进入一个声母时，用该声母的例词创建一次练习（`/api/sessions`）。
3. 录音结束后读取文件，以 `audio/mpeg` 原始内容发到 `/api/attempts`，再调用 `/api/attempts/:id/assess?stored=1`。
4. 显示分数、鼓励或提示语，以及「听到的是」。没有听清时只提示重录，不显示分数。

页面注明“评分仅供家庭练习参考”。录音时长上限沿用现有的 10 秒。

服务端 `extFromType` 需要增加 `audio/mpeg` → `mp3`，否则文件会被存成 `webm`。

### 例词对应

小程序共有 106 个例词，其中 92 个能直接对应到服务端的词语或音节，14 个需要补充：面包、蜂蜜、风车、电话、蝴蝶、月亮、可乐、老虎（h）、果汁、软糖、洗澡、早饭、蔬菜、扫地。月亮和软糖只在医院练习单里有，也一并补充，避免依赖练习单编号。

- 把这 14 个词加入服务端词库，网页版相应声母的词库也会多出这些词。
- 对应关系保存在新文件 `miniprogram/data/server-ids.js`。不写进 `words.js`，因为它由 `scripts/build-voice.mjs` 生成，会被覆盖。
- 测试保证每个例词都有对应词条，且声母一致。

## 练习记录

新页面 `pages/history`，读取现有 `/api/history` 最近 80 条，显示日期、词、分数和家长标记，可以回听。

播放组件不能携带登录令牌，所以先用 `wx.downloadFile` 带令牌下载，再播放临时文件。

有多个孩子时，页面顶部可以切换。选择保存在手机上，随请求以现有的 `X-Child-Id` 发送，重新登录后仍然有效。

## 小程序文件

- `utils/api.js`：请求、令牌、下载。收到 401 时重新登录并重试一次，仍失败则进入登录页。
- `utils/session.js`：微信登录、绑定、当前孩子、隐私同意状态。
- `pages/login`：绑定家庭账号。
- `pages/history`：练习记录。
- 修改 `pages/practice`、`pages/about`、`pages/index`、`app.js`、`app.json`、`config.js`、`project.config.json`。

服务端新增 `wechat.mjs`，负责换取 `openid` 和管理绑定凭证；`families.mjs` 接入绑定表和接口。`Dockerfile` 逐个列出 `.mjs`，必须加入 `wechat.mjs`。

## 出错时

| 情况 | 处理 |
|---|---|
| 没有网络或超时 | 提示后可重试，听示范和本机回放仍可使用 |
| 录音已上传、评分失败 | 保留录音，可点「再评一次」，不重复上传 |
| 换词或离开页面 | 丢弃迟到的评分结果，不显示到别的词上 |
| 微信接口失败 | 提示稍后再试，不影响已登录的用户 |
| 麦克风被拒绝 | 沿用现有说明和「去设置」 |

## 部署

新增 `docker-compose.tunnel.yml`，只启动 `app`，不启动 Caddy：

- 强制 `MULTI_FAMILY=1`、`COOKIE_SECURE=1`、`TRUST_PROXY=1`。本机现有配置免登录且默认是管理员，不能直接放到公网。
- 端口只绑定 `127.0.0.1`，默认 3002；部署前确认服务器上没有占用。
- 传入 `WECHAT_APP_ID`、`WECHAT_APP_SECRET`。
- 使用独立的项目名和数据卷，不影响 scm-agent。

服务器步骤写入 `docs/server-deploy.md`：

1. 服务器需要已安装 Git、Docker Desktop 和 cloudflared 服务，并能运行 Linux 容器。拉取代码，复制 `models/sensevoice`（约 240 MB，不在 Git 中）。
2. 填写 `.env`：管理员账号和密码、AppID、重置后的 AppSecret。
3. 启动容器，检查 `http://localhost:3002/api/health`。
4. 在现有 Tunnel 的 `config.yml` 中，把下面的内容加在 `http_status:404` 之前：

```yaml
  - hostname: py.al6s.cn
    service: http://localhost:3002
```

5. 执行 `cloudflared tunnel route dns scm-al6s py.al6s.cn`，再重启 `cloudflared` 服务。重启时 scm 会短暂中断，避开 08:50～10:00。
6. 检查 `https://py.al6s.cn/api/health` 和 `https://scm.al6s.cn/api/health`。

`py.al6s.cn` 不启用 Cloudflare Access，否则小程序请求会被拦截。scm-agent 的备份脚本不包含本项目，部署文档会另附数据卷备份命令。

## 微信后台

- 重置 AppSecret。原密钥已在聊天中出现。
- 在服务器域名中，把 `https://py.al6s.cn` 填入 request 和 downloadFile 合法域名。配置前，开发者工具可勾选“不校验合法域名”，手机需打开调试模式。
- 在用户隐私保护指引中声明麦克风。未声明时，录音接口可能无法调用。

## 待验证的风险

- **国内访问**：Cloudflare 节点可能在境外。需用手机流量、关闭代理测试上传和评分耗时。太慢时改用国内服务器，小程序只需更换 `apiBase`。
- **备案**：正式上线前，需向备案服务商确认当前接入方式符合要求。开发版体验不受影响。
- **服务器内存**：本机容器目前占用约 410 MB，评分时会更高，部署前需确认余量。

## 测试

自动测试：

- 已绑定、未绑定、凭证过期或重复使用、密码错误、家庭停用、修改密码后绑定失效、未配置密钥。微信接口使用模拟响应。
- 返回内容和日志中不出现 `session_key` 与 AppSecret。
- mp3 录音按正确扩展名保存并能评分。
- 106 个例词全部能对应到服务端词条。
- 离线模式不发起任何网络请求。
- 换词后，迟到的评分结果被丢弃。
- 401 只重新登录并重试一次。

现有测试必须继续通过。

真机验证（安卓和 iPhone）：首次绑定、再次打开自动登录、录音评分、断网重试、历史回听、切换到离线模式。
