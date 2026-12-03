"""로컬 웹 서버. 화면 파일을 내주고, /api 요청을 fde 함수로 넘긴다."""
import json
import mimetypes
import sys
import threading
import traceback
import urllib.parse
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

WEB = Path(__file__).resolve().parent
HOST, PORT = "127.0.0.1", 8765  # 로그인이 없으니 이 컴퓨터 밖에서는 못 들어오게
STATIC = {".html", ".js", ".css", ".woff2", ".svg", ".png", ".txt"}  # 화면 파일만. 서버 코드는 내주지 않는다
mimetypes.add_type("font/woff2", ".woff2")
mimetypes.add_type("text/javascript", ".js")


NEW = "new:"  # 처리 중 목록에서 의뢰 만들기를 메시지·채점과 구분하는 앞머리


class Busy(Exception):
    pass


def topic_list(fde, making=()):
    """주제마다 상태: todo(안 함), making(봉인 만드는 중), doing(진행 중), graded(채점 끝), done(새 의뢰·재도전 모두 끝)."""
    out = []
    for name, t in fde.topics().items():
        round_name = next((r for r in (name + fde.RETRY, name) if (fde.SEAL / f"{r}.json").exists()), None)
        if round_name is None:
            state = "todo"
        elif not fde.graded(name, round_name):
            state = "doing"
        else:
            state = "done" if round_name.endswith(fde.RETRY) else "graded"
        if name in making:  # 봉인 파일은 다 만든 뒤에 생겨서, 만드는 1분 동안은 서버만 안다
            state = "making"
        out.append({"name": name, "week": t["week"], "customer": t["customer"], "topic": t["topic"],
                    "state": state, "round": round_name})
    return out


def make_handler(fde):
    busy, busy_lock = set(), threading.Lock()

    def check_round(round_name):
        name = fde.base_name(round_name)
        if name not in fde.topics():
            raise fde.FdeError("찾는 의뢰가 없어요.", "E-REQUEST")
        return round_name

    def one_at_a_time(round_name, fn):
        # 고객 답과 채점은 1분 넘게 걸린다. 같은 의뢰에 두 번째 요청이 오면 기다리지 않고 거절한다.
        with busy_lock:
            if round_name in busy:
                raise Busy()
            busy.add(round_name)
        try:
            return fn()
        finally:
            with busy_lock:
                busy.discard(round_name)

    def text_of(body, key):
        value = body.get(key, "")
        if not isinstance(value, str):
            raise fde.FdeError("요청을 읽지 못했어요. 새로고침해 주세요.", "E-REQUEST")
        return value

    def api(method, parts, body):
        if parts == ["topics"] and method == "GET":
            with busy_lock:
                making = {k[len(NEW):] for k in busy if k.startswith(NEW)}
            return topic_list(fde, making)
        if parts == ["week"] and method == "GET":
            return fde.week_status()
        if parts == ["dex"] and method == "GET":
            return fde.dex_summary()
        if parts == ["rounds"] and method == "POST":
            name = text_of(body, "name")
            return one_at_a_time(NEW + name, lambda: fde.make_round(name))
        if len(parts) < 2 or parts[0] != "rounds":
            return None
        r = check_round(parts[1])
        action = parts[2] if len(parts) == 3 else None
        if len(parts) > 3:
            return None
        if method == "GET" and action is None:
            return fde.round_view(r)
        if method == "GET" and action == "result":
            return fde.result_of(r)
        if method == "PUT" and action in ("hypothesis", "doc"):
            fde.save_text(r, "hyp" if action == "hypothesis" else "doc", text_of(body, "text"))
            return {"ok": True}
        if method == "POST" and action == "messages":
            reply = one_at_a_time(r, lambda: fde.customer_reply(r, text_of(body, "text")))
            return {"reply": reply, "transcript": fde.transcript(r)}
        if method == "POST" and action == "drop":
            one_at_a_time(r, lambda: fde.drop_round(r))  # 답·채점이 도는 중에는 지우지 않는다
            return {"ok": True}
        if method == "POST" and action == "grade":
            return one_at_a_time(r, lambda: fde.grade(r))
        if method == "POST" and action == "finalize":
            picks = body.get("picks") if isinstance(body.get("picks"), dict) else {}
            return one_at_a_time(r, lambda: fde.finalize(r, picks, text_of(body, "fix")))
        return None

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass  # 요청마다 터미널에 찍지 않는다

        def fail(self, status, msg, code):
            # 화면은 오류를 팝업으로 띄우고 code를 작게 보여 준다
            self.send(status, {"error": msg, "code": code})

        def send(self, status, data, ctype="application/json; charset=utf-8"):
            if ctype.startswith("application/json"):
                data = json.dumps(data, ensure_ascii=False).encode()
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def handle_api(self, method):
            # 브라우저에 열린 다른 사이트가 이 서버를 부르지 못하게: 주소 이름과 JSON 요청만 받는다
            host = (self.headers.get("Host") or "").rsplit(":", 1)[0]
            if host not in ("127.0.0.1", "localhost"):
                return self.fail(400, "이 컴퓨터의 브라우저에서만 쓸 수 있어요.", "E-REQUEST")
            if method != "GET" and not (self.headers.get("Content-Type") or "").startswith("application/json"):
                return self.fail(400, "요청을 읽지 못했어요. 새로고침해 주세요.", "E-REQUEST")
            path = urllib.parse.urlsplit(self.path).path
            parts = [urllib.parse.unquote(p) for p in path.split("/")[2:]]
            try:
                length = int(self.headers.get("Content-Length") or 0)
                if length < 0:
                    raise ValueError
                body = json.loads(self.rfile.read(length) or b"{}") if length else {}
                if not isinstance(body, dict):
                    raise ValueError
            except ValueError:
                return self.fail(400, "요청을 읽지 못했어요. 새로고침해 주세요.", "E-REQUEST")
            try:
                out = api(method, parts, body)
            except fde.FdeError as e:
                return self.fail(400, str(e), e.code)
            except Busy:
                return self.fail(409, "아직 앞의 일을 처리하고 있어요. 잠시만 기다려 주세요.", "E-BUSY")
            except Exception:
                traceback.print_exc()
                return self.fail(500, "서버에서 문제가 생겼어요. ./fde web을 켠 터미널에 자세한 내용이 있어요.", "E-SERVER")
            if out is None:
                return self.fail(404, "없는 요청이에요.", "E-REQUEST")
            self.send(200, out)

        def serve_file(self):
            path = urllib.parse.unquote(urllib.parse.urlsplit(self.path).path)
            target = (WEB / (path.lstrip("/") or "index.html")).resolve()
            if not target.is_relative_to(WEB) or not target.is_file() or target.suffix not in STATIC:
                return self.send(404, b"not found", "text/plain")
            ctype = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
            if ctype.startswith("text/"):
                ctype += "; charset=utf-8"
            self.send(200, target.read_bytes(), ctype)

        def do_GET(self):
            if self.path.startswith("/api/"):
                return self.handle_api("GET")
            self.serve_file()

        def do_POST(self):
            self.api_only("POST")

        def do_PUT(self):
            self.api_only("PUT")

        def api_only(self, method):
            if not self.path.startswith("/api/"):
                return self.fail(404, "없는 요청이에요.", "E-REQUEST")
            self.handle_api(method)

    return Handler


def make_server(fde, port=PORT):
    server = ThreadingHTTPServer((HOST, port), make_handler(fde))
    server.daemon_threads = True
    return server


def serve(fde):
    try:
        server = make_server(fde)
    except OSError:
        sys.exit(f"🫧 {PORT}번 포트를 이미 쓰고 있어요. 열려 있는 ./fde web을 먼저 끄세요.")
    url = f"http://{HOST}:{PORT}/"
    print(f"🫧 {url} 에서 열었어요. 끄려면 Ctrl+C", flush=True)
    webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
