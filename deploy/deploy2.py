# 部署更新: 上传新的站点文件 + server.js 到服务器, 重启后端
import os, time, tarfile, paramiko

HOST, USER, PASS = "47.101.30.153", "root", "Lyc0011@163.com"
BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE_DIR = os.path.join(BASE, "gl-backrooms")
SERVER_DIR = os.path.join(BASE, "server")
TMP = os.environ.get("TEMP", "C:\\Windows\\Temp")

def run(c, cmd, timeout=120):
    ch = c.get_transport().open_session()
    ch.settimeout(timeout)
    ch.exec_command(cmd)
    out = []
    deadline = time.time() + timeout
    while True:
        if ch.recv_ready():
            out.append(ch.recv(65536).decode("utf-8", "replace"))
        if ch.recv_stderr_ready():
            out.append(ch.recv_stderr(65536).decode("utf-8", "replace"))
        if ch.exit_status_ready():
            while ch.recv_ready():
                out.append(ch.recv(65536).decode("utf-8", "replace"))
            while ch.recv_stderr_ready():
                out.append(ch.recv_stderr(65536).decode("utf-8", "replace"))
            break
        if time.time() > deadline:
            ch.close()
            return -1, "".join(out) + "\n[TIMEOUT]"
        time.sleep(0.05)
    return ch.recv_exit_status(), "".join(out)

def must(c, cmd, label=""):
    st, out = run(c, cmd)
    if label:
        print("[" + label + "]")
    if out.strip():
        print(out.strip()[-2000:])
    if st != 0:
        raise SystemExit("FAILED exit=" + str(st) + " : " + cmd[:100])

def main():
    print("== 打包站点 ==")
    tar_path = os.path.join(TMP, "gl-site2.tar.gz")
    with tarfile.open(tar_path, "w:gz") as tf:
        for root, dirs, files in os.walk(SITE_DIR):
            dirs[:] = [d for d in dirs if d not in (".git", ".github", "node_modules")]
            for f in files:
                full = os.path.join(root, f)
                rel = os.path.relpath(full, SITE_DIR)
                tf.add(full, arcname="gl-backrooms/" + rel.replace("\\", "/"))

    print("== 连接服务器 ==")
    c = paramiko.SSHClient()
    c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    c.connect(HOST, username=USER, password=PASS, timeout=20)

    sftp = c.open_sftp()
    print("== 上传站点包 ==")
    sftp.put(tar_path, "/tmp/gl-site2.tar.gz")
    print("== 上传 server.js ==")
    sftp.put(os.path.join(SERVER_DIR, "server.js"), "/opt/gl-server/server.js")
    sftp.close()

    must(c, "tar -xzf /tmp/gl-site2.tar.gz -C /var/www/gl --strip-components=1 && rm -f /tmp/gl-site2.tar.gz && chown -R www-data:www-data /var/www/gl /opt/gl-server && echo EXTRACT_OK", "解压站点")
    must(c, "systemctl restart gl-server && sleep 2 && systemctl is-active gl-server && curl -s -m 10 http://127.0.0.1:8787/api/health", "重启后端")
    must(c, "curl -s -m 10 -H 'Host: gl-backroom.cn' http://127.0.0.1/editor/js/editor.js | grep -c SERVER_MODE; curl -s -o /dev/null -w '%{http_code} ' -H 'Host: gl-backroom.cn' http://127.0.0.1/editor/; curl -s -o /dev/null -w '%{http_code}\n' -H 'Host: gl-backroom.cn' http://127.0.0.1/", "静态站点自检")
    print("== 部署完成 ==")
    c.close()

if __name__ == "__main__":
    main()
