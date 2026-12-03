import json
import unittest

from sandbox import SEAL, fake_claude, make_sandbox, seal_json


class SandboxTest(unittest.TestCase):
    def test_sandbox_loads(self):
        mod, root = make_sandbox(self)
        self.assertEqual(set(mod.topics()), {"테스트-학원", "테스트-충돌"})
        self.assertEqual(mod.ROOT, root)


class RoundTest(unittest.TestCase):
    def setUp(self):
        self.fde, self.root = make_sandbox(self)

    def new_round(self, name="테스트-학원"):
        self.fde.claude = fake_claude([seal_json()])
        return self.fde.make_round(name)["round"]

    def talk_file(self, r="테스트-학원"):
        return self.root / "대화" / f"{r}.md"

    def test_make_round_creates_files(self):
        r = self.new_round()
        self.assertEqual(r, "테스트-학원")
        for folder, ext in (("봉인", "json"), ("가설", "md"), ("문제정의", "md")):
            path = self.root / (f".{folder}" if folder == "봉인" else folder) / f"{r}.{ext}"
            self.assertTrue(path.exists(), path)

    def mark_graded(self, r="테스트-학원"):
        self.talk_file(r).parent.mkdir(exist_ok=True)
        self.talk_file(r).write_text("나: 하나\n\n고객: 응\n\n---\n" + self.fde.REVEAL_MARK)

    def test_make_round_retry(self):
        self.new_round()
        self.mark_graded()
        self.assertEqual(self.new_round(), "테스트-학원-재도전")
        self.mark_graded("테스트-학원-재도전")
        with self.assertRaises(self.fde.FdeError):
            self.new_round()

    def test_retry_needs_graded_base(self):
        # 예전 탭의 "의뢰 받기"처럼, 진행 중인 의뢰가 있는데 다시 만들면 재도전이 생기면 안 된다
        self.new_round()
        with self.assertRaises(self.fde.FdeError):
            self.new_round()
        self.assertFalse((self.root / ".봉인" / "테스트-학원-재도전.json").exists())

    def test_go_without_hypothesis_file(self):
        import builtins
        from unittest import mock
        r = self.new_round()
        (self.root / "가설" / f"{r}.md").unlink()
        with mock.patch.object(builtins, "input", lambda _="": "끝"), mock.patch("sys.stdout"):
            with self.assertRaises(self.fde.FdeError):  # 대화가 없어서 저장 안 함. 파일 없음으로 터지지 않는다
                self.fde.cmd_go("테스트-학원")

    def test_claude_timeout_is_fde_error(self):
        import subprocess
        from unittest import mock
        with mock.patch.object(self.fde.subprocess, "run", side_effect=subprocess.TimeoutExpired("claude", 600)):
            with self.assertRaises(self.fde.FdeError):
                self.fde.claude("hi")
        with mock.patch.object(self.fde.subprocess, "run", side_effect=FileNotFoundError("claude")):
            with self.assertRaises(self.fde.FdeError):
                self.fde.claude("hi")

    def test_customer_reply_saves_pair(self):
        r = self.new_round()
        self.fde.claude = fake_claude(["고객: 네 그래요."])
        self.assertEqual(self.fde.customer_reply(r, "안녕하세요"), "네 그래요.")
        self.assertEqual(self.talk_file().read_text(), "나: 안녕하세요\n\n고객: 네 그래요.\n")

    def test_customer_reply_failure_saves_nothing(self):
        r = self.new_round()
        self.fde.claude = fake_claude([self.fde.FdeError("claude 호출 실패")])
        with self.assertRaises(self.fde.FdeError):
            self.fde.customer_reply(r, "안녕하세요")
        self.assertFalse(self.talk_file().exists())

    def test_empty_reply_saves_nothing(self):
        r = self.new_round()
        self.fde.claude = fake_claude(["고객:  "])
        with self.assertRaises(self.fde.FdeError):
            self.fde.customer_reply(r, "안녕하세요")
        self.assertFalse(self.talk_file().exists())

    def test_ctrl_c_prints_one_line(self):
        import subprocess, sys
        from sandbox import CLOSE, fake_grader, find_run
        r = self.new_round()
        self.talk_file().parent.mkdir(exist_ok=True)
        self.talk_file().write_text("나: 안녕\n\n고객: 네\n")
        self.fde.save_text(r, "doc", "# 문제 정의서\n내용")
        self.fde.claude = fake_grader([find_run(), find_run(), find_run()], CLOSE)
        self.fde.grade(r)  # 임시 파일이 있으니 doc은 Claude 없이 고칠 것 입력까지 간다
        out = subprocess.run([sys.executable, "-c",
            "import sys, builtins; sys.argv=['fde','doc','테스트-학원'];"
            "builtins.input=lambda *a: (_ for _ in ()).throw(KeyboardInterrupt());"
            f"exec(compile(open({str(self.root / 'fde')!r}).read(), 'fde', 'exec'), {{'__name__': '__main__', '__file__': {str(self.root / 'fde')!r}}})"],
            capture_output=True, text=True)
        self.assertIn("고칠 것(제안)", out.stdout)
        self.assertNotIn("Traceback", out.stderr)
        self.assertTrue((self.root / "채점" / f"{r}.pending.json").exists())

    def test_resume_existing_transcript(self):
        r = self.new_round()
        self.talk_file().parent.mkdir(exist_ok=True)
        self.talk_file().write_text("나: 처음\n\n고객: 네\n")
        self.assertEqual(len(self.fde.transcript(r)), 2)
        self.fde.claude = fake_claude(["좋아요"])
        self.fde.customer_reply(r, "다음")
        self.assertEqual(len(self.fde.transcript(r)), 4)

    def test_reply_with_blank_line(self):
        r = self.new_round()
        self.fde.claude = fake_claude(["첫 줄\n\n둘째 줄"])
        self.fde.customer_reply(r, "질문\n\n이어서")
        lines = self.fde.transcript(r)
        self.assertEqual(len(lines), 2)
        self.assertEqual(lines[0]["turn"], 1)
        self.assertEqual(lines[1]["text"], "첫 줄\n둘째 줄")

    def test_reply_with_separator_line(self):
        r = self.new_round()
        self.fde.claude = fake_claude(["위\n---\n아래"])
        self.fde.customer_reply(r, "질문")
        self.fde.claude = fake_claude(["다음 답"])
        self.fde.customer_reply(r, "또 질문")
        lines = self.fde.transcript(r)
        self.assertEqual(len(lines), 4)
        self.assertIn("아래", lines[1]["text"])

    def test_round_view_missing_files(self):
        r = self.new_round()
        (self.root / "가설" / f"{r}.md").unlink()
        self.assertEqual(self.fde.round_view(r)["hypothesis"], "")

    def test_transcript_turns(self):
        r = self.new_round()
        self.talk_file().parent.mkdir(exist_ok=True)
        self.talk_file().write_text("나: 하나\n\n고객: 응\n\n나: 둘\n")
        self.assertEqual([l["turn"] for l in self.fde.transcript(r)], [1, None, 2])
        self.assertEqual([l["who"] for l in self.fde.transcript(r)], ["me", "customer", "me"])

    def test_round_view_place(self):
        # 화면 제목과 이름표는 주제.md의 고객 칸(짧은 이름)을 쓴다
        r = self.new_round()
        self.assertEqual(self.fde.round_view(r)["place"], "동네 학원")

    def test_round_view_topic(self):
        # 제출 팝업에 "고객 · 주제"를 보여준다. 주제는 주제.md 칸이라 봉인과 상관없다
        r = self.new_round()
        self.assertEqual(self.fde.round_view(r)["topic"], "상담 일지 요약")

    def test_round_view_hides_seal(self):
        r = self.new_round()
        text = json.dumps(self.fde.round_view(r), ensure_ascii=False)
        for secret in (SEAL["constraints"][0]["fact"], SEAL["real_problem"]["fact"], SEAL["situation"]):
            self.assertNotIn(secret, text)
        self.assertIn(SEAL["request"], text)

    def test_round_without_seal_rejected(self):
        with self.assertRaises(self.fde.FdeError):
            self.fde.round_view("테스트-학원")
        with self.assertRaises(self.fde.FdeError):
            self.fde.customer_reply("테스트-학원", "안녕하세요")

    def test_reply_rejected_if_talk_changed(self):
        # 리뷰 2: 답을 기다리는 동안 다른 곳(터미널/웹)에서 대화가 바뀌면 덮어쓰지 않는다
        r = self.new_round()
        def other_side(prompt, system=""):
            self.talk_file().parent.mkdir(exist_ok=True)
            self.talk_file().write_text("나: 다른 곳\n\n고객: 다른 답\n")
            return "내 답"
        self.fde.claude = other_side
        with self.assertRaises(self.fde.FdeError):
            self.fde.customer_reply(r, "여기서")
        self.assertEqual(self.talk_file().read_text(), "나: 다른 곳\n\n고객: 다른 답\n")

    def test_new_blocked_by_old_grading_files(self):
        # 리뷰 7: 봉인·대화만 지우고 다시 new 하면 옛 채점 파일이 새 의뢰에 섞이면 안 된다
        (self.root / "채점").mkdir()
        (self.root / "채점" / "테스트-학원.json").write_text("{}")
        self.fde.claude = fake_claude([seal_json()])
        with self.assertRaises(self.fde.FdeError):
            self.fde.make_round("테스트-학원")
        self.assertFalse((self.root / ".봉인" / "테스트-학원.json").exists())

    def test_save_text_needs_round(self):
        # 리뷰 11
        with self.assertRaises(self.fde.FdeError):
            self.fde.save_text("테스트-학원", "doc", "글")

    def test_save_text(self):
        r = self.new_round()
        self.fde.save_text(r, "doc", "# 문제 정의서\n내용")
        self.assertEqual((self.root / "문제정의" / f"{r}.md").read_text(), "# 문제 정의서\n내용")
        with self.assertRaises(self.fde.FdeError):
            self.fde.save_text(r, "seal", "x")


if __name__ == "__main__":
    unittest.main()
