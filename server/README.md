# GL 层群宇宙 · 内容服务（server/）

零依赖 Node.js（>= 18）。作用是替代原来的 **GitHub Actions + 写入令牌** 链路：
作者不再依赖 `api.github.com`，注册/登录/保存/删除/管理全部由这台服务器完成，
静态页面仍由 nginx 托管。

## 本地自测（Windows）

```powershell
cd C:\Users\51765\Desktop\05-个人网站
node server\server.js
# 打开 http://127.0.0.1:8787/        （站点首页）
# 打开 http://127.0.0.1:8787/editor/ （创作端口）
```

- 默认 `SITE_DIR=..\gl-backrooms`（即本仓库的站点目录），`PORT=8787`。
- 会话密钥默认写到当前目录 `.gl-session-secret`（务必加入 .gitignore，别提交）。
- 内容写入会直接改动本地 `gl-backrooms/content/` 与 `gl-backrooms/w/`，建议自测时先备份或复制一份站点目录：

```powershell
Copy-Item -Recurse gl-backrooms "$env:TEMP\gl-test" -Force
node server\server.js   # 配合 $env:SITE_DIR="C:\Users\51765\AppData\Local\Temp\gl-test"
```

## 部署到服务器（阿里云香港轻量/ECS）

```bash
# 1) 安装 Node 20
curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt install -y nodejs nginx

# 2) 上传（在 Windows 本地执行 deploy/upload.ps1 后，文件在 /var/www/gl 与 /opt/gl-server）

# 3) 启动服务
cp /path/to/gl-server.service /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now gl-server
journalctl -u gl-server -f

# 4) nginx 站点
cp /path/to/nginx.conf /etc/nginx/sites-available/gl.conf
ln -s /etc/nginx/sites-available/gl.conf /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx

# 5) HTTPS
apt install -y certbot python3-certbot-nginx
certbot --nginx -d gl-backroom.cn -d www.gl-backroom.cn
```

## 接口一览（供前端改造对照）

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | /api/health | 公开 | 健康检查 |
| GET | /api/config | 公开 | 站点名 / 开放注册 / 是否需初始化 |
| GET | /api/config/full | admin | 含设立密钥 |
| PUT | /api/config | admin | 改站点名 / 开放注册 / 设立密钥 |
| POST | /api/register | 公开 | {u, display, pass, setupKey}，首个站长用设立密钥创建 |
| POST | /api/login | 公开 | {u, pass} → 种会话 Cookie |
| POST | /api/logout | 登录 | 退出 |
| GET | /api/me | 登录 | 当前账号 |
| GET | /api/users | admin | 账号列表 |
| POST | /api/users | admin | {action: approve/reject/role/password/delete, u, ...} |
| POST | /api/save | admin/author | {files:[{path,b64}], dels:[path], message}，只允许 content/ 与 w/ |
| GET | /api/pages | 公开 | w/ 页面清单（w/index.json） |
| GET | /api/list?dir=content/archives | 公开 | 目录枚举 |
| GET | /api/file?path=content/users.json | 公开 | 读单文件（base64） |

数据兼容性：
- `users.json` 的「盐 + SHA-256」格式与编辑器一致（`sha256(salt + "::" + 密码)`），现有 3 个账号**无需重注册**。
- `site-config.json` 的 `tokenEnc` 字段不再使用（服务端会话取代写作口令），可以删掉 `token`/`tokenEnc` 字段。
- `w/index.json` 由服务端在每次保存/删除后自动重建，无需手工维护。
