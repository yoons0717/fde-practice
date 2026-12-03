import importlib.util
import json
import threading
import time
import unittest
import urllib.error
import urllib.parse
import urllib.request

from sandbox import CLOSE, REPO, SEAL, fake_claude, fake_grader, find_run, make_sandbox, seal_json


def load_server():
    spec = importlib.util.spec_from_file_location("fde_web_server", REPO / "web" / "server.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


SECRETS = [c["fact"] for c in SEAL["constraints"]] + [SEAL["real_problem"]["fact"], SEAL["situation"]]


class ServerTest(unittest.TestCase):
    def setUp(self):
        self.fde, self.root = make_sandbox(self)
        server = load_server()
        self.httpd = server.make_server(self.fde, port=0)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.addCleanup(self.httpd.server_close)
        self.addCleanup(self.httpd.shutdown)
        self.base = f"http://127.0.0.1:{self.httpd.server_address[1]}"

    def call(self, method, path, body=None):
        """(상태 코드, 응답 JSON 또는 글)"""
        url = self.base + urllib.parse.quote(path)
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(url, data=data, method=method, headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req) as r:
                status, raw = r.status, r.read().decode()
        except urllib.error.HTTPError as e:
            status, raw = e.code, e.read().decode()
        try:
            return status, json.loads(raw)
        except ValueError:
            return status, raw

    def make(self, name="테스트-학원"):
        self.fde.claude = fake_claude([seal_json()])
        return self.call("POST", "/api/rounds", {"name": name})

    def talk_and_doc(self, r="테스트-학원"):
        self.fde.claude = fake_claude(["네 그래요."])
        self.call("POST", f"/api/rounds/{r}/messages", {"text": "안녕하세요"})
        self.call("PUT", f"/api/rounds/{r}/doc", {"text": "# 문제 정의서\n## 진짜 문제\n읽는 사람이 없다"})

    def finish(self, r="테스트-학원"):
        self.fde.claude = fake_grader([find_run(), find_run(), find_run()], CLOSE)
        self.call("POST", f"/api/rounds/{r}/grade", {})
        return self.call("POST", f"/api/rounds/{r}/finalize", {"picks": {}, "fix": ""})

    def state(self, name="테스트-학원"):
        _, topics = self.call("GET", "/api/topics")
        return next(t for t in topics if t["name"] == name)

    def test_topics_states(self):
        self.assertEqual(self.state()["state"], "todo")
        self.make()
        self.assertEqual(self.state()["state"], "doing")
        self.assertEqual(self.state()["round"], "테스트-학원")
        self.talk_and_doc()
        self.finish()
        self.assertEqual(self.state()["state"], "graded")
        self.make()
        self.assertEqual(self.state()["round"], "테스트-학원-재도전")
        self.talk_and_doc("테스트-학원-재도전")
        self.finish("테스트-학원-재도전")
        self.assertEqual(self.state()["state"], "done")

    def test_full_flow(self):
        status, made = self.make()
        self.assertEqual((status, made["round"]), (200, "테스트-학원"))
        self.fde.claude = fake_claude(["네 그래요."])
        status, out = self.call("POST", "/api/rounds/테스트-학원/messages", {"text": "안녕하세요"})
        self.assertEqual((status, out["reply"]), (200, "네 그래요."))
        self.assertEqual(len(out["transcript"]), 2)
        status, _ = self.call("PUT", "/api/rounds/테스트-학원/doc", {"text": "# 문제 정의서\n내용"})
        self.assertEqual(status, 200)
        self.assertEqual(self.call("GET", "/api/rounds/테스트-학원")[1]["doc"], "# 문제 정의서\n내용")
        self.fde.claude = fake_grader([find_run(real="○"), find_run(real="△"), find_run(real="✕")], CLOSE)
        status, g = self.call("POST", "/api/rounds/테스트-학원/grade", {})
        self.assertEqual((status, [s["key"] for s in g["splits"]]), (200, ["real"]))
        status, _ = self.call("POST", "/api/rounds/테스트-학원/finalize", {"picks": {"real": "△"}, "fix": "하나씩 묻기"})
        self.assertEqual(status, 200)
        status, result = self.call("GET", "/api/rounds/테스트-학원/result")
        self.assertEqual(status, 200)
        self.assertEqual(len(result["constraints"]), 3)
        self.assertEqual(result["fix"], "하나씩 묻기")

    def test_seal_never_before_grading(self):
        bodies = [self.make()[1]]
        self.fde.claude = fake_claude(["네 그래요."])
        bodies.append(self.call("POST", "/api/rounds/테스트-학원/messages", {"text": "안녕하세요"})[1])
        bodies.append(self.call("PUT", "/api/rounds/테스트-학원/hypothesis", {"text": "가설"})[1])
        bodies.append(self.call("GET", "/api/rounds/테스트-학원")[1])
        bodies.append(self.call("GET", "/api/topics")[1])
        status, body = self.call("GET", "/api/rounds/테스트-학원/result")
        self.assertEqual(status, 400)
        bodies.append(body)
        text = json.dumps(bodies, ensure_ascii=False)
        for secret in SECRETS:
            self.assertNotIn(secret, text)

    def test_concurrent_message_409(self):
        self.make()
        def slow(prompt, system=""):
            time.sleep(0.5)
            return "천천히 답해요."
        self.fde.claude = slow
        first = threading.Thread(target=self.call, args=("POST", "/api/rounds/테스트-학원/messages", {"text": "하나"}))
        first.start()
        time.sleep(0.1)
        status, body = self.call("POST", "/api/rounds/테스트-학원/messages", {"text": "둘"})
        first.join()
        self.assertEqual(status, 409)
        self.assertEqual(body, {"error": "아직 앞의 일을 처리하고 있어요. 잠시만 기다려 주세요.", "code": "E-BUSY"})
        self.assertEqual(len(self.fde.transcript("테스트-학원")), 2)

    def test_concurrent_make_409(self):
        def slow(prompt, system=""):
            time.sleep(0.5)
            return seal_json()
        self.fde.claude = slow
        first = threading.Thread(target=self.call, args=("POST", "/api/rounds", {"name": "테스트-학원"}))
        first.start()
        time.sleep(0.1)
        status, _ = self.call("POST", "/api/rounds", {"name": "테스트-학원"})
        first.join()
        self.assertEqual(status, 409)
        self.assertFalse((self.root / ".봉인" / "테스트-학원-재도전.json").exists())

    def round_files(self, r="테스트-학원"):
        return [p for p in (self.fde.SEAL / f"{r}.json", self.fde.HYP / f"{r}.md",
                            self.fde.DOC / f"{r}.md", self.fde.TALK / f"{r}.md") if p.exists()]

    def test_drop_open_round(self):
        self.make()
        self.talk_and_doc()
        status, _ = self.call("POST", "/api/rounds/테스트-학원/drop", {})
        self.assertEqual(status, 200)
        self.assertEqual(self.round_files(), [])
        self.assertEqual(self.state()["state"], "todo")
        self.assertEqual(self.make()[0], 200)  # 같은 주제를 다시 받을 수 있다

    def test_drop_retry_goes_back_to_graded(self):
        self.make()
        self.talk_and_doc()
        self.finish()
        self.make()
        status, _ = self.call("POST", "/api/rounds/테스트-학원-재도전/drop", {})
        self.assertEqual(status, 200)
        self.assertEqual(self.round_files("테스트-학원-재도전"), [])
        self.assertEqual(len(self.round_files()), 4)  # 첫 의뢰는 그대로
        self.assertEqual(self.state()["state"], "graded")

    def test_drop_refuses_graded_and_grading(self):
        self.make()
        self.talk_and_doc()
        self.fde.claude = fake_grader([find_run(), find_run(), find_run()], CLOSE)
        self.call("POST", "/api/rounds/테스트-학원/grade", {})
        status, _ = self.call("POST", "/api/rounds/테스트-학원/drop", {})
        self.assertEqual(status, 400)  # 채점을 시작한 의뢰
        self.call("POST", "/api/rounds/테스트-학원/finalize", {"picks": {}, "fix": ""})
        status, _ = self.call("POST", "/api/rounds/테스트-학원/drop", {})
        self.assertEqual(status, 400)  # 채점 끝난 의뢰
        self.assertEqual(len(self.round_files()), 4)

    def test_drop_waits_for_reply(self):
        self.make()
        def slow(prompt, system=""):
            time.sleep(0.5)
            return "천천히 답해요."
        self.fde.claude = slow
        first = threading.Thread(target=self.call, args=("POST", "/api/rounds/테스트-학원/messages", {"text": "하나"}))
        first.start()
        time.sleep(0.1)
        status, _ = self.call("POST", "/api/rounds/테스트-학원/drop", {})
        first.join()
        self.assertEqual(status, 409)
        self.assertEqual(len(self.round_files()), 4)

    def test_rejects_other_sites(self):
        import http.client
        port = self.httpd.server_address[1]
        def raw(method, path, headers, body=None):
            conn = http.client.HTTPConnection("127.0.0.1", port)
            conn.request(method, urllib.parse.quote(path), body=body, headers=headers)
            status = conn.getresponse().status
            conn.close()
            return status
        body = json.dumps({"name": "테스트-학원"})
        self.assertEqual(raw("POST", "/api/rounds", {"Content-Type": "text/plain"}, body), 400)
        self.assertEqual(raw("GET", "/api/topics", {"Host": f"evil.example:{port}"}), 400)
        self.assertEqual(raw("GET", "/api/topics", {"Host": f"localhost:{port}"}), 200)

    def test_topics_show_making(self):
        # 봉인을 만드는 1분 동안 다른 화면에 갔다 와도 "만드는 중"이 보여야 한다
        def slow(prompt, system=""):
            time.sleep(0.5)
            return seal_json()
        self.fde.claude = slow
        first = threading.Thread(target=self.call, args=("POST", "/api/rounds", {"name": "테스트-학원"}))
        first.start()
        time.sleep(0.1)
        self.assertEqual(self.state()["state"], "making")
        first.join()
        self.assertEqual(self.state()["state"], "doing")

    def test_bad_round_name_400(self):
        self.make()
        for name in ("../.봉인/테스트-학원", "없는-주제", "테스트-학원-재도전-재도전"):
            status, _ = self.call("GET", f"/api/rounds/{name}")
            self.assertEqual(status, 400, name)

    def test_fde_error_400_other_500(self):
        status, body = self.call("POST", "/api/rounds", {"name": "없는-주제"})
        self.assertEqual(status, 400)
        self.assertIn("주제.md에 없어요", body["error"])
        self.make()
        self.fde.claude = lambda prompt, system="": 1 / 0
        status, body = self.call("POST", "/api/rounds/테스트-학원/messages", {"text": "안녕"})
        self.assertEqual((status, body), (500, {"error": "서버에서 문제가 생겼어요. ./fde web을 켠 터미널에 자세한 내용이 있어요.", "code": "E-SERVER"}))

    def test_error_codes(self):
        # 화면 팝업 왼쪽 아래에 보이는 오류 코드. 오류 응답마다 붙는다
        self.assertEqual(self.call("POST", "/api/rounds", {"name": "없는-주제"})[1]["code"], "E-REQUEST")
        status, body = self.call("GET", "/api/rounds/없는-주제")
        self.assertEqual((status, body), (400, {"error": "찾는 의뢰가 없어요.", "code": "E-REQUEST"}))
        self.assertEqual(self.call("GET", "/api/nope")[1]["code"], "E-REQUEST")
        self.make()
        self.assertEqual(self.call("GET", "/api/rounds/테스트-학원/result")[1]["code"], "E-STATE")
        self.assertEqual(self.call("POST", "/api/rounds/테스트-학원/messages", {"text": "  "})[1]["code"], "E-INPUT")
        def fail(*a, **k):
            raise self.fde.FdeError("Claude가 답하지 못했어요. 잠시 후 다시 해 주세요.", "E-CLAUDE")
        self.fde.claude = fail
        self.assertEqual(self.call("POST", "/api/rounds/테스트-학원/messages", {"text": "안녕"})[1]["code"], "E-CLAUDE")
        self.fde.claude = lambda prompt, system="": 1 / 0
        self.assertEqual(self.call("POST", "/api/rounds/테스트-학원/messages", {"text": "안녕"})[1]["code"], "E-SERVER")

    def test_static_only_inside_web(self):
        status, page = self.call("GET", "/")
        self.assertEqual(status, 200)
        self.assertIn("<html", page)
        import http.client
        for raw in ("/../fde", "/%2e%2e/fde", "/..%2ffde", "/server.py"):
            conn = http.client.HTTPConnection("127.0.0.1", self.httpd.server_address[1])
            conn.request("GET", raw)
            self.assertEqual(conn.getresponse().status, 404, raw)
            conn.close()

    def test_week_api_has_no_seal(self):
        self.make()
        self.talk_and_doc()
        self.finish()
        bodies = [self.call("GET", "/api/week"), self.call("GET", "/api/dex")]
        self.assertEqual([b[0] for b in bodies], [200, 200])
        self.assertEqual(bodies[0][1]["houses"]["테스트-학원"], "visited")
        text = json.dumps(bodies, ensure_ascii=False)
        for secret in SECRETS:
            self.assertNotIn(secret, text)

    def test_text_must_be_string(self):
        self.make()
        status, _ = self.call("PUT", "/api/rounds/테스트-학원/doc", {"text": None})
        self.assertEqual(status, 400)
        self.assertNotEqual((self.root / "문제정의" / "테스트-학원.md").read_text(), "None")

    def test_api_prefix_and_bad_length(self):
        # 리뷰 12·20
        import http.client
        self.make()
        port = self.httpd.server_address[1]
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
        conn.request("PUT", urllib.parse.quote("/zzz/rounds/테스트-학원/doc"), body=json.dumps({"text": "x"}),
                     headers={"Content-Type": "application/json"})
        self.assertEqual(conn.getresponse().status, 404)
        conn.close()
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
        conn.putrequest("PUT", urllib.parse.quote("/api/rounds/테스트-학원/doc"))
        conn.putheader("Content-Type", "application/json")
        conn.putheader("Content-Length", "-1")
        conn.endheaders()
        self.assertEqual(conn.getresponse().status, 400)
        conn.close()

    def test_binds_localhost_only(self):
        self.assertEqual(self.httpd.server_address[0], "127.0.0.1")


if __name__ == "__main__":
    unittest.main()
