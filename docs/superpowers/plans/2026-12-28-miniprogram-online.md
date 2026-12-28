# 小程序联网开发版实施计划

设计：`docs/superpowers/specs/2026-12-28-miniprogram-online-design.md`
执行方式：在当前会话中按顺序完成，每个任务先写测试，再写实现。工作区有其他会话未提交的改动，因此不自动提交 Git。

**目标：** 小程序可以微信登录、上传录音评分、查看记录，后端可经 Cloudflare Tunnel 部署。

**技术：** Node 22（`node:sqlite`、`node:test`）、微信小程序原生框架、Docker Compose。不新增依赖。

## 全局约束

- AppID 为 `wx09610ae67a8dd15d`，接口地址为 `https://py.al6s.cn`。
- AppSecret 不写入任何文件、日志或响应。
- 离线模式不发起网络请求。
- 不修改 `miniprogram/data/words.js` 和 `miniprogram.test.mjs`，另一个会话在使用。
- 现有 24 项测试必须继续通过。

## 任务 1：服务端微信登录

文件：新增 `wechat.mjs`、`wechat.test.mjs`；修改 `families.mjs`、`server.mjs`、`Dockerfile`、`docker-compose.yml`、`.env.example`。

- `families.login(req, account, password)`：从现有登录接口提取，含限流，返回家庭记录。
- `families.hooks.passwordChanged(familyId)`：修改密码时调用。
- `createWechat({ db, families, fetch, env })` 返回 `{ handlePublic, handle }`。
- `POST /api/auth/wechat` `{ code }` → `{ ok, bound: true, token }` 或 `{ ok, bound: false, ticket }`。
- `POST /api/auth/wechat/bind` `{ ticket, account, password }` → `{ ok, token }`。
- `POST /api/auth/wechat/unbind` `{ code }`，需登录 → `{ ok }`。

测试：未配置返回 503；未绑定、绑定、再次登录；密码错误后凭证仍可用；凭证过期和重复使用；家庭停用；修改密码后绑定失效；解除绑定；响应和日志不含密钥与 `session_key`。

## 任务 2：录音格式和例词

文件：修改 `server.mjs`、`content/extra.json`；新增 `scripts/build-server-ids.mjs`、`miniprogram/data/server-ids.js`、`miniprogram-online.test.mjs`。

- `extFromType('audio/mpeg')` 返回 `mp3`。
- `server-ids.js` 的结构为 `{ [声母]: { [例词]: 服务端编号 } }`。

测试：启动真实服务上传 mp3，检查扩展名；106 个例词都有对应编号，且声母和文字一致。

## 任务 3：小程序联网层

文件：新增 `miniprogram/utils/api.js`、`session.js`、`scoring.js`；修改 `config.js`、`project.config.json`、`utils/words.js`。

- `api.request({ path, method, data, header })`、`api.download(path)`、`api.login()`。
- `session.load()`、`bind()`、`unbind()`、`agree()`、`selectChild()`。
- `scoring.createSession(soundId, wordIds)`、`upload(sessionId, wordId, filePath)`、`assess(attemptId)`、`view(result)`。

测试：离线不请求；401 只重试一次；同时多个 401 只登录一次；未绑定时给出凭证。

## 任务 4：页面

文件：新增 `pages/login`、`pages/history`；修改 `pages/index`、`pages/practice`、`pages/about`、`app.json`。

测试：评分显示；换词后迟到的结果被丢弃；评分失败后重试不重复上传；不同意隐私说明时只在本机录音；未登录时仍可本机录音。

## 任务 5：部署和验证

文件：新增 `docker-compose.tunnel.yml`、`docs/server-deploy.md`；修改 `README.md`、`小程序提交物料/小程序提交填写物料.md` 的当前状态。

- 运行全部测试和 `docker compose config`。
- 用独立的镜像名、端口和临时数据卷启动容器，上传一段真实 mp3 并完成评分，然后只清理这次创建的容器和数据卷。不改动正在运行的 `pinyin-app-1`。
