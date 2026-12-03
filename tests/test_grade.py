import json
import unittest

from sandbox import CLOSE, REPO, fake_claude, fake_grader, find_run, make_sandbox, seal_json

DOC = """# 문제 정의서
> 안내 줄

## 진짜 문제
> 고객 요청이 아니라 그 아래 원인을 한두 문장으로.
일지를 아무도 다시 읽지 않는다.
> 예 (학원 상황): 다른 안내
두 번째 줄

## 제약
수업 중엔 폰만
"""


class GradeTest(unittest.TestCase):
    def setUp(self):
        self.fde, self.root = make_sandbox(self)
        self.fde.claude = fake_claude([seal_json()])
        self.r = self.fde.make_round("테스트-학원")["round"]
        (self.root / "대화").mkdir(exist_ok=True)
        self.talk().write_text("나: 일지는 어디서 쓰세요?\n\n고객: 다들 폰만 들고 다녀요\n\n나: 앱으로 만들까요?\n\n고객: 앱이요?\n")
        self.fde.save_text(self.r, "doc", DOC)

    def talk(self):
        return self.root / "대화" / f"{self.r}.md"

    def grade(self, finds=None):
        self.fde.claude = fake_grader(finds or [find_run(), find_run(), find_run()], CLOSE)
        return self.fde.grade(self.r)

    def test_numbered_transcript(self):
        text = self.fde.numbered_transcript(self.r)
        self.assertIn("나[1]: 일지는 어디서 쓰세요?", text)
        self.assertIn("나[2]: 앱으로 만들까요?", text)
        self.assertIn("고객: 앱이요?", text)

    def test_grade_majority_no_splits(self):
        out = self.grade([find_run((1, 1, 0.5)), find_run((1, 1, 0.5)), find_run((1, 0, 0.5))])
        self.assertEqual(out["splits"], [])
        self.assertEqual(out["decided"]["c2"], "0.5")

    def test_grade_three_way_split(self):
        out = self.grade([find_run(real="○"), find_run(real="△"), find_run(real="✕")])
        self.assertEqual([s["key"] for s in out["splits"]], ["real"])
        self.assertEqual(out["splits"][0]["choices"], ["○", "△", "✕"])
        self.assertEqual(len(out["splits"][0]["runs"]), 3)

    def test_split_shows_what_i_wrote(self):
        # 갈린 항목을 고를 때 근거: 진짜 문제·가설은 내가 쓴 칸, 제약은 채점관마다 끌어낸 내 발언 번호
        (self.root / "가설" / f"{self.r}.md").write_text(self.fde.HYP_TEMPLATE.replace("(한 줄)\n", "(한 줄)\n요약이 아니라 다시 꺼내 볼 방법이 없다\n", 1))
        out = self.grade([find_run((1, 1, 0.5), "○", "○", (7, None, 3)), find_run((0.5, 1, 0.5), "△", "△", (5, None, 3)),
                          find_run((0, 1, 0.5), "✕", "✕", (None, None, 3))])
        splits = {s["key"]: s for s in out["splits"]}
        self.assertEqual(splits["real"]["mine"], "일지를 아무도 다시 읽지 않는다.\n두 번째 줄")
        self.assertEqual(splits["hyp"]["mine"], "요약이 아니라 다시 꺼내 볼 방법이 없다")
        self.assertNotIn("mine", splits["c0"])
        self.assertEqual([r["turn"] for r in splits["c0"]["runs"]], [7, 5, None])
        self.assertNotIn("turn", splits["real"]["runs"][0])

    def test_grade_returns_summary(self):
        out = self.grade()
        self.assertEqual(out["decided"], {"c0": "1", "c1": "1", "c2": "0.5", "real": "○", "hyp": "✕"})
        self.assertEqual(out["closing"], {"summary": True, "done_criteria": False, "next_step": False})
        self.assertEqual(out["doc"], {"measurable": True, "out_of_scope": False, "llm_wrong": True})
        self.assertEqual(out["missed_areas"], ["결정권자"])
        self.assertEqual(out["fix"]["text"], CLOSE["fix"]["text"])

    def test_grade_prompt_has_turn_numbers(self):
        self.grade()
        self.assertTrue(all("나[2]: 앱으로 만들까요?" in p for p in self.fde.claude.calls))

    def test_finalize_writes_all(self):
        self.grade([find_run(real="○"), find_run(real="△"), find_run(real="✕")])
        result = self.fde.finalize(self.r, {"real": "△"}, "")
        last = (self.root / "기록.md").read_text().strip().splitlines()[-1]
        cells = [c.strip() for c in last.strip("|").split("|")]
        self.assertEqual(cells[4:6], ["2.5 / 3", "△"])
        self.assertEqual(cells[-1], CLOSE["fix"]["text"])
        saved = json.loads((self.root / "채점" / f"{self.r}.json").read_text())
        self.assertEqual(saved, result)
        self.assertEqual(saved["real_problem"]["score"], "△")
        self.assertEqual(saved["real_problem"]["reason"], "직접 판정")
        self.assertEqual(saved["constraints"][0]["opened_turn"], 7)
        self.assertEqual(saved["review"]["turning_point"], {"turn": 2, "quote": "앱으로 만들까요?"})
        self.assertIn("## 봉인 공개", self.talk().read_text())
        self.assertFalse((self.root / "채점" / f"{self.r}.pending.json").exists())

    def test_finalize_needs_every_pick(self):
        self.grade([find_run(real="○"), find_run(real="△"), find_run(real="✕")])
        with self.assertRaises(self.fde.FdeError):
            self.fde.finalize(self.r, {}, "")
        with self.assertRaises(self.fde.FdeError):
            self.fde.finalize(self.r, {"real": "좋음"}, "")

    def test_finalize_fix_one_line(self):
        self.grade()
        self.fde.finalize(self.r, {}, "질문은|하나씩\n천천히")
        last = (self.root / "기록.md").read_text().strip().splitlines()[-1]
        self.assertTrue(last.endswith("| 질문은/하나씩 천천히 |"))

    def test_mine_from_doc(self):
        self.grade()
        result = self.fde.finalize(self.r, {}, "")
        self.assertEqual(result["real_problem"]["mine"], "일지를 아무도 다시 읽지 않는다.\n두 번째 줄")

    def test_grade_resumes_pending(self):
        first = self.grade()
        self.fde.claude = fake_claude([])  # 다시 부르면 빈 큐에서 터진다
        self.assertEqual(self.fde.grade(self.r), first)
        self.fde.finalize(self.r, {}, "")
        self.assertTrue((self.root / "채점" / f"{self.r}.json").exists())

    def test_grade_bad_reply_keeps_nothing(self):
        bad = find_run()
        bad["constraints"].pop()
        with self.assertRaises(self.fde.FdeError):
            self.grade([bad, find_run(), find_run()])
        self.assertFalse((self.root / "채점" / f"{self.r}.pending.json").exists())

    def test_grade_close_missing_key_rejected(self):
        close = {**CLOSE, "closing": {"summary": {"reason": "", "yes": True}}}
        self.fde.claude = fake_grader([find_run(), find_run(), find_run()], close)
        with self.assertRaises(self.fde.FdeError):
            self.fde.grade(self.r)
        self.assertFalse((self.root / "채점" / f"{self.r}.pending.json").exists())

    def test_cmd_doc_terminal(self):
        import builtins, contextlib, io
        from unittest import mock
        self.fde.claude = fake_grader([find_run(real="○"), find_run(real="△"), find_run(real="✕")], CLOSE)
        answers = iter(["좋음", "△", ""])  # 잘못된 값은 다시 묻는다
        out = io.StringIO()
        with mock.patch.object(builtins, "input", lambda _="": next(answers)), contextlib.redirect_stdout(out):
            self.fde.cmd_doc("테스트-학원")
        text = out.getvalue()
        self.assertIn("진짜 문제: 채점 3번이 다 갈렸어요.", text)
        self.assertIn("숨은 제약 2.5 / 3 · 진짜 문제 △ · 가설 ✕", text)
        self.assertIn("마무리 1 / 3  (요약 확인 ○ · 완료 기준 ✕ · 다음 단계 ✕)", text)
        self.assertIn("놓친 영역: 결정권자", text)
        self.assertIn("===== 봉투 열기 =====", text)
        self.assertIn("[진짜 문제 · △]", text)
        self.assertIn("→ 직접 판정", text)
        self.assertIn("===== 복기 =====", text)

    def test_majority_outside_choices_is_split(self):
        out = self.grade([find_run((2, 1, 1)), find_run((2, 1, 1)), find_run((2, 1, 1))])
        self.assertEqual([s["key"] for s in out["splits"]], ["c0"])

    def test_grade_run_without_score_rejected(self):
        bad = find_run()
        del bad["real_problem"]["score"]
        with self.assertRaises(self.fde.FdeError):
            self.grade([bad, find_run(), find_run()])

    def test_broken_pending_is_removed(self):
        (self.root / "채점").mkdir(exist_ok=True)
        pending = self.root / "채점" / f"{self.r}.pending.json"
        pending.write_text('{"finds": [')
        with self.assertRaises(self.fde.FdeError):
            self.fde.grade(self.r)
        self.assertFalse(pending.exists())
        self.grade()  # 지운 뒤에는 다시 채점된다

    def test_finalize_failure_midway_can_retry(self):
        from unittest import mock
        self.grade()
        with mock.patch.object(self.fde, "reveal_items", side_effect=OSError("disk")):
            with self.assertRaises(OSError):
                self.fde.finalize(self.r, {}, "")
        # 결과 파일은 먼저 써 두고, 채점 끝 표시(대화 파일)는 마지막이라 다시 마무리할 수 있다
        self.assertTrue((self.root / "채점" / f"{self.r}.json").exists())
        self.assertFalse(self.fde.graded("테스트-학원", self.r))
        self.fde.finalize(self.r, {}, "")
        self.assertTrue(self.fde.graded("테스트-학원", self.r))

    def test_cmd_doc_graded_says_so_first(self):
        import contextlib, io
        self.grade()
        self.fde.finalize(self.r, {}, "")
        out = io.StringIO()
        with contextlib.redirect_stdout(out), self.assertRaises(self.fde.FdeError):
            self.fde.cmd_doc("테스트-학원")
        self.assertNotIn("채점 중", out.getvalue())

    def test_locked_while_grading_runs(self):
        # 리뷰 1: 채점 Claude가 도는 동안에도 글 저장이 막혀야 한다
        seen = {}
        def slow(prompt, system=""):
            if "state" not in seen:
                seen["state"] = self.fde.round_view(self.r)["state"]
                try:
                    self.fde.save_text(self.r, "doc", "채점 중에 고침")
                    seen["saved"] = True
                except self.fde.FdeError:
                    seen["saved"] = False
            return fake_grader([find_run(), find_run(), find_run()], CLOSE)(prompt, system)
        self.fde.claude = slow
        self.fde.grade(self.r)
        self.assertEqual(seen, {"state": "grading", "saved": False})

    def test_failed_grading_unlocks(self):
        self.fde.claude = fake_claude([self.fde.FdeError("claude 호출 실패")] * 4)
        with self.assertRaises(self.fde.FdeError):
            self.fde.grade(self.r)
        self.fde.save_text(self.r, "doc", DOC + "더 씀")  # 실패하면 다시 고칠 수 있다

    def test_grade_value_shapes_rejected(self):
        # 리뷰 3·5: 키는 있어도 값 모양이 틀리면 임시 파일을 쓰지 않는다
        bad_closes = [{**CLOSE, "closing": {k: True for k in CLOSE["closing"]}},
                      {**CLOSE, "fix": {"text": "고칠 것"}},
                      {**CLOSE, "missed_areas": "결정권자"}]
        for close in bad_closes:
            self.fde.claude = fake_grader([find_run(), find_run(), find_run()], close)
            with self.assertRaises(self.fde.FdeError):
                self.fde.grade(self.r)
            self.assertFalse((self.root / "채점" / f"{self.r}.pending.json").exists())

    def test_finalize_rerun_logs_once(self):
        # 리뷰 8: 기록 줄을 쓴 뒤 끊겨 다시 마무리해도 기록은 한 줄
        from unittest import mock
        self.grade()
        with mock.patch.object(self.fde, "reveal_items", side_effect=OSError("disk")):
            with self.assertRaises(OSError):
                self.fde.finalize(self.r, {}, "")
        self.fde.finalize(self.r, {}, "")
        rows = [r for r in self.fde.log_rows() if r["이름"] == "테스트-학원"]
        self.assertEqual(len(rows), 1)

    def test_log_cells_cleaned(self):
        # 리뷰 13: 제안 글의 줄바꿈, 놓친 영역의 | 때문에 기록 줄이 깨지지 않게
        close = {**CLOSE, "missed_areas": ["결정|권자"], "fix": {"text": "질문을\n하나씩", "reason": "r"}}
        self.fde.claude = fake_grader([find_run(), find_run(), find_run()], close)
        self.fde.grade(self.r)
        self.fde.finalize(self.r, {}, "")
        rows = self.fde.log_rows()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["고칠"], "질문을 하나씩")

    def test_graded_mark_only_after_separator(self):
        # 리뷰 6: 내 말에 "## 봉인 공개" 줄이 있어도 채점 끝이 아니다
        self.fde.claude = fake_claude(["네"])
        self.fde.customer_reply(self.r, "제목처럼\n## 봉인 공개\n## 복기")
        self.assertFalse(self.fde.graded("테스트-학원", self.r))

    def test_cmd_doc_eof_one_line(self):
        import builtins, contextlib, io
        from unittest import mock
        self.grade()
        def eof(_=""):
            raise EOFError
        with mock.patch.object(builtins, "input", eof), contextlib.redirect_stdout(io.StringIO()):
            with self.assertRaises((self.fde.FdeError, KeyboardInterrupt)):
                self.fde.cmd_doc("테스트-학원")

    def test_grade_after_finalize_rejected(self):
        self.grade()
        self.fde.finalize(self.r, {}, "")
        with self.assertRaises(self.fde.FdeError):
            self.grade()

    def test_grade_needs_doc_and_talk(self):
        self.fde.save_text(self.r, "doc", self.fde.DOC_TEMPLATE)
        with self.assertRaises(self.fde.FdeError):
            self.grade()
        self.fde.save_text(self.r, "doc", DOC)
        self.talk().unlink()
        with self.assertRaises(self.fde.FdeError):
            self.grade()

    def test_locked_while_pending(self):
        self.grade()
        before = self.talk().read_text()
        self.fde.claude = fake_claude(["답"])
        with self.assertRaises(self.fde.FdeError):
            self.fde.customer_reply(self.r, "하나 더")
        with self.assertRaises(self.fde.FdeError):
            self.fde.save_text(self.r, "doc", "바꿈")
        self.assertEqual(self.talk().read_text(), before)
        self.assertEqual((self.root / "문제정의" / f"{self.r}.md").read_text(), DOC)

    def test_result_of_before_grading_rejected(self):
        with self.assertRaises(self.fde.FdeError):
            self.fde.result_of(self.r)

    def test_old_format_is_not_graded(self):
        # 웹 이전 형식("## 복기"만)은 더 이상 채점 끝으로 보지 않는다. 결과 파일이 없으면 결과도 없다
        with self.talk().open("a") as f:
            f.write("\n---\n\n## 복기\n\n옛 복기\n")
        self.assertFalse(self.fde.graded("테스트-학원", self.r))
        with self.assertRaises(self.fde.FdeError):
            self.fde.result_of(self.r)

    def test_result_of_after_finalize(self):
        self.grade()
        result = self.fde.finalize(self.r, {}, "")
        self.assertEqual(self.fde.result_of(self.r), result)

    def test_example_result_matches_shape(self):
        """tests/예시/결과.json(화면 확인용)이 지금 결과 모양과 같은 키를 쓰는지."""
        self.grade()
        result = self.fde.finalize(self.r, {}, "")
        example = json.loads((REPO / "tests" / "예시" / "결과.json").read_text())
        self.assertEqual(set(example), set(result))
        self.assertEqual(set(example["constraints"][0]), set(result["constraints"][0]))
        self.assertEqual(set(example["real_problem"]), set(result["real_problem"]))
        self.assertEqual(set(example["review"]), set(result["review"]))


class ReviewTextTest(unittest.TestCase):
    def test_review_text_new_shape(self):
        fde, _ = make_sandbox(self)
        text = fde.review_text(fde.clean_review(CLOSE["review"]))
        self.assertIn("2번째 발언 \"앱으로 만들까요?\"", text)
        self.assertIn("다들 폰만 들고 다녀요", text)
        self.assertIn("2번 발언", text)
        self.assertIn("앱", text)

    def test_clean_review_tolerates_odd_values(self):
        fde, _ = make_sandbox(self)
        r = fde.clean_review({"turning_point": "없음", "missed_cues": [{"turn": "3", "quote": "q"}],
                              "multi_question_turns": 2, "jargon": ["BM25"]})
        self.assertIsNone(r["turning_point"])
        self.assertEqual(r["missed_cues"][0]["turn"], 3)
        self.assertEqual(r["multi_question_turns"], [])
        self.assertEqual(r["jargon"], [{"turn": None, "word": "BM25"}])


if __name__ == "__main__":
    unittest.main()
