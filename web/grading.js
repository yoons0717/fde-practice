// 문제 정의서(다듬고 제출)와 채점 중(갈린 항목 고르기 → 점수 요약 → 고칠 것) 화면.
import { html, useState, useEffect, useRef } from './preact-htm.js';
import { api, enc, go, roundLabel, GameWindow, PixelButton, Stamp, NotePaper, NoteText, MoreText, Fold, ReplayLine, Dialog, useAutosave } from './parts.js';
import { shortName } from './talk.js';

// ---------- 문제 정의서 ----------
export function Doc({ view }) {
  const doc = useAutosave(view.round, 'doc', view.doc);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false); // 제출은 되돌릴 수 없어서 팝업으로 한 번 더 묻는다
  const box = useRef();
  const name = shortName(view.customer);
  const heads = doc.text.split('\n').map((l, i) => [l, i]).filter(([l]) => l.startsWith('## '));
  const empty = !doc.text.trim() || (view.doc_empty && doc.text === view.doc);
  const why = !view.transcript.length ? '인터뷰 대화가 아직 없어서 제출할 수 없어요.' : empty ? '문제 정의서가 아직 처음 양식 그대로라 제출할 수 없어요.' : '';

  function jump(lineNo) {
    // 그 칸 제목 줄로 커서를 옮기면 브라우저가 그 줄이 보이게 스크롤한다
    const el = box.current;
    const pos = doc.text.split('\n').slice(0, lineNo).join('\n').length + (lineNo ? 1 : 0);
    el.focus();
    el.setSelectionRange(pos, pos);
    el.blur();
    el.focus();
  }

  function quote(text) {
    // 커서 자리(글상자를 떠나도 브라우저가 기억한다)에 따옴표로 넣고, 커서를 인용 뒤로
    const el = box.current;
    const at = el.selectionStart ?? doc.text.length;
    const ins = `"${text}"`;
    doc.change(doc.text.slice(0, at) + ins + doc.text.slice(el.selectionEnd ?? at));
    setTimeout(() => { el.focus(); el.setSelectionRange(at + ins.length, at + ins.length); });
  }

  // 저장이 끝난 뒤 넘어간다. 다음 화면이 옛 글을 불러와 덮어쓰지 않게
  async function leave(screen) {
    setBusy(true);
    try {
      await doc.save();
      go(view.round, screen);
    } catch {
      setBusy(false);
    }
  }
  const back = () => leave('talk');
  const submit = () => leave('grading');

  return html`<${GameWindow} title=${`📄 문제 정의서 · ${roundLabel(view)}`} status=${doc.status} scene=${false}>
    <div class="app-split">
      <div class="app-main">
        <label for="doc" class="label app-muted">문제 정의서</label>
        <nav class="app-toc" aria-label="칸으로 가기">
          ${heads.map(([l, i]) => html`<button type="button" onClick=${() => jump(i)}>${l.slice(3)}</button>`)}
        </nav>
        <${NoteText} id="doc" label="문제 정의서" value=${doc.text} onInput=${doc.change} textRef=${box} />
      </div>
      <div class="app-side">
        <button type="button" class="app-more-btn app-back-link" disabled=${busy} onClick=${back}>← 인터뷰로 돌아가기</button>
        <div class="app-quote"><${Fold} title="대화 기록 · 눌러서 문서에 넣기">
          ${view.transcript.length === 0 && html`<div class="label app-muted">아직 대화가 없어요. 인터뷰에서 고객과 이야기하면 여기에 나와요.</div>`}
          ${view.transcript.map((l) => html`<${ReplayLine} who=${l.who === 'me' ? `나 ${l.turn}` : name}
            onClick=${() => quote(l.text)}>${l.text}</${ReplayLine}>`)}
        </${Fold}></div>
        <div class="app-submit">
          ${why && html`<div class="app-submit__warn" role="status">${why}</div>`}
          <div class="app-actions">
            <${PixelButton} busy=${busy} disabled=${!!why} onClick=${() => setAsking(true)}>제출하고 채점받기</${PixelButton}>
          </div>
        <${Dialog} open=${asking} title="📮 제출하기" okLabel="제출하고 채점받기" cancelLabel="더 고치기" busy=${busy}
            onOk=${submit} onCancel=${() => setAsking(false)}>
          <div><b>${view.place}</b> · ${view.topic}</div>
          <div>제출하면 가설·인터뷰·문제 정의서를 더 고칠 수 없어요. 채점은 1~2분 걸려요.</div>
        </${Dialog}>
          <div class="label app-muted" style="text-align: right;">제출하면 가설·인터뷰·문제 정의서를 더 고칠 수 없어요.</div>
        </div>
      </div>
    </div>
  </${GameWindow}>`;
}

// ---------- 채점 중 ----------
const CLOSING = [['summary', '요약 확인'], ['done_criteria', '완료 기준'], ['next_step', '다음 단계']];
const DOC_CHECKS = [['measurable', '측정 가능한 완료 기준'], ['out_of_scope', '안 하는 것'], ['llm_wrong', 'LLM이 틀렸을 때']];

function YesNo({ items, values }) {
  return items.map(([k, label], i) => html`${i > 0 && ' · '}${label} ${values[k] ? '○' : '✕'}`);
}

export function Grading({ view }) {
  const [g, setG] = useState(null);
  const [failed, setFailed] = useState(false);
  const [picks, setPicks] = useState({});
  const [fix, setFix] = useState('');
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false); // 기록에 남기면 바꿀 수 없어서 팝업으로 한 번 더 묻는다
  const alive = useRef(true);

  async function run() {
    setFailed(false);
    try {
      const out = await api('POST', `rounds/${enc(view.round)}/grade`, {}, { quiet: [409] });
      if (!alive.current) return;
      setG(out);
      setFix(out.fix.text);
    } catch (e) {
      if (!alive.current) return;
      // 새로고침 전에 보낸 채점이 아직 돌고 있으면 조금 뒤 다시 묻는다(끝났으면 임시 파일로 바로 온다)
      if (e.status === 409) { setTimeout(() => alive.current && run(), 5000); } else setFailed(true);
    }
  }

  useEffect(() => { run(); return () => { alive.current = false; }; }, []);

  async function confirm() {
    setBusy(true);
    try {
      await api('POST', `rounds/${enc(view.round)}/finalize`, { picks, fix });
      go(view.round, 'reveal');
    } catch {
      setBusy(false);
    }
  }

  const title = `⚖ 채점 · ${roundLabel(view)}`;
  if (failed) {
    return html`<${GameWindow} title=${title}>
      <div class="app-center">
        <div>채점을 끝내지 못했어요</div>
        <div class="label app-muted">문제 정의서와 대화는 지워지지 않았어요. 잠시 후 다시 시도해 주세요.</div>
        <${PixelButton} onClick=${run}>다시 채점</${PixelButton}>
      </div>
    </${GameWindow}>`;
  }
  if (!g) {
    return html`<${GameWindow} title=${title}>
      <div class="app-center" role="status">
        <img class="app-sprite" src="ds/sprites/cat-customer.svg" alt="" width="96" height="96" />
        <div class="title">채점 중… (1~2분)</div>
        <div class="label app-muted">채점관 세 명이 대화와 문제 정의서를 읽고 있어요.</div>
      </div>
    </${GameWindow}>`;
  }

  const left = g.splits.filter((s) => !picks[s.key]).length;
  const score = { ...g.decided, ...picks };
  const total = ['c0', 'c1', 'c2'].reduce((n, k) => n + Number(score[k] || 0), 0);
  const count = (o) => Object.values(o).filter(Boolean).length;
  // 제약 카드의 근거 번호 옆에 그 질문을 붙인다(채점 화면엔 대화 기록이 없어서 번호만으로는 못 찾는다)
  const asked = (turn) => (view.transcript.find((l) => l.who === 'me' && l.turn == turn) || {}).text || '';
  const later = html`<span class="label app-muted">고르면 나와요</span>`; // 갈린 항목은 고르기 전엔 점수를 비워 둔다

  return html`<${GameWindow} title=${title} status=${left ? `고를 항목 ${left}개` : '마지막: 고칠 것 적기'}>
    ${g.splits.length > 0 && html`<${NotePaper}>
      <div class="title">의견이 갈린 항목</div>
      ${g.splits.map((s) => html`<div style="margin-top: 8px;">
        <div class="label app-muted">${s.label} · 채점관 세 명의 의견이 모두 달랐어요. 근거를 보고 골라 주세요.</div>
        ${s.mine !== undefined && html`<div class="pv-box" style="margin-top: 6px;">
          <div class="label app-muted">${s.key === 'hyp' ? '내가 쓴 것 · 가설 "진짜 문제는 이거 같다" 칸' : '내가 쓴 것 · 문제 정의서 "진짜 문제" 칸'}</div>
          <div class="pv-line pv-line--turn" style="white-space: pre-wrap; margin-top: 4px;">${s.mine || '(비어 있어요)'}</div>
        </div>`}
        <div class="app-cards" style="margin-top: 6px;">
          ${s.runs.map((r, i) => html`<div class=${'pv-box' + (picks[s.key] === r.score ? ' pv-seal--selected' : '')}
              style="display: flex; flex-direction: column; gap: 6px;">
            <div class="app-actions" style="justify-content: space-between;">
              <span class="pv-seal__area">채점관 ${i + 1}</span><${Stamp} value=${r.score} />
            </div>
            <${MoreText} text=${r.reason} />
            ${r.turn && html`<div class="label app-muted">근거: 나 ${r.turn}${asked(r.turn) && ` · "${asked(r.turn)}"`}</div>`}
          </div>`)}
        </div>
        <div class="app-actions" style="justify-content: flex-start; margin-top: 6px;">
          <span class="label app-muted">내 판정</span>
          ${s.choices.map((c) => html`<${PixelButton} kind=${picks[s.key] === c ? 'tag' : 'ghost'}
            onClick=${() => setPicks({ ...picks, [s.key]: c })}>${c}</${PixelButton}>`)}
        </div>
      </div>`)}
    </${NotePaper}>`}
    ${html`
      <div class="pv-box">
        <div class="title">점수 요약</div>
        <div class="app-actions" style="justify-content: flex-start; gap: 16px; margin-top: 6px;">
          <span>숨은 제약 ${['c0', 'c1', 'c2'].some((k) => score[k] === undefined) ? later : html`<b>${total} / 3</b>`}</span>
          <span>진짜 문제 ${score.real === undefined ? later : html`<${Stamp} value=${score.real} />`}</span>
          <span>가설 ${score.hyp === undefined ? later : html`<${Stamp} value=${score.hyp} />`}</span>
        </div>
        <div class="app-split" style="margin-top: 10px;">
          <div class="app-main"><div class="label app-muted">마무리 ${count(g.closing)} / 3</div><${YesNo} items=${CLOSING} values=${g.closing} /></div>
          <div class="app-side"><div class="label app-muted">문제 정의서 ${count(g.doc)} / 3</div><${YesNo} items=${DOC_CHECKS} values=${g.doc} /></div>
        </div>
        <div class="label" style="margin-top: 10px;">놓친 영역: ${g.missed_areas.join(', ') || '없음'}</div>
      </div>
      <${NotePaper}>
        <div class="title">다음 의뢰에서 고칠 것</div>
        <label for="fix" class="label app-muted">채점관 제안이에요. 그대로 두거나 고쳐 써도 돼요.</label>
        <input id="fix" class="app-input" style="width: 100%; box-sizing: border-box; margin-top: 6px;" value=${fix}
          onInput=${(e) => setFix(e.target.value)} />
        <div class="label app-muted" style="margin-top: 6px;"><${MoreText} text=${'근거: ' + g.fix.reason} /></div>
        <div class="app-actions" style="margin-top: 10px;">
          ${left > 0 && html`<span class="label app-muted">갈린 항목을 고르면 마무리할 수 있어요.</span>`}
          <${PixelButton} busy=${busy} disabled=${left > 0} onClick=${() => setAsking(true)}>채점 마무리 →</${PixelButton}>
        </div>
      </${NotePaper}>
      <${Dialog} open=${asking} title="⚖ 채점 마무리" okLabel="기록하고 비밀 쪽지 열기" cancelLabel="돌아가기" busy=${busy}
          onOk=${confirm} onCancel=${() => setAsking(false)}>
        <div>고른 판정과 고칠 것을 기록에 남겨요. 남긴 뒤에는 바꿀 수 없어요.</div>
        <${NotePaper}><div class="label app-muted">다음 의뢰에서 고칠 것</div><div>${fix || '(비어 있음)'}</div></${NotePaper}>
      </${Dialog}>`}
  </${GameWindow}>`;
}
