import unittest

from sandbox import make_sandbox

HEAD = "# 기록\n\n| 날짜 | 이름 | 주 | 구분 | 숨은 제약 | 진짜 문제 | 가설 | 마무리 | 문제정의 | 놓친 영역 | 고칠 것 |\n|---|---|---|---|---|---|---|---|---|---|---|\n"


def row(name="테스트-학원", week="1", kind="새 의뢰", c="2 / 3", real="○", missed="없음", fix="질문은 하나씩"):
    return f"| 12/1 | {name} | {week} | {kind} | {c} | {real} | ✕ | 1 / 3 | 2 / 3 | {missed} | {fix} |\n"


TOPICS3 = """# 주제

| 이름 | 주 | 고객 | 주제 | ★ |
|---|---|---|---|---|
| 테스트-학원 | 1 | 동네 학원 | 상담 일지 요약 | |
| 테스트-꽃집 | 1 | 꽃집 | 주문 정리 | |
| 테스트-약국 | 1 | 약국 | 재고 질의 | |
| 테스트-충돌 | 3 | 작은 병원 | 예약 문자 | |
"""


class WeekTest(unittest.TestCase):
    def setUp(self):
        self.fde, self.root = make_sandbox(self)
        (self.root / "주제.md").write_text(TOPICS3)

    def log(self, *rows):
        (self.root / "기록.md").write_text(HEAD + "".join(rows))

    def test_log_rows_skips_bad_lines(self):
        self.log(row(), "| 깨진 | 줄 |\n", row(name="테스트-꽃집"))
        rows = self.fde.log_rows()
        self.assertEqual([r["이름"] for r in rows], ["테스트-학원", "테스트-꽃집"])
        self.assertEqual(rows[0]["고칠"], "질문은 하나씩")

    def test_week_empty_log(self):
        w = self.fde.week_status()
        self.assertEqual(w["week"], "1")
        self.assertEqual([p["state"] for p in w["pots"]], ["empty", "empty", "empty"])
        self.assertEqual(w["houses"]["테스트-학원"], "open")
        self.assertEqual(w["houses"]["테스트-충돌"], "locked")

    def test_week_pass_and_fail(self):
        self.log(row(c="2 / 3", real="○"), row(name="테스트-꽃집", c="0.5 / 3", real="✕"))
        w = self.fde.week_status()
        self.assertEqual([(p["state"], p["name"]) for p in w["pots"]],
                         [("bloom", "테스트-학원"), ("sprout", "테스트-꽃집"), ("empty", "테스트-약국")])
        self.assertEqual(w["houses"]["테스트-학원"], "visited")

    def test_week_ignores_retry(self):
        self.log(row(c="0 / 3", real="✕"), row(kind="재도전", c="3 / 3", real="○"))
        self.assertEqual([p["state"] for p in self.fde.week_status()["pots"]], ["sprout", "empty", "empty"])

    def test_week_follows_last_row(self):
        self.log(row(), row(name="테스트-충돌", week="3"))
        w = self.fde.week_status()
        self.assertEqual(w["week"], "3")
        self.assertEqual(w["houses"]["테스트-꽃집"], "locked")

    def test_dex_missed_areas(self):
        self.log(row(missed="결정권자, 예산·일정"), row(name="테스트-꽃집", missed="결정권자"), row(name="테스트-약국"))
        missed = self.fde.dex_summary()["missed"]
        self.assertEqual(missed[0], {"area": "결정권자", "count": 2, "ratio": 2 / 3})
        self.assertEqual(missed[1]["area"], "예산·일정")
        self.assertEqual(len(missed), 2)

    def test_dex_fix_repeats(self):
        self.log(row(fix="왜요로 파고들기"), row(name="테스트-꽃집", fix="왜요로 파고들기"), row(name="테스트-약국", fix="요약 확인"))
        self.assertEqual(self.fde.dex_summary()["fixes"][0], {"text": "왜요로 파고들기", "count": 2})

    def test_dex_topics(self):
        self.log(row(c="1 / 3"), row(kind="재도전", c="2.5 / 3", real="△"))
        topics = {t["name"]: t for t in self.fde.dex_summary()["topics"]}
        self.assertEqual(topics["테스트-학원"]["last"]["제약"], "2.5 / 3")
        self.assertEqual(topics["테스트-학원"]["rounds"], ["테스트-학원", "테스트-학원-재도전"])
        self.assertIsNone(topics["테스트-꽃집"]["last"])
        self.assertEqual(topics["테스트-꽃집"]["rounds"], [])


if __name__ == "__main__":
    unittest.main()
