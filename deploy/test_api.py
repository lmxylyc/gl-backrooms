# 服务器端 API 端到端冒烟测试(临时测试账号, 测完恢复原状)
import os, time, json, hashlib, paramiko

HOST, USER, PASS = "47.101.30.153", "root", "Lyc0011@163.com"
USERS = "/var/www/gl/content/users.json"
TMPUSER = "gltest"
TMPPASS = "GlTest1234"

def run(c, cmd, timeout=60):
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

def curl(c, path, cookie="", extra=""):
    """通过 nginx 访问 API"""
    cmd = "curl -s -m 15 -H 'Host: gl-backroom.cn' " + extra
    if cookie:
        cmd += " -H 'Cookie: gl_sess=" + cookie + "'"
    cmd += " 'http://127.0.0.1" + path + "'"
    return run(c, cmd)

def main():
    c = paramiko.SSHClient()
    c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    c.connect(HOST, username=USER, password=PASS, timeout=20)
    sftp = c.open_sftp()

    print("== 1) 备份 users.json 并注入临时测试账号 ==")
    with sftp.open(USERS) as f:
        orig = f.read()
    salt = "".join(__import__("random").choices("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789", k=16))
    h = hashlib.sha256((salt + "::" + TMPPASS).encode()).hexdigest()
    obj = json.loads(orig)
    obj["users"] = [u for u in obj.get("users", []) if u.get("u") != TMPUSER]
    obj["users"].append({"u": TMPUSER, "salt": salt, "hash": h, "display": "测试", "bio": "", "role": "author", "joined": "2026-12-12"})
    with sftp.open(USERS, "w") as f:
        f.write(json.dumps(obj, indent=2, ensure_ascii=False) + "\n")

    print("== 2) 登录(错误密码应 401) ==")
    st, out = curl(c, "/api/login", extra="-X POST -H 'Content-Type: application/json' -d '{\"u\":\"gltest\",\"pass\":\"wrong\"}'")
    print("  wrong-pass ->", out.strip()[:80])

    st, out = curl(c, "/api/login", extra="-X POST -H 'Content-Type: application/json' -d '{\"u\":\"gltest\",\"pass\":\"GlTest1234\"}' -D -")
    print("  login ->", out.strip().splitlines()[0] if out.strip() else "empty")
    cookie = ""
    for line in out.splitlines():
        if line.lower().startswith("set-cookie:"):
            cookie = line.split("=", 1)[1].split(";")[0].strip()
    print("  cookie:", "ok" if cookie else "MISSING")

    print("== 3) /api/me ==")
    st, out = curl(c, "/api/me", cookie)
    print("  me ->", out.strip())

    print("== 4) 保存内容(文档+页面) ==")
    import base64
    payload = {
        "files": [
            {"path": "content/docs/gltest.md", "b64": base64.b64encode("# 测试\n\n临时测试文档\n".encode()).decode()},
            {"path": "w/gltest.html", "b64": base64.b64encode("<!DOCTYPE html><html><head><title>测试页</title></head><body>ok</body></html>".encode()).decode()}
        ],
        "dels": [],
        "message": "test save by gltest"
    }
    st, out = curl(c, "/api/save", cookie, "-X POST -H 'Content-Type: application/json' -d '" + json.dumps(payload).replace("'", "'\\''") + "'")
    print("  save ->", out.strip()[:200])

    print("== 5) 列表 / 页面清单 / 读文件 ==")
    st, out = curl(c, "/api/list?dir=content/docs", cookie)
    print("  list docs ->", out.strip()[:150])
    st, out = curl(c, "/api/pages")
    print("  pages ->", out.strip()[:150])
    st, out = curl(c, "/api/file?path=content/docs/gltest.md")
    print("  file ->", out.strip()[:120])

    print("== 6) 越权/越界防护 ==")
    st, out = curl(c, "/api/save", cookie, "-X POST -H 'Content-Type: application/json' -d '{\"files\":[{\"path\":\"content/users.json\",\"content\":\"x\"}]}'")
    print("  users.json write ->", out.strip()[:80])
    st, out = curl(c, "/api/save", cookie, "-X POST -H 'Content-Type: application/json' -d '{\"files\":[{\"path\":\"../etc/passwd\",\"content\":\"x\"}]}'")
    print("  traversal ->", out.strip()[:80])

    print("== 7) 未登录写 ==")
    st, out = curl(c, "/api/save", "", "-X POST -H 'Content-Type: application/json' -d '{}'")
    print("  anon save ->", out.strip()[:80])

    print("== 8) 清理: 删除测试文件 + 恢复 users.json ==")
    run(c, "rm -f /var/www/gl/content/docs/gltest.md /var/www/gl/w/gltest.html")
    with sftp.open(USERS, "w") as f:
        f.write(orig)
    st, out = curl(c, "/api/health")
    print("  health after cleanup ->", out.strip())
    st, out = run(c, "ls /var/www/gl/w/ && cat /var/www/gl/w/index.json | head -c 200")
    print("  w/ dir ->", out.strip()[:200])

    sftp.close()
    c.close()
    print("== 测试完成 ==")

if __name__ == "__main__":
    main()
