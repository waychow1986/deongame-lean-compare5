#!/usr/bin/env bash
# 探测 PostgreSQL 依赖：能否连上（reachable）、用注入的凭据能否登录并执行查询（authenticated）。
# 只用平台探测环境提供的 bash 与 python3（标准库），自带最小的 PostgreSQL 线协议实现，
# 支持 SCRAM-SHA-256、MD5、明文口令认证，以及 SSLMODE=require 时的 TLS。
# 结果写入 $AIDH_PROBE_RESULT；证据中不写口令。本依赖没有声明具名约束，results 为空数组。
set -euo pipefail

: "${AIDH_PROBE_RESULT:?AIDH_PROBE_RESULT is not set}"

timeout 60 python3 -I - <<'PY'
import base64, hashlib, hmac, json, os, socket, ssl, struct, sys

out_path = os.environ["AIDH_PROBE_RESULT"]
result = {"reachable": False, "authenticated": False, "results": []}

def write(note=None):
    # 诊断说明只写到标准错误，结果文件只含平台规定的字段；说明中不含口令
    if note:
        sys.stderr.write("postgres probe: %s\n" % note)
    with open(out_path, "w") as f:
        json.dump(result, f)

addr = os.environ.get("AIDH_DEP_POSTGRES_ADDRESS", "")
db = os.environ.get("AIDH_DEP_POSTGRES_DATABASE", "")
user = os.environ.get("AIDH_DEP_POSTGRES_USERNAME", "")
password = os.environ.get("AIDH_DEP_POSTGRES_PASSWORD", "")
sslmode = os.environ.get("AIDH_DEP_POSTGRES_SSLMODE", "disable").strip().lower()

if ":" not in addr:
    write("ADDRESS 不是 主机名:端口 格式")
    sys.exit(0)
host, port = addr.rsplit(":", 1)

def recv_exact(s, n):
    buf = b""
    while len(buf) < n:
        chunk = s.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("连接被关闭")
        buf += chunk
    return buf

def read_msg(s):
    t = recv_exact(s, 1)
    ln = struct.unpack("!I", recv_exact(s, 4))[0]
    return t, recv_exact(s, ln - 4)

def send(s, t, body):
    s.sendall(t + struct.pack("!I", len(body) + 4) + body)

def err_text(body):
    fields = {}
    for part in body.split(b"\x00"):
        if part:
            fields[chr(part[0])] = part[1:].decode("utf-8", "replace")
    return "%s %s" % (fields.get("C", ""), fields.get("M", ""))

try:
    sock = socket.create_connection((host, int(port)), timeout=15)
except Exception as e:
    write("连接失败: %s" % type(e).__name__)
    sys.exit(0)
result["reachable"] = True

try:
    if sslmode in ("require", "verify-ca", "verify-full"):
        sock.sendall(struct.pack("!II", 8, 80877103))
        if recv_exact(sock, 1) != b"S":
            write("服务端不支持 TLS，但 SSLMODE=%s" % sslmode)
            sys.exit(0)
        ctx = ssl.create_default_context()
        if sslmode == "require":
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
        sock = ctx.wrap_socket(sock, server_hostname=host)

    params = b"user\x00" + user.encode() + b"\x00database\x00" + db.encode() + b"\x00\x00"
    body = struct.pack("!I", 196608) + params
    sock.sendall(struct.pack("!I", len(body) + 4) + body)

    nonce = base64.b64encode(os.urandom(18)).decode()
    client_first_bare = "n=,r=" + nonce
    server_sig = None
    while True:
        t, b = read_msg(sock)
        if t == b"E":
            write("认证失败: " + err_text(b))
            sys.exit(0)
        if t != b"R":
            continue
        code = struct.unpack("!I", b[:4])[0]
        if code == 0:
            break
        if code == 3:
            send(sock, b"p", password.encode() + b"\x00")
        elif code == 5:
            salt = b[4:8]
            inner = hashlib.md5(password.encode() + user.encode()).hexdigest()
            outer = "md5" + hashlib.md5(inner.encode() + salt).hexdigest()
            send(sock, b"p", outer.encode() + b"\x00")
        elif code == 10:
            mech = b"SCRAM-SHA-256"
            first = ("n,," + client_first_bare).encode()
            send(sock, b"p", mech + b"\x00" + struct.pack("!I", len(first)) + first)
        elif code == 11:
            server_first = b[4:].decode()
            attrs = dict(kv.split("=", 1) for kv in server_first.split(","))
            salt = base64.b64decode(attrs["s"])
            iters = int(attrs["i"])
            salted = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, iters)
            client_key = hmac.new(salted, b"Client Key", hashlib.sha256).digest()
            stored_key = hashlib.sha256(client_key).digest()
            final_wo_proof = "c=biws,r=" + attrs["r"]
            auth_msg = ",".join([client_first_bare, server_first, final_wo_proof]).encode()
            client_sig = hmac.new(stored_key, auth_msg, hashlib.sha256).digest()
            proof = bytes(a ^ b2 for a, b2 in zip(client_key, client_sig))
            server_key = hmac.new(salted, b"Server Key", hashlib.sha256).digest()
            server_sig = base64.b64encode(hmac.new(server_key, auth_msg, hashlib.sha256).digest()).decode()
            send(sock, b"p", (final_wo_proof + ",p=" + base64.b64encode(proof).decode()).encode())
        elif code == 12:
            if server_sig is not None and ("v=" + server_sig) != b[4:].decode():
                write("服务端 SCRAM 签名不符")
                sys.exit(0)
        else:
            write("不支持的认证方式代码 %d" % code)
            sys.exit(0)

    while True:
        t, b = read_msg(sock)
        if t == b"E":
            write("登录后出错: " + err_text(b))
            sys.exit(0)
        if t == b"Z":
            break

    send(sock, b"Q", b"SELECT current_setting('server_version_num')\x00")
    version = None
    while True:
        t, b = read_msg(sock)
        if t == b"E":
            write("查询失败: " + err_text(b))
            sys.exit(0)
        if t == b"D":
            n = struct.unpack("!H", b[:2])[0]
            if n >= 1:
                ln = struct.unpack("!i", b[2:6])[0]
                version = b[6:6 + ln].decode()
        if t == b"Z":
            break
    send(sock, b"X", b"")
    sock.close()
    result["authenticated"] = True
    write("登录成功，server_version_num=%s" % version)
except SystemExit:
    raise
except Exception as e:
    write("协议交互失败: %s" % type(e).__name__)
PY
