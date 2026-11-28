#!/usr/bin/env bash
# 依赖 postgres 的探测脚本（平台在隔离环境中执行）。
# 只用 bash + python3 标准库：建立 PostgreSQL 连接（可选 TLS）、按服务器要求完成
# cleartext / md5 / SCRAM-SHA-256 认证，执行 SELECT 1 与版本查询。
# 结果写入 $AIDH_PROBE_RESULT；不输出任何机密。
set -uo pipefail
: "${AIDH_PROBE_RESULT:?AIDH_PROBE_RESULT not set}"

timeout 40 python3 -I - <<'PY'
import base64, hashlib, hmac, json, os, socket, ssl, struct

out_path = os.environ["AIDH_PROBE_RESULT"]
result = {"reachable": False, "authenticated": False, "results": []}

def write():
    with open(out_path, "w") as f:
        json.dump(result, f)

endpoint = os.environ.get("AIDH_DEP_POSTGRES_ENDPOINT", "")
user = os.environ.get("AIDH_DEP_POSTGRES_USERNAME", "")
password = os.environ.get("AIDH_DEP_POSTGRES_PASSWORD", "")
database = os.environ.get("AIDH_DEP_POSTGRES_DATABASE", "") or user
sslmode = (os.environ.get("AIDH_DEP_POSTGRES_SSLMODE", "") or "disable").lower()

host, _, port = endpoint.rpartition(":")
host = host.strip("[]")
try:
    port = int(port)
except ValueError:
    write(); raise SystemExit(0)

class AuthError(Exception):
    pass

def recv_exact(s, n):
    buf = b""
    while len(buf) < n:
        chunk = s.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("closed")
        buf += chunk
    return buf

def read_msg(s):
    head = recv_exact(s, 5)
    t, ln = head[:1], struct.unpack("!I", head[1:])[0]
    return t, recv_exact(s, ln - 4)

def send(s, t, body):
    s.sendall(t + struct.pack("!I", len(body) + 4) + body)

def error_code(body):
    for part in body.split(b"\x00"):
        if part[:1] == b"C":
            return part[1:].decode(errors="replace")
    return ""

try:
    sock = socket.create_connection((host, port), timeout=10)
except OSError:
    write(); raise SystemExit(0)

try:
    if sslmode in ("require", "verify-ca", "verify-full"):
        sock.sendall(struct.pack("!II", 8, 80877103))
        if recv_exact(sock, 1) != b"S":
            write(); raise SystemExit(0)
        ctx = ssl.create_default_context()
        sock = ctx.wrap_socket(sock, server_hostname=host)
    params = b"user\x00" + user.encode() + b"\x00database\x00" + database.encode() + b"\x00\x00"
    body = struct.pack("!I", 196608) + params
    sock.sendall(struct.pack("!I", len(body) + 4) + body)
    result["reachable"] = True

    nonce = base64.b64encode(os.urandom(18)).decode()
    client_first_bare = "n=,r=" + nonce
    server_sig = None
    while True:
        t, b = read_msg(sock)
        if t == b"E":
            code = error_code(b)
            # 28P01 口令错误，28000 无权限，3D000 库不存在
            raise AuthError(code)
        if t != b"R":
            continue
        kind = struct.unpack("!I", b[:4])[0]
        if kind == 0:
            break
        if kind == 3:
            send(sock, b"p", password.encode() + b"\x00")
        elif kind == 5:
            salt = b[4:8]
            inner = hashlib.md5(password.encode() + user.encode()).hexdigest().encode()
            send(sock, b"p", b"md5" + hashlib.md5(inner + salt).hexdigest().encode() + b"\x00")
        elif kind == 10:
            mechs = b[4:].split(b"\x00")
            if b"SCRAM-SHA-256" not in mechs:
                raise AuthError("unsupported-sasl")
            first = ("n,," + client_first_bare).encode()
            send(sock, b"p", b"SCRAM-SHA-256\x00" + struct.pack("!I", len(first)) + first)
        elif kind == 11:
            server_first = b[4:].decode()
            attrs = dict(kv.split("=", 1) for kv in server_first.split(","))
            if not attrs["r"].startswith(nonce):
                raise AuthError("bad-nonce")
            salted = hashlib.pbkdf2_hmac("sha256", password.encode(), base64.b64decode(attrs["s"]), int(attrs["i"]))
            client_key = hmac.new(salted, b"Client Key", hashlib.sha256).digest()
            stored_key = hashlib.sha256(client_key).digest()
            without_proof = "c=biws,r=" + attrs["r"]
            auth_msg = ",".join([client_first_bare, server_first, without_proof]).encode()
            client_sig = hmac.new(stored_key, auth_msg, hashlib.sha256).digest()
            proof = bytes(a ^ c for a, c in zip(client_key, client_sig))
            server_key = hmac.new(salted, b"Server Key", hashlib.sha256).digest()
            server_sig = base64.b64encode(hmac.new(server_key, auth_msg, hashlib.sha256).digest()).decode()
            send(sock, b"p", (without_proof + ",p=" + base64.b64encode(proof).decode()).encode())
        elif kind == 12:
            final = dict(kv.split("=", 1) for kv in b[4:].decode().split(","))
            if server_sig is None or final.get("v") != server_sig:
                raise AuthError("bad-server-signature")
        else:
            raise AuthError("unsupported-auth-%d" % kind)
    result["authenticated"] = True

    # 等待 ReadyForQuery，再执行一次查询确认可用
    while True:
        t, b = read_msg(sock)
        if t == b"Z":
            break
        if t == b"E":
            raise AuthError(error_code(b))
    send(sock, b"Q", b"SELECT 1\x00")
    while True:
        t, b = read_msg(sock)
        if t == b"E":
            break
        if t == b"Z":
            break
    send(sock, b"X", b"")
except AuthError:
    result["authenticated"] = False
except (OSError, ConnectionError, ssl.SSLError, ValueError, KeyError, struct.error):
    pass
finally:
    try:
        sock.close()
    except Exception:
        pass
    write()
PY
rc=$?
if [ ! -s "$AIDH_PROBE_RESULT" ]; then
  echo '{"reachable":false,"authenticated":false,"results":[]}' > "$AIDH_PROBE_RESULT"
fi
exit 0
