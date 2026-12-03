// 결과 화면 네 개(봉인 공개, 결과지, 다시 보기, 첨삭). 모두 결과 API 하나로 그리고 위쪽 탭으로 오간다.
import { html, useState, useEffect } from './preact-htm.js';
import { api, enc, go, roundLabel, GameWindow, PixelButton, Stamp, NotePaper, SealCard, ReplayLine, MoreText } from './parts.js';
import { shortName } from './talk.js';

const TABS = [['reveal', '비밀 쪽지'], ['report', '결과지'], ['replay', '다시 보기'], ['redpen', '첨삭']];

/** 첫 문장만. 카드 앞면에 정답을 한 줄로 보여줄 때 쓴다. */
function firstSentence(text) {
  const m = text.match(/^.+?(다\.|[.!?])(?=\s|$)/);
  return m ? m[0] : text;
}

function total(result) {
  return result.constraints.reduce((n, c) => n + Number(c.score), 0);
}

/** 비밀 쪽지를 다 펼친 뒤 화분 한 줄. 새싹이면 꽃까지 모자란 것만 말한다(꽃: 숨은 제약 2점 이상, 진짜 문제 ○) */
function potLine(state, t, real) {
  if (state === 'bloom') return '숨은 제약도, 진짜 문제도 잘 찾아서 꽃이 피었어요.';
  const more = t < 2 ? `숨은 제약을 ${2 - t}개 더 찾` : '';
  const deep = real !== '○' ? '진짜 문제를 끝까지 짚' : '';
  if (!more && !deep) return '꽃은 숨은 제약 2점 이상, 진짜 문제 ○일 때 피어요.'; // 기록 줄과 결과 파일이 어긋난 경우
  return `${more && deep ? `${more}고, ${deep}` : more || deep}으면 꽃이 피어요.`;
}

export function Results({ view, screen }) {
  const [result, setResult] = useState(null);
  useEffect(() => { api('GET', `rounds/${enc(view.round)}/result`).then(setResult).catch(() => {}); }, []);
  const title = TABS.find(([k]) => k === screen)[1];
  if (!result) return html`<${GameWindow} title=${`${title} · ${roundLabel(view)}`} />`;
  const Screen = { reveal: Reveal, report: Report, replay: Replay, redpen: RedPen }[screen];
  const tabs = html`<div class="app-tabs" role="tablist">
    ${TABS.map(([k, label]) => html`<${PixelButton} kind=${k === screen ? 'tag' : 'ghost'}
      onClick=${() => k !== screen && go(view.round, k)}>${label}</${PixelButton}>`)}
  </div>`;
  return html`<${Screen} view=${view} result=${result} tabs=${tabs} />`;
}

// ---------- 봉인 공개 ----------
function useOpened(round, n) {
  // 탭을 오가도 뒤집은 카드가 그대로 있게. 저장이 안 되는 브라우저면 매번 처음부터
  const key = 'opened:' + round;
  const [opened, setOpened] = useState(() => {
    try { return Math.min(n, Number(sessionStorage.getItem(key)) || 0); } catch { return 0; }
  });
  function open() {
    const next = Math.min(n, opened + 1);
    setOpened(next);
    try { sessionStorage.setItem(key, String(next)); } catch {}
    return next;
  }
  return [opened, open];
}

function Reveal({ view, result, tabs }) {
  const cs = result.constraints;
  // 제약 카드 셋을 차례로 뒤집고, 마지막에 진짜 문제. 다 뒤집기 전엔 점수를 어디에도 보이지 않는다
  const [opened, open] = useOpened(view.round, cs.length + 1);
  const done = opened > cs.length;
  const [sel, setSel] = useState(opened ? 0 : null);
  const [fresh, setFresh] = useState(null); // 방금 뒤집은 카드만 뒤집히는 모양을 보인다
  const rp = result.real_problem;
  const name = shortName(view.customer);
  // 이번 주 화분에 든 새 의뢰면, 다 뒤집은 뒤 화분 결과를 보인다. 꽃·새싹은 서버의 주간 판정 그대로
  const [week, setWeek] = useState(null);
  useEffect(() => { if (!view.retry) api('GET', 'week').then(setWeek).catch(() => {}); }, []);
  const pot = week && week.pots.find((p) => p.name === view.name && p.state !== 'empty');

  function next() {
    const i = open() - 1;
    setSel(i);
    setFresh(i);
  }

  return html`<${GameWindow} title=${`🔒 비밀 쪽지 · ${roundLabel(view)}`}>
    ${tabs}
    <div class="app-split">
      <div class="app-main">
        ${done && pot && html`<${NotePaper} style="display: flex; gap: 8px; align-items: center; padding-top: 4px; padding-bottom: 4px;">
          <img class="app-sprite" src=${`ds/sprites/pot-${pot.state}.svg`} alt="" width="22" height="26" />
          <div style="min-width: 0;">
            <span class="label app-muted">${potLine(pot.state, total(result), rp.score)}</span>
          </div>
        </${NotePaper}>`}
        <div class="app-cards">
          ${cs.map((c, i) => i < opened
            ? html`<${SealCard} area=${c.area} score=${c.score} fact=${firstSentence(c.fact)} how=${'→ ' + c.short}
                selected=${sel === i} fresh=${fresh === i} onClick=${() => setSel(i)} />`
            : html`<${SealCard} back label=${`제약 ${i + 1}`} next=${i === opened} onClick=${next} />`)}
        </div>
        ${!done && html`<${SealCard} back label="진짜 문제" next=${opened === cs.length} onClick=${next} />`}
        ${done && html`<div class=${'pv-box' + (fresh === cs.length ? ' app-flip' : '')}>
          <div class="app-actions" style="justify-content: space-between;">
            <span><span class="pv-seal__area">진짜 문제</span> <b>${rp.fact}</b></span>
            <${Stamp} value=${rp.score} />
          </div>
          <div class="app-split" style="margin-top: 8px;">
            <div class="app-main"><div class="label app-muted">내가 쓴 것</div>
              <div class="pv-line pv-line--turn" style="white-space: pre-wrap;">${rp.mine || '(문제 정의서의 진짜 문제 칸이 비어 있어요)'}</div></div>
            <div class="app-side"><div class="label app-muted">○가 되려면</div>
              <div class="pv-line pv-line--open">${rp.accept_o}</div></div>
          </div>
          <div class="label app-muted" style="margin-top: 8px;">→ ${rp.short}</div>
          ${rp.reason !== rp.short && html`<${MoreText} text=${rp.reason} />`}
        </div>`}
        ${done && result.twist && html`<${NotePaper}><b>이번 상황의 특징</b> · ${result.twist}</${NotePaper}>`}
      </div>
      <div class=${'app-side' + (sel === null || sel === cs.length ? ' app-side--hint-first' : '')}>
        ${sel === null || sel === cs.length
          ? html`<div class="pv-box label app-muted">${done
              ? '제약 쪽지를 누르면 여기에 근거와 드러난 순간이 나와요.'
              : '제약 쪽지를 눌러 한 장씩 펼쳐요. 제약 셋을 펼치면 마지막으로 진짜 문제가 열려요.'}</div>`
          : html`<${CardDetail} c=${cs[sel]} i=${sel} transcript=${view.transcript} name=${name} />`}
      </div>
    </div>
  </${GameWindow}>`;
}

function CardDetail({ c, i, transcript, name }) {
  const at = transcript.findIndex((l) => l.who === 'me' && l.turn === c.opened_turn);
  const reply = at >= 0 ? transcript.slice(at + 1).find((l) => l.who === 'customer') : null;
  return html`<div class="pv-box">
    <div class="title">제약 ${i + 1} · ${c.area}</div>
    <div class="app-actions" style="justify-content: flex-start;"><${Stamp} value=${c.score} /><span>${c.short}</span></div>
    <div style="margin-top: 6px;">${c.fact}</div>
    <div class="label" style="margin-top: 8px;"><b>드러나는 조건</b> · ${c.unlock}</div>
    <div class="label" style="margin-top: 8px;"><b>근거</b></div>
    <${MoreText} text=${c.reason} />
    ${at >= 0 && html`<div style="display: flex; flex-direction: column; gap: 4px; margin-top: 8px;">
      <div class="label"><b>드러난 순간</b></div>
      <${ReplayLine} who=${`나 ${c.opened_turn}`} kind="open">${transcript[at].text}</${ReplayLine}>
      ${reply && html`<${ReplayLine} who=${name}>${reply.text}</${ReplayLine}>`}
    </div>`}
  </div>`;
}

// ---------- 결과지 ----------
const CLOSING = [['summary', '요약해서 맞는지 확인받았다'], ['done_criteria', '완료 기준을 합의했다'], ['next_step', '다음 단계를 합의했다']];
const DOC_CHECKS = [['measurable', '완료 기준이 측정 가능하다'], ['out_of_scope', '안 하는 것을 적었다'], ['llm_wrong', 'LLM이 틀렸을 때를 적었다']];

function Checks({ title, items, values }) {
  const yes = items.filter(([k]) => values[k] && values[k].yes).length;
  return html`<div class="pv-box app-main">
    <div class="title">${title} <span class="app-chip">${yes} / ${items.length}</span></div>
    ${items.map(([k, label]) => {
      const v = values[k] || {};
      return html`<div class="app-row" style="align-items: flex-start; flex-wrap: nowrap;">
        <${Stamp} value=${!!v.yes} />
        <div style="min-width: 0;">${label}
          ${!v.yes && v.reason && html`<div class="label app-muted"><${MoreText} text=${v.reason} /></div>`}</div>
      </div>`;
    })}
  </div>`;
}

function Report({ view, result, tabs }) {
  const count = (o) => Object.values(o).filter((v) => v && v.yes).length;
  return html`<${GameWindow} title=${`📋 결과지 · ${roundLabel(view)}`}
      status=${`마무리 ${count(result.closing)} / 3 · 문서 ${count(result.doc)} / 3`}>
    ${tabs}
    <${NotePaper}>
      <div class="title">다음 의뢰에서 고칠 것</div>
      <div style="margin-top: 4px;">${result.fix}</div>
      <div class="label app-muted" style="margin-top: 8px;">놓친 영역: ${result.missed_areas.join(' · ') || '없음'}</div>
    </${NotePaper}>
    <div class="app-split" style="align-items: stretch;">
      <${Checks} title="대화 마무리" items=${CLOSING} values=${result.closing} />
      <${Checks} title="문제 정의서" items=${DOC_CHECKS} values=${result.doc} />
    </div>
  </${GameWindow}>`;
}

// ---------- 다시 보기 ----------
/** 대화 줄마다 붙일 표시. 채점 결과에 있는 것만. */
function marksOf(transcript, result) {
  const r = result.review;
  const marks = transcript.map(() => []);
  transcript.forEach((l, i) => {
    if (l.who !== 'me') return;
    result.constraints.forEach((c, ci) => { if (c.opened_turn === l.turn) marks[i].push({ type: 'open', c, ci }); });
    if (r.turning_point && r.turning_point.turn === l.turn) marks[i].push({ type: 'turn', quote: r.turning_point.quote });
    if (r.multi_question_turns.includes(l.turn)) marks[i].push({ type: 'multi' });
    r.jargon.filter((j) => (j.turn === l.turn || j.turn === null) && j.word && l.text.includes(j.word))
      .forEach((j) => marks[i].push({ type: 'jargon', word: j.word }));
    r.missed_cues.filter((m) => m.turn === l.turn).forEach((m) => {
      const next = transcript.findIndex((x, k) => k > i && x.who === 'customer');
      if (next >= 0) marks[next].push({ type: 'miss', ...m });
    });
  });
  return marks;
}

const PIN = { open: ['🔓', 'open'], turn: ['➜', 'turn'], miss: ['!', 'miss'], multi: ['2?', 'multi'] };

function underline(text, words) {
  if (!words.length) return text;
  const parts = text.split(new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`));
  return parts.map((p) => (words.includes(p) ? html`<span class="pv-mark">${p}</span>` : p));
}

function Explain({ m }) {
  if (m.type === 'open') {
    return html`<div><div class="title"><span class="pv-pin pv-pin--open">🔓</span> 제약이 드러난 질문</div>
      <div style="margin-top: 4px;">제약 ${m.ci + 1} · ${m.c.area}: ${firstSentence(m.c.fact)}</div></div>`;
  }
  if (m.type === 'miss') {
    return html`<div><div class="title"><span class="pv-pin pv-pin--miss">!</span> 놓친 단서</div>
      <div class="pv-line" style="background: var(--ground); margin-top: 6px;">"${m.quote}"</div>
      <div class="pv-line pv-line--open" style="margin-top: 6px;">이렇게 물었으면 · "${m.better}"</div></div>`;
  }
  if (m.type === 'turn') {
    return html`<div><div class="title"><span class="pv-pin pv-pin--turn">➜</span> 해결책으로 넘어간 발언</div>
      <div style="margin-top: 4px;">"${m.quote}"</div></div>`;
  }
  if (m.type === 'multi') return html`<div class="title"><span class="pv-pin pv-pin--multi">2?</span> 한 발언에 질문 여러 개</div>`;
  return html`<div class="title"><span class="pv-mark">${m.word}</span> 어려운 말</div>`;
}

// 칩: 대화 줄에 붙는 표시를 그대로 앞에 보여준다
const KINDS = [['open', '제약이 드러난 질문'], ['miss', '놓친 단서'], ['turn', '해결책으로 넘어감'],
  ['multi', '질문 여러 개'], ['jargon', '어려운 말']];
function KindMark({ k }) {
  if (k === 'jargon') return html`<span class="pv-mark">밑줄</span>`;
  return html`<span class=${`pv-pin pv-pin--${PIN[k][1]}`}>${PIN[k][0]}</span>`;
}

function Replay({ view, result, tabs }) {
  const t = view.transcript;
  const marks = marksOf(t, result);
  const [sel, setSel] = useState(null);
  const [only, setOnly] = useState(null); // 칩으로 고른 표시 종류
  const name = shortName(view.customer);
  const mine = t.filter((l) => l.who === 'me').length;
  const has = (i, k) => marks[i].some((m) => m.type === k);
  const count = (k) => marks.filter((ms) => ms.some((m) => m.type === k)).length;
  // ◀ ▶로 오가는 줄: 칩을 골랐으면 그 종류만
  const stops = marks.map((ms, i) => i).filter((i) => (only ? has(i, only) : marks[i].length));

  function pick(i) {
    setSel(i);
    const el = document.getElementById('replay-' + i);
    if (el) el.scrollIntoView({ block: 'nearest' });
  }

  function step(d) {
    const at = stops.indexOf(sel);
    const next = at < 0 ? (d > 0 ? stops[0] : stops[stops.length - 1]) : stops[at + d];
    if (next !== undefined) pick(next);
  }

  const at = stops.indexOf(sel);
  return html`<${GameWindow} title=${`🔁 다시 보기 · ${roundLabel(view)}`} status=${`내 발언 ${mine}`}>
    ${tabs}
    ${stops.length === 0 && !only && html`<div class="pv-box">표시할 순간이 없어요.</div>`}
    <div class="app-actions" style="justify-content: flex-start;">
      ${KINDS.map(([k, label]) => html`<${PixelButton} kind=${only === k ? 'tag' : 'ghost'} disabled=${!count(k)}
        onClick=${() => setOnly(only === k ? null : k)}><${KindMark} k=${k} /> ${label} ${count(k)}</${PixelButton}>`)}
    </div>
    <div class="app-split">
      <div class="pv-box app-main app-replay-list">
        ${t.map((l, i) => {
          const ms = marks[i];
          const kind = ['open', 'turn', 'miss'].find((k) => has(i, k));
          const pins = ms.filter((m) => PIN[m.type]).map((m) => html` <span class=${`pv-pin pv-pin--${PIN[m.type][1]}`}>${PIN[m.type][0]}</span>`);
          const words = ms.filter((m) => m.type === 'jargon').map((m) => m.word);
          const dim = only && !has(i, only);
          return html`<div id=${'replay-' + i} class=${dim ? 'app-dim' : ''}>
            <${ReplayLine} who=${html`${l.who === 'me' ? `나 ${l.turn}` : name}${pins}`} kind=${kind}
              selected=${sel === i} onClick=${ms.length ? () => pick(i) : undefined}>${underline(l.text, words)}</${ReplayLine}></div>`;
        })}
      </div>
      <div class="pv-box app-side">
        <div class="app-actions" style="justify-content: space-between;">
          <${PixelButton} kind="ghost" label="이전 표시" disabled=${!stops.length || at === 0} onClick=${() => step(-1)}>◀</${PixelButton}>
          <span class="label app-muted">${at >= 0 ? `${at + 1} / ${stops.length}` : `표시 ${stops.length}개`}</span>
          <${PixelButton} kind="ghost" label="다음 표시" disabled=${!stops.length || at === stops.length - 1} onClick=${() => step(1)}>▶</${PixelButton}>
        </div>
        ${sel === null
          ? html`<div class="label app-muted">표시가 붙은 줄을 누르거나 ▶로 첫 표시부터 보세요.</div>`
          : marks[sel].map((m) => html`<${Explain} m=${m} />`)}
      </div>
    </div>
  </${GameWindow}>`;
}

// ---------- 첨삭 ----------
/** 문제 정의서를 칸별로 나눈다. '>' 안내 줄과 빈 줄은 뺀다. */
function sections(doc) {
  const out = [];
  for (const line of doc.split('\n')) {
    if (line.startsWith('## ')) out.push({ head: line.slice(3), lines: [] });
    else if (out.length && line.trim() && !line.trim().startsWith('>')) out[out.length - 1].lines.push(line);
  }
  return out;
}

function RedPen({ view, result, tabs }) {
  const wrong = result.review.doc_misplaced.filter((d) => d.text);
  const secs = sections(view.doc);
  const found = new Set();
  const fixesFor = (line) => wrong.filter((d) => line.includes(d.text)).map((d) => { found.add(d); return d; });
  const fixLine = (d) => (d.should && d.should !== d.now ? `✎ → ${d.should} 칸으로. ${d.why}` : `✎ ${d.why}`);

  const body = secs.map((s) => html`<div>
    <b>${s.head}</b>
    ${s.lines.length === 0 && html`<div class="label app-muted">(비어 있음)</div>`}
    ${s.lines.map((line) => {
      const ds = fixesFor(line);
      return html`<div>${underline(line, ds.map((d) => d.text))}
        ${ds.map((d) => html`<span class="pv-paper__fix">${fixLine(d)}</span>`)}</div>`;
    })}
  </div>`);
  const lost = wrong.filter((d) => !found.has(d));

  return html`<${GameWindow} title=${`🖍 첨삭 · ${roundLabel(view)}`}>
    ${tabs}
    ${wrong.length === 0 && html`<div class="pv-box">칸을 모두 맞게 썼어요.</div>`}
    <${NotePaper} style="display: flex; flex-direction: column; gap: 8px;">${body}</${NotePaper}>
    ${lost.length > 0 && html`<div class="pv-box">
      <div class="label app-muted">글에서 찾지 못한 문장</div>
      ${lost.map((d) => html`<div>"${d.text}" · ${d.now} <span class="pv-paper__fix" style="display: inline;">${fixLine(d)}</span></div>`)}
    </div>`}
  </${GameWindow}>`;
}
