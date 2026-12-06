// 화면 여러 곳에서 쓰는 것: 서버 호출, 오류 팝업, 자동 저장, 디자인 시스템 부품.
import { html, useState, useEffect, useLayoutEffect, useRef } from './preact-htm.js';

export const enc = encodeURIComponent;

/** 화면 이동. replace면 지금 주소를 바꿔 끼워 뒤로 가기에 남지 않는다(상태에 맞게 바로잡을 때). */
export function go(round, screen, replace = false) {
  const hash = round ? `#${enc(round)}/${screen}` : '#';
  if (replace) location.replace(hash);
  else location.hash = hash;
}

/** 화면 제목에 쓰는 의뢰 이름: 주제.md의 고객 칸(짧은 이름), 재도전이면 꼬리를 붙인다. */
export function roundLabel(view) {
  return view.place + (view.retry ? ' · 재도전' : '');
}

/** 진행 중인 의뢰를 "이어 하기"로 열 때 갈 화면. 마을 버튼 글과 화면 바로잡기가 같이 쓴다. */
export function resumeScreen(view) {
  if (view.state === 'grading') return 'grading';
  return view.transcript.length ? 'talk' : view.hyp_empty ? 'letter' : 'hyp';
}

// ---------- 오류 팝업 ----------
// 오류는 모두 같은 팝업: 제목 · 문구 · 왼쪽 아래 작은 오류 코드 · [확인]. 코드는 서버가 붙이고, 화면에서만 나는 건 여기서 붙인다
const ERROR_TITLE = {
  'E-OFFLINE': '🔌 서버 연결 끊김', 'E-CLAUDE': '💬 Claude 응답 실패', 'E-BUSY': '⏳ 아직 처리 중', 'E-STATE': '📋 상태가 바뀌었어요',
  'E-INPUT': '✏ 입력 확인', 'E-SERVER': '⚠ 서버 오류', 'E-REQUEST': '↻ 요청 오류', 'E-MIC': '🎤 음성 인식 멈춤',
};
let showError = () => {};

export function ErrorPopup() {
  const [err, setErr] = useState(null);
  showError = setErr;
  const close = () => setErr(null);
  return html`<${Dialog} open=${!!err} title=${err ? ERROR_TITLE[err.code] : ''} okLabel="확인" cancelLabel=${null} onOk=${close} onCancel=${close}
      foot=${err && html`<span class="label app-muted">오류 코드 ${err.code}</span>`}>
    ${err && html`<div>${err.msg}${err.hint && html`<div class="label app-muted">${err.hint}</div>`}</div>`}
  </${Dialog}>`;
}

/** 오류 팝업을 띄운다. 빈 msg면 닫는다. hint는 문구 아래 작은 한 줄(무엇이 남아 있는지 등) */
export function notify(msg, code = 'E-REQUEST', hint = '') {
  showError(msg ? { msg, code, hint } : null);
}

/** 서버 호출은 이 함수 하나로. 실패하면 오류 팝업을 띄우고 예외를 던진다(입력한 내용은 화면이 그대로 둔다).
 *  hints: 오류 코드별 작은 한 줄. quiet: 화면이 따로 알리는 상태 코드(팝업을 띄우지 않는다). */
export async function api(method, path, body, { hints = {}, quiet = [] } = {}) {
  let res;
  try {
    res = await fetch('/api/' + path, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    notify('서버에 연결할 수 없어요. 터미널에서 ./fde web이 켜져 있는지 확인해 주세요.', 'E-OFFLINE', hints['E-OFFLINE']);
    throw e;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = data.code || 'E-SERVER';
    if (!quiet.includes(res.status)) notify(data.error || '서버에서 문제가 생겼어요.', code, hints[code]);
    throw Object.assign(new Error(data.error || String(res.status)), { status: res.status });
  }
  return data;
}

// ---------- 자동 저장 ----------
/** 입력이 멈추고 3초 뒤 저장. 화면을 떠날 때와 save()를 부를 때도 저장한다. kind: 'hypothesis' | 'doc' */
export function useAutosave(round, kind, initial) {
  const [text, setText] = useState(initial);
  const [status, setStatus] = useState('');
  const latest = useRef(initial);
  const saved = useRef(initial);
  const timer = useRef();
  const queue = useRef(Promise.resolve());
  const path = `rounds/${enc(round)}/${kind}`;

  async function put() {
    const t = latest.current;
    if (t === saved.current) return;
    setStatus('저장 중…');
    try {
      await api('PUT', path, { text: t }, { hints: { 'E-OFFLINE': '쓰던 글은 이 창에 그대로 있어요.' } });
      saved.current = t;
      setStatus(latest.current === t ? '저장됨' : '…');
    } catch (e) {
      setStatus('저장 못 함');
      throw e;
    }
  }

  // 저장 요청은 하나씩 차례로 보낸다. 동시에 보내면 늦게 도착한 옛 글이 새 글을 덮을 수 있다
  function save() {
    clearTimeout(timer.current);
    const next = queue.current.catch(() => {}).then(put);
    queue.current = next;
    return next;
  }

  function change(value) {
    setText(value);
    latest.current = value;
    setStatus('…');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => save().catch(() => {}), 3000);
  }

  useEffect(() => {
    // 새로고침하거나 창을 닫을 때: 응답을 기다리지 않는 요청으로 남은 글을 보낸다
    const flush = () => {
      if (latest.current === saved.current) return;
      fetch('/api/' + path, { method: 'PUT', keepalive: true, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: latest.current }) });
    };
    addEventListener('pagehide', flush);
    return () => { removeEventListener('pagehide', flush); save().catch(() => {}); };
  }, []);

  return { text, change, status, save };
}

// ---------- 부품 (디자인 시스템 "파스텔 마을"과 같은 이름) ----------
// 창 바닥 마을 풍경 띠: [그림, 너비, 높이]. 도트 정수배(집 10×7 ×6, 나무 8×7 ×4)
const SCENE = [['tree', 32, 28], ['house-visited', 60, 42], ['tree', 32, 28], ['house-open', 60, 42], ['tree', 32, 28],
  ['house-locked', 60, 42], ['tree', 32, 28], ['house-locked', 60, 42], ['tree', 32, 28]];

const MENU = [['map', '#', '⌂ 마을'], ['dex', '#dex', '📖 도감']];

/** 창과 그 위의 메뉴 탭(마을, 도감). here는 지금 있는 곳('map' | 'dex')이라 탭 색이 다르다.
 *  status는 제목 띠의 상태 꼬리표. scene=false면 바닥 풍경 띠를 뺀다(인터뷰·문제 정의서처럼 칸을 꽉 쓰는 화면). */
export function GameWindow({ title, status, here, scene = true, bigTitle = false, children }) {
  return html`<nav class="app-menu" aria-label="메뉴">
    ${MENU.map(([key, href, label]) => html`<a href=${href} class=${here === key ? 'app-menu--here' : ''}
      aria-current=${here === key ? 'page' : undefined}>${label}</a>`)}
  </nav>
  <div class="pv-window app-window">
    <div class="pv-window__bar">
      <span class=${'app-bar-left' + (bigTitle ? ' app-bar-left--big' : '')} title=${bigTitle ? title : undefined}>${title}</span>
      ${status && html`<span class="app-bar-right"><span class="app-chip">${status}</span></span>`}
    </div>
    <div class="pv-window__body">${children}</div>
    ${scene && html`<div class="app-scene" aria-hidden="true">
      ${SCENE.map(([img, w, h]) => html`<img class="app-sprite" src=${`ds/sprites/${img}.svg`} alt="" width=${w} height=${h} />`)}
    </div>`}
  </div>`;
}

export function PixelButton({ kind = 'main', busy = false, disabled = false, onClick, children, label }) {
  const cls = 'pv-btn' + (kind === 'ghost' ? ' pv-btn--ghost' : kind === 'tag' ? ' pv-btn--tag' : '');
  return html`<button type="button" class=${cls} disabled=${busy || disabled} aria-busy=${busy} aria-label=${label}
    onClick=${onClick}>${children}</button>`;
}

const TONE = { '1': 'pass', '○': 'pass', '예': 'pass', '0.5': 'partial', '½': 'partial', '△': 'partial',
  '0': 'fail', '✕': 'fail', '아니오': 'fail' };
const SHOWN = { '1': '○', '0.5': '½', '0': '✕' };

/** 점수 도장. value: "1"/"0.5"/"0", "○"/"△"/"✕", true/false. text를 주면 그 글을 찍는다. */
export function Stamp({ value, text }) {
  const v = value === true ? '예' : value === false ? '아니오' : String(value);
  const shown = text ?? SHOWN[v] ?? v;
  const tone = TONE[v] || 'partial';
  const word = [...shown].length >= 2 ? ' pv-stamp--word' : '';
  return html`<span class=${`pv-stamp pv-stamp--${tone}${word}`}>${shown}</span>`;
}

export function NotePaper({ children, style }) {
  return html`<div class="pv-paper" style=${style}>${children}</div>`;
}

/** 봉인 카드. back이면 뒷면: label(예: "제약 1"), next면 지금 뒤집을 차례(아니면 못 누른다). */
export function SealCard({ back, label, next, selected, area, score, fact, how, onClick, fresh }) {
  if (back) {
    return html`<button type="button" class=${'pv-seal pv-seal--back app-card-btn app-back' + (next ? ' app-back--next' : '')}
        disabled=${!next} onClick=${onClick}>
      <span>${label}</span><span class="app-back__hint">${next ? '눌러서 펼치기 ▶' : '차례를 기다려요'}</span></button>`;
  }
  return html`<button type="button" class=${'pv-seal app-card-btn' + (selected ? ' pv-seal--selected' : '') + (fresh ? ' app-flip' : '')}
      aria-pressed=${!!selected} onClick=${onClick}>
    <span class="pv-seal__head"><span class="pv-seal__area">${area}</span><${Stamp} value=${score} /></span>
    <span class="pv-seal__fact">${fact}</span>
    ${how && html`<span class="pv-seal__how">${how}</span>`}
  </button>`;
}

/** 다시 보기의 대화 한 줄. kind: 'open' | 'miss' | 'turn' | undefined */
export function ReplayLine({ who, kind, selected, onClick, children }) {
  const cls = 'pv-line' + (kind ? ` pv-line--${kind}` : '') + (selected ? ' pv-line--selected' : '');
  const inner = html`<span class="pv-line__who">${who}</span><span class="pv-line__text">${children}</span>`;
  if (!onClick) return html`<div class=${cls}>${inner}</div>`;
  return html`<button type="button" class=${cls + ' app-card-btn'} style="font: inherit; color: inherit; border: 0; width: 100%;"
    aria-pressed=${!!selected} onClick=${onClick}>${inner}</button>`;
}

// ---------- 글이 많을 때 ----------
/** 처음엔 세 줄만, "더 보기"로 펼친다. 세 줄이 안 되면 버튼이 없다. */
export function MoreText({ text }) {
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const box = useRef();
  useLayoutEffect(() => {
    const el = box.current;
    if (!open) setLong(el.scrollHeight > el.clientHeight + 2);
  }, [text]);
  return html`<div>
    <div ref=${box} class=${'app-more' + (open ? ' app-more--open' : '')}>${text}</div>
    ${long && html`<button type="button" class="app-more-btn" onClick=${() => setOpen(!open)}>${open ? '접기' : '더 보기'}</button>`}
  </div>`;
}

/** 쓰는 만큼 늘어나는 글상자. 최대 높이(CSS)를 넘으면 안에서 스크롤된다. */
export function AutoText({ id, value, onInput, readOnly, paper, textRef, label, onScroll }) {
  const box = useRef();
  useLayoutEffect(() => {
    const el = box.current;
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 6 + 'px';
  }, [value]);
  return html`<textarea id=${id} aria-label=${label} class=${'app-text' + (paper ? ' app-text--paper' : '')}
    ref=${(el) => { box.current = el; if (textRef) textRef.current = el; }}
    value=${value} readOnly=${readOnly} onScroll=${onScroll} onInput=${(e) => onInput && onInput(e.target.value)}></textarea>`;
}

/** 3주차처럼 답이 "[이름표] 말"로 시작하면 사람별로 나눈다. 이름표가 없으면 고객 이름 하나. */
function speakers(text, fallback) {
  const parts = text.split(/^(?=\[[^\]\n]{1,20}\])/m).map((p) => p.trim()).filter(Boolean);
  return parts.map((p) => {
    const m = p.match(/^\[([^\]\n]{1,20})\]\s*/);
    return m ? { name: m[1], text: p.slice(m[0].length) } : { name: fallback, text: p };
  });
}

/** 말풍선 목록. 이 칸만 따로 스크롤되고, 맨 아래를 보고 있을 때만 새 답을 따라 내려간다. */
export function ChatList({ lines, name, waiting, head }) {
  const box = useRef();
  const atBottom = useRef(true);
  const [fresh, setFresh] = useState(false);
  const lastMine = lines.length > 0 && lines[lines.length - 1].who === 'me';

  useLayoutEffect(() => {
    const el = box.current;
    if (atBottom.current || lastMine) {
      el.scrollTop = el.scrollHeight;
      atBottom.current = true;
    } else {
      setFresh(true);
    }
  }, [lines.length, waiting]); // 답이 오면 "…"이 답으로 바뀌어 개수는 같다. 그래서 둘 다 본다

  function onScroll() {
    const el = box.current;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    if (atBottom.current) setFresh(false);
  }

  function toBottom() {
    box.current.scrollTop = box.current.scrollHeight;
    setFresh(false);
  }

  return html`<div class="pv-box app-chat">
    ${head && html`<div class="app-chat__head">${head}</div>`}
    <div class="app-chat__list" ref=${box} onScroll=${onScroll} role="log" aria-live="polite">
      ${lines.length === 0 && !waiting && html`<div class="app-chat__empty">먼저 말을 거세요.</div>`}
      ${lines.map((l) => l.who === 'me'
        ? html`<div class="app-bubble app-bubble--me">${l.text}</div>`
        : speakers(l.text, name).map((s) => html`<div class="app-bubble-wrap"><span class="pv-tag">${s.name}</span>
            <div class="app-bubble">${s.text}</div></div>`))}
      ${waiting && html`<div class="app-bubble-wrap"><span class="pv-tag">${name}</span><div class="app-bubble app-muted">답을 생각하는 중…</div></div>`}
    </div>
    ${fresh && html`<button type="button" class="pv-btn pv-btn--tag app-chat__new" onClick=${toBottom}>새 답 ↓</button>`}
  </div>`;
}

/** 게임 창 모양 팝업. 되돌릴 수 없는 동작을 묻거나 한 번 읽을 쪽지를 보인다. 브라우저 <dialog>라 Esc로 닫히고 뒤 화면은 눌리지 않는다.
 *  cancelLabel=null이면 단추가 하나다(쪽지). */
export function Dialog({ open, title, okLabel, cancelLabel = '취소', busy, onOk, onCancel, foot, children }) {
  const box = useRef();
  useEffect(() => {
    const d = box.current;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return html`<dialog ref=${box} class="pv-window app-dialog" aria-label=${title}
      onCancel=${(e) => { e.preventDefault(); if (!busy) onCancel(); }}>
    <div class="pv-window__bar"><span>${title}</span></div>
    <div class="pv-window__body">
      ${children}
      <div class="app-actions" style=${foot ? 'justify-content: space-between;' : ''}>
        ${foot}
        ${cancelLabel && html`<${PixelButton} kind="ghost" disabled=${busy} onClick=${onCancel}>${cancelLabel}</${PixelButton}>`}
        <${PixelButton} busy=${busy} onClick=${onOk}>${okLabel}</${PixelButton}>
      </div>
    </div>
  </dialog>`;
}

/** 접고 펼 수 있는 보조 칸 */
export function Fold({ title, children }) {
  return html`<details class="pv-box app-fold" open><summary>${title}</summary>
    <div class="app-fold__body">${children}</div></details>`;
}

/** 줄 종류: '>' 안내 줄은 흐린 연필 글씨, '#' 제목 줄은 띠. 글자 폭이 바뀌면 커서가 어긋나서 굵기·크기는 그대로 둔다. */
function noteLine(l) {
  const t = l.trimStart();
  return t.startsWith('>') ? 'app-note__hint' : t.startsWith('#') ? 'app-note__head' : '';
}

/** 공책 글상자: 파일 내용 그대로 고치되, '>' 안내 줄은 흐린 연필 글씨로 보인다.
 *  글상자 글자는 투명하게 두고, 같은 글을 뒤에 색을 입혀 겹쳐 그린다.
 *  뒤 글은 스크롤하지 않고 글상자 scrollTop만큼 옮겨 그린다(scrollTop을 따라 하면 끝에서 멈춰 어긋날 수 있다). */
export function NoteText({ id, value, onInput, label, textRef }) {
  const back = useRef();
  const own = useRef();
  const box = textRef || own;
  const sync = () => { if (box.current) back.current.style.transform = `translateY(${-box.current.scrollTop}px)`; };
  useLayoutEffect(sync, [value]); // 글이 바뀌어 높이·스크롤이 달라진 뒤
  const lines = value.split('\n');
  return html`<div class="app-note">
    <div class="app-text app-text--paper app-note__back" aria-hidden="true">
      <div ref=${back}>${lines.map((l) => html`<div class=${noteLine(l)}>${l || '\u00a0'}</div>`)}</div>
    </div>
    <${AutoText} id=${id} label=${label} value=${value} onInput=${onInput} textRef=${box} onScroll=${sync} />
  </div>`;
}
