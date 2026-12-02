"""테스트 도우미: 진짜 연습 기록과 실제 Claude 호출 없이 fde를 돌린다."""
import importlib.machinery
import importlib.util
import shutil
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent

TOPICS = """# 주제

| 이름 | 주 | 고객 | 주제 | ★ |
|---|---|---|---|---|
| 테스트-학원 | 1 | 동네 학원 | 상담 일지 요약 | |
| 테스트-충돌 | 3 | 작은 병원 | 예약 문자 | |
"""


def make_sandbox(test):
    """임시 폴더에 fde, 프롬프트/, 가짜 주제.md를 두고 그 fde를 모듈로 불러온다.
    폴더는 test가 끝나면 지운다."""
    tmp = tempfile.TemporaryDirectory()
    test.addCleanup(tmp.cleanup)
    root = Path(tmp.name).resolve()
    shutil.copy(REPO / "fde", root / "fde")
    shutil.copytree(REPO / "프롬프트", root / "프롬프트")
    (root / "주제.md").write_text(TOPICS)
    loader = importlib.machinery.SourceFileLoader("fde_sandbox", str(root / "fde"))
    spec = importlib.util.spec_from_loader("fde_sandbox", loader)
    mod = importlib.util.module_from_spec(spec)
    loader.exec_module(mod)
    return mod, root


def fake_claude(replies):
    """미리 준 답을 차례로 돌려준다. 답이 Exception이면 던진다. 받은 프롬프트는 .calls에."""
    queue = list(replies)

    def claude(prompt, system="지시를 정확히 따른다."):
        claude.calls.append(prompt)
        reply = queue.pop(0)
        if isinstance(reply, BaseException):
            raise reply
        return reply

    claude.calls = []
    return claude


def fake_grader(finds, close):
    """채점용 가짜 Claude. 찾기 3번은 동시에 돌아 순서가 정해지지 않아서, 프롬프트 종류로 답을 고른다."""
    import json
    queue = [json.dumps(f, ensure_ascii=False) for f in finds]

    def claude(prompt, system="지시를 정확히 따른다."):
        claude.calls.append(prompt)
        if "마무리 (대화 기준)" in prompt:
            return json.dumps(close, ensure_ascii=False)
        return queue.pop(0)

    claude.calls = []
    return claude


def find_run(c_scores=(1, 1, 0.5), real="○", hyp="✕", opened=(7, None, 3)):
    return {
        "constraints": [{"reason": f"근거{i}", "short": f"이유{i}", "score": s, "opened_turn": o}
                        for i, (s, o) in enumerate(zip(c_scores, opened))],
        "real_problem": {"reason": "진짜 근거", "short": "진짜 이유", "score": real},
        "hypothesis": {"reason": "가설 근거", "short": "가설 이유", "score": hyp},
    }


CLOSE = {
    "closing": {"summary": {"reason": "요약함", "yes": True}, "done_criteria": {"reason": "안 함", "yes": False},
                "next_step": {"reason": "안 함", "yes": False}},
    "doc": {"measurable": {"reason": "숫자 있음", "yes": True}, "out_of_scope": {"reason": "없음", "yes": False},
            "llm_wrong": {"reason": "있음", "yes": True}},
    "missed_areas": ["결정권자"],
    "fix": {"reason": "나[2]에서 기능부터 물음", "text": "기능 말고 지금 하는 일을 먼저 물어보기"},
    "review": {
        "turning_point": {"turn": 2, "quote": "앱으로 만들까요?"},
        "missed_cues": [{"turn": 1, "quote": "다들 폰만 들고 다녀요", "better": "폰으로 뭘 하세요?"}],
        "multi_question_turns": [2],
        "jargon": [{"turn": 2, "word": "앱"}],
        "doc_misplaced": [{"text": "앱으로 만든다", "now": "제약", "should": "범위", "why": "우리가 고르는 해결책"}],
    },
}


SEAL = {
    "customer": "동네 학원 원장",
    "request": "상담 일지를 요약해 주세요",
    "situation": "비밀상황문장: 강사 여섯 명이 상담 일지를 엑셀에 쓴다.",
    "persona": "차분하다",
    "twist": "비밀특징문장",
    "people": [],
    "constraints": [
        {"area": "실제 사용자", "fact": "비밀제약하나: 강사는 수업 중 폰만 쓴다", "unlock": "어디서 쓰는지 물으면"},
        {"area": "데이터·보안", "fact": "비밀제약둘: 학부모 번호 반출 금지", "unlock": "데이터를 물으면"},
        {"area": "결정권자", "fact": "비밀제약셋: 본사 승인 필요", "unlock": "누가 정하는지 물으면"},
    ],
    "real_problem": {"fact": "비밀진짜문제: 일지를 아무도 다시 읽지 않는다", "unlock": "왜 쓰는지 물으면",
                     "accept_o": "읽는 사람이 없다", "accept_tri": "일지가 길다"},
}


def seal_json():
    import json
    return json.dumps(SEAL, ensure_ascii=False)
