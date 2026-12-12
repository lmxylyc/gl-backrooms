# ============================================================
# GL 层群宇宙 · 服务器部署脚本（Windows 本地 → 阿里云 ECS）
# 用法: python deploy\deploy.py
# 把站点(gl-backrooms) 与 Node 后端(server/) 上传到服务器,
# 安装 nginx + Node, 配置 systemd 与站点, 并做部署自检。
# ============================================================
import os
import sys
import time
import tarfile
import paramiko

HOST = "47.101.30.153"
USER = "root"
PASS = "Lyc0011@163.com"

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # 05-个人网站
SITE_DIR = os.path.join(BASE, "gl-backrooms")
SERVER_DIR = os.path.join(BASE, "server")
DEPLOY_DIR = os.path.join(BASE, "deploy")
TMP = os.environ.get("TEMP", "C:\\Windows\\Temp")

def log(msg):
    print("==> " + msg, flush=True)

def run(c, cmd, timeout=600, label=None):
    """执行远程命令, 返回 (exit_status, output)"""
    chan = c.get_transport().open_session()
    chan.settimeout(timeout)
    chan.exec_command(cmd)
    out = []
    deadline = time.time() + timeout
    while True:
        if chan.recv_ready():
            out.append(chan.recv(65536).decode("utf-8", "replace"))
        if chan.recv_stderr_ready():
            out.append(chan.recv_stderr(65536).decode("utf-8", "replace"))
        if chan.exit_status_ready():
            while chan.recv_ready():
                out.append(chan.recv(65536).decode("utf-8", "replace"))
            while chan.recv_stderr_ready():
                out.append(chan.recv_stderr(65536).decode("utf-8", "replace"))
            break
        if time.time() > deadline:
            chan.close()
            return -1, "".join(out) + "\n[TIMEOUT after %ss]" % timeout
        time.sleep(0.05)
    status = chan.recv_exit_status()
    return status, "".join(out)

def must(c, cmd, timeout=600, label=""):
    status, out = run(c, cmd, timeout)
    if label:
        log(label)
    if out.strip():
        print(out[-3000:] if len(out) > 3000 else out)
    if status != 0:
        raise SystemExit("命令失败(exit=%s): %s" % (status, cmd[:120]))
    return out

def main():
    log("连接 %s ..." % HOST)
    c = paramiko.SSHClient()
    c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    c.connect(HOST, username=USER, password=PASS, timeout=20, banner_timeout=20, auth_timeout=20)
    log("SSH 连接成功")

    # ---- 1. 本地打包站点 ----
    site_tar = os.path.join(TMP, "gl-site.tar.gz")
    log("打包站点 %s" % site_tar)
    with tarfile.open(site_tar, "w:gz") as tf:
        for root, dirs, files in os.walk(SITE_DIR):
            dirs[:] = [d for d in dirs if d not in (".git", ".github", "node_modules")]
            for f in files:
                full = os.path.join(root, f)
                rel = os.path.relpath(full, SITE_DIR)
                tf.add(full, arcname="gl-backrooms/" + rel.replace("\\", "/"))
    log("站点包大小: %.1f MB" % (os.path.getsize(site_tar) / 1048576))

    # ---- 2. 上传 ----
    sftp = c.open_sftp()
    for local, remote in [(site_tar, "/tmp/gl-site.tar.gz")]:
        log("上传 %s -> %s" % (os.path.basename(local), remote))
        sftp.put(local, remote)
    sftp.close()

    # ---- 3. 安装依赖 ----
    must(c, "export DEBIAN_FRONTEND=noninteractive; apt-get update -qq && apt-get install -y -qq nginx curl >/dev/null 2>&1 && (command -v node || (curl -fsSL https://deb.nodesource.com/setup_20.x | bash - >/dev/null 2>&1 && apt-get install -y -qq nodejs >/dev/null 2>&1)) && node -v && nginx -v", timeout=900, label="安装 nginx 与 Node（首次可能 3-5 分钟）")

    # ---- 4. 解压站点 + 上传服务端 ----
    must(c, "mkdir -p /var/www/gl /opt/gl-server && tar -xzf /tmp/gl-site.tar.gz -C /var/www/gl --strip-components=1 && rm -f /tmp/gl-site.tar.gz && ls /var/www/gl | head", label="解压站点")

    sftp = c.open_sftp()
    for local_name, remote in [
        ("server.js", "/opt/gl-server/server.js"),
        ("README.md", "/opt/gl-server/README.md"),
    ]:
        sftp.put(os.path.join(SERVER_DIR, local_name), remote)
    for local_name, remote in [
        ("nginx.conf", "/etc/nginx/sites-available/gl.conf"),
        ("gl-server.service", "/etc/systemd/system/gl-server.service"),
    ]:
        sftp.put(os.path.join(DEPLOY_DIR, local_name), remote)
    sftp.close()

    # ---- 5. 权限 + 服务 + nginx ----
    must(c,
         "chown -R www-data:www-data /var/www/gl /opt/gl-server && "
         "rm -f /etc/nginx/sites-enabled/default && "
         "ln -sf /etc/nginx/sites-available/gl.conf /etc/nginx/sites-enabled/gl.conf && "
         "systemctl daemon-reload && systemctl enable --now gl-server && "
         "sleep 2 && systemctl is-active gl-server && "
         "nginx -t 2>&1 && systemctl reload nginx",
         label="配置服务与 nginx")

    # ---- 6. 自检 ----
    out = must(c, "curl -s -m 10 http://127.0.0.1:8787/api/health", label="后端健康检查")
    if '"ok":true' not in out.replace(" ", ""):
        raise SystemExit("后端健康检查失败: " + out)
    must(c, "curl -s -m 10 -H 'Host: gl-backroom.cn' http://127.0.0.1/ | head -c 400", label="nginx 站点自检")
    log("全部完成 ✅")
    c.close()

if __name__ == "__main__":
    main()
