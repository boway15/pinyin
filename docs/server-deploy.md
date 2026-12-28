# 部署到 scm-agent 服务器

把兔兔构音部署到 Win11 服务器，经现有的 Cloudflare Tunnel 由 `https://py.al6s.cn` 访问。命令在服务器的 PowerShell 中运行。

避开 08:50～10:00 的库存流水线高峰，因为第 4 步会让 scm 短暂中断。

## 1. 准备代码和模型

代码需要先从开发机提交并推送到 GitHub。

```powershell
cd D:\projects
git clone https://github.com/boway15/pinyin.git
cd pinyin
```

语音模型不在 Git 中。从开发机复制 `models\sensevoice` 下的两个文件到服务器的同一位置：

- `D:\projects\pinyin\models\sensevoice\model.int8.onnx`（约 240 MB）
- `D:\projects\pinyin\models\sensevoice\tokens.txt`

检查内存和端口。最后一条没有输出，表示 3002 端口可用：

```powershell
docker stats --no-stream
Get-NetTCPConnection -LocalPort 3002 -ErrorAction SilentlyContinue
```

## 2. 填写 .env

```powershell
Copy-Item .env.example .env
notepad .env
```

加入或修改以下几项。AppSecret 使用在微信后台重置后的新值：

```text
APP_HOST_PORT=3002
ADMIN_ACCOUNT=你的账号
ADMIN_PASSWORD=至少 8 位的密码
WECHAT_APP_ID=wx09610ae67a8dd15d
WECHAT_APP_SECRET=重置后的密钥
```

`ADMIN_PASSWORD` 只在首次创建管理员时使用，以后请在网页中修改密码。

## 3. 启动

```powershell
docker compose -p pinyin -f docker-compose.tunnel.yml up -d --build
curl.exe -s http://localhost:3002/api/health
curl.exe -s http://localhost:3002/api/settings
```

第一条应返回 `{"ok":true}`。第二条必须包含 `"loginRequired":true`，否则不要继续开放公网访问。

如果构建时连不上 Docker Hub，先检查服务器的代理或镜像加速设置。

## 4. 接入 Tunnel

先备份配置，再编辑：

```powershell
Copy-Item "$env:USERPROFILE\.cloudflared\config.yml" "$env:USERPROFILE\.cloudflared\config.before-pinyin.yml"
notepad "$env:USERPROFILE\.cloudflared\config.yml"
```

在 `http_status:404` 之前加入两行，原有内容不变：

```yaml
ingress:
  - hostname: scm.al6s.cn
    service: http://localhost:8081
  - hostname: py.al6s.cn
    service: http://localhost:3002
  - service: http_status:404
```

检查配置，添加域名解析，再重启服务：

```powershell
cloudflared tunnel ingress validate
cloudflared tunnel route dns scm-al6s py.al6s.cn
Restart-Service cloudflared
curl.exe -s https://py.al6s.cn/api/health
curl.exe -s https://scm.al6s.cn/api/health
```

如果 Tunnel 名称不是 `scm-al6s`，以 `config.yml` 中的 `tunnel` 为准。两个地址都正常才算完成。scm 异常时，恢复备份的 `config.yml` 并重启 `cloudflared`。

不要给 `py.al6s.cn` 启用 Cloudflare Access，否则小程序请求会被拦截。

## 5. 创建孩子档案

在浏览器打开 `https://py.al6s.cn`，用管理员账号登录，在「家长」→「孩子与家庭管理」中确认孩子的昵称。小程序首次登录时绑定这个账号。

## 6. 微信后台和开发者工具

1. 在「开发管理」→「服务器域名」中，把 `https://py.al6s.cn` 填入 request 和 downloadFile 合法域名。
2. 在用户隐私保护指引中声明麦克风。
3. 用微信开发者工具导入 `miniprogram` 目录，点「预览」并用手机扫码。

域名尚未配置成功时，可在开发者工具的「详情」→「本地设置」中勾选不校验合法域名。手机上需在小程序右上角菜单中打开调试。

用手机流量、关闭代理测试一次录音和评分，确认国内网络下的速度。

## 更新

```powershell
cd D:\projects\pinyin
git pull
docker compose -p pinyin -f docker-compose.tunnel.yml up -d --build
curl.exe -s https://py.al6s.cn/api/health
```

## 备份

scm-agent 的备份脚本不包含本项目。备份时会短暂停止服务，以保证数据库和录音一致：

```powershell
New-Item -ItemType Directory -Force D:\backup | Out-Null
docker compose -p pinyin -f docker-compose.tunnel.yml stop
docker run --rm -v pinyin_practice-data:/data:ro -v D:\backup:/backup alpine tar czf "/backup/pinyin_$(Get-Date -Format yyyyMMdd_HHmm).tgz" -C /data .
docker compose -p pinyin -f docker-compose.tunnel.yml start
```

不要运行 `docker compose down -v`，它会删除练习记录和录音。
