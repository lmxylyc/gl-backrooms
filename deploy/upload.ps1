# ============================================================
# GL 层群宇宙 · 一键打包上传（Windows → 阿里云服务器）
# 用法（在 05-个人网站 目录下执行）:
#   .\deploy\upload.ps1 -Server 1.2.3.4 -User root -KeyPath C:\Users\51765\.ssh\id_ed25519
#   （不用密钥就省略 -KeyPath，会提示输入密码）
#
# 依赖: Windows 10/11 自带的 OpenSSH 客户端 + tar
# ============================================================
param(
  [Parameter(Mandatory = $true)][string]$Server,
  [string]$User = "root",
  [int]$SshPort = 22,
  [string]$KeyPath = "",
  [string]$Workspace = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = "Stop"

function Require-Cmd($name) {
  if (-not (Get-Command $name -ErrorAction SilentlyContinue)) {
    throw "缺少命令: $name（Windows 10/11 应自带 OpenSSH 与 tar；可在 设置→应用→可选功能 中安装）"
  }
}
Require-Cmd ssh
Require-Cmd scp
Require-Cmd tar

$keyArg = @()
if ($KeyPath) { $keyArg = @("-i", $KeyPath) }

$siteTar = Join-Path $env:TEMP "gl-site-$(Get-Random).tar.gz"
$srvTar = Join-Path $env:TEMP "gl-server-$(Get-Random).tar.gz"

try {
  Write-Host "==> 打包站点（gl-backrooms，排除 .git）"
  tar -czf $siteTar --exclude=.git -C $Workspace gl-backrooms

  Write-Host "==> 打包服务端（server/）"
  tar -czf $srvTar -C $Workspace server

  Write-Host "==> 上传到 $User@$Server:/tmp/"
  scp -P $SshPort @keyArg -o StrictHostKeyChecking=accept-new $siteTar "${User}@${Server}:/tmp/gl-site.tar.gz"
  scp -P $SshPort @keyArg -o StrictHostKeyChecking=accept-new $srvTar "${User}@${Server}:/tmp/gl-server.tar.gz"

  Write-Host "==> 服务器端解压与权限设置"
  $remote = @"
set -e
mkdir -p /var/www/gl /opt/gl-server
tar -xzf /tmp/gl-site.tar.gz -C /var/www/gl --strip-components=1
tar -xzf /tmp/gl-server.tar.gz -C /opt/gl-server --strip-components=1
mkdir -p /opt/gl-server
chown -R www-data:www-data /var/www/gl /opt/gl-server
chmod -R g+w /var/www/gl
rm -f /tmp/gl-site.tar.gz /tmp/gl-server.tar.gz
echo "UPLOAD OK"
"@
  ssh -p $SshPort @keyArg -o StrictHostKeyChecking=accept-new "${User}@${Server}" $remote
  if ($LASTEXITCODE -ne 0) { throw "远程解压失败，请检查上面的输出" }

  Write-Host ""
  Write-Host "✅ 站点与服务端代码已上传。接下来在服务器上执行（若尚未安装 nginx/node）:" -ForegroundColor Green
  Write-Host ""
  Write-Host "  # 1) 安装 nginx + Node 20（首次）"
  Write-Host "  apt update && apt install -y nginx curl"
  Write-Host "  curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt install -y nodejs"
  Write-Host ""
  Write-Host "  # 2) 安装本服务（deploy/ 目录里的两个文件需先上传到服务器, 可手动 scp）"
  Write-Host "  cp /root/gl-server.service /etc/systemd/system/  # 或 deploy/gl-server.service"
  Write-Host "  systemctl daemon-reload && systemctl enable --now gl-server"
  Write-Host "  journalctl -u gl-server -f   # 看到 serving ... 即成功"
  Write-Host ""
  Write-Host "  # 3) nginx 站点（deploy/nginx.conf → /etc/nginx/sites-available/gl.conf）"
  Write-Host "  ln -s /etc/nginx/sites-available/gl.conf /etc/nginx/sites-enabled/ 2>/dev/null || true"
  Write-Host "  nginx -t && systemctl reload nginx"
  Write-Host ""
  Write-Host "  # 4) HTTPS 证书（等 DNS 切到本机 IP 后执行）"
  Write-Host "  apt install -y certbot python3-certbot-nginx && certbot --nginx -d gl-backroom.cn -d www.gl-backroom.cn"
  Write-Host ""
  Write-Host "也可以把 deploy/gl-server.service 与 deploy/nginx.conf 也一并上传（脚本已附带说明）。"
}
finally {
  Remove-Item $siteTar, $srvTar -Force -ErrorAction SilentlyContinue
}
