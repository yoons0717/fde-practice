// 화면 전환과 연습 화면(시작, 가설, 인터뷰, 문제 정의서, 채점 중). 결과 화면 네 개는 results.js.
import { html, render, useState, useEffect } from './preact-htm.js';
import { api, enc, go, notify, Notice, GameWindow, PixelButton, NotePaper, NoteText, useAutosave, resumeScreen, roundLabel } from './parts.js';
import { Talk } from './talk.js';
import { Doc, Grading } from './grading.js';
import { Results } from './results.js';
import { VillageMap } from './map.js';
import { Dex } from './dex.js';
import { Letter } from './letter.js';

// 주소: #의뢰이름/화면. 비면 시작.
function parseHash() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (h === 'dex') return { screen: 'dex' };
  const i = h.lastIndexOf('/');
  if (i < 1) return { screen: 'start' };
  return { round: h.slice(0, i), screen: h.slice(i + 1) };
}

const RESULT_SCREENS = ['reveal', 'report', 'replay', 'redpen'];
// 창 밖 하늘의 구름: [왼쪽 %, 위 %, 너비]. 구름 9×3 칸 ×8, ×12
const CLOUDS = [[1, 6, 72], [92, 14, 108], [2, 48, 108], [93, 62, 72], [30, 0.4, 72], [64, 0.2, 108]];
const EDIT_SCREENS = ['letter', 'hyp', 'talk', 'doc'];

/** 채점 상태에 맞지 않는 화면이면 맞는 화면 이름을 돌려준다. 'resume'은 마을의 "이어 하기". */
function rightScreen(view, screen) {
  if (view.state === 'graded' && !RESULT_SCREENS.includes(screen)) return 'reveal';
  if (view.state === 'grading' && screen !== 'grading') return 'grading';
  if (screen === 'resume') return resumeScreen(view);
  if (view.state === 'open' && RESULT_SCREENS.includes(screen)) return view.transcript.length ? 'talk' : 'hyp';
  if (![...EDIT_SCREENS, 'grading', ...RESULT_SCREENS].includes(screen)) return 'hyp';
  if (screen === 'letter' && !view.hyp_empty) return 'hyp'; // 가설을 이미 쓴 의뢰는 편지를 건너뛴다
  return screen;
}

function App() {
  const [route, setRoute] = useState(parseHash());
  useEffect(() => {
    const onHash = () => { notify(''); setRoute(parseHash()); scrollTo(0, 0); };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  return html`<div class="app">${CLOUDS.map(([x, y, w]) => html`<img class="app-cloud" src="ds/sprites/cloud.svg" alt=""
      width=${w} height=${w / 3} style=${`left: ${x}%; top: ${y}%;`} />`)}<${Notice} />
    ${route.screen === 'start' ? html`<${VillageMap} />`
      : route.screen === 'dex' ? html`<${Dex} />`
      : html`<${RoundScreen} key=${route.round + '/' + route.screen} round=${route.round} screen=${route.screen} />`}
  </div>`;
}

/** 의뢰 정보를 불러와서 화면을 고른다. 화면이 바뀔 때마다 새로 불러온다(채점 상태가 바뀌었을 수 있다). */
function RoundScreen({ round, screen }) {
  const [view, setView] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api('GET', `rounds/${enc(round)}`).then((v) => {
      const right = rightScreen(v, screen);
      if (right !== screen) go(round, right, true);
      else setView(v);
    }).catch(() => setFailed(true)); // 이유는 알림 줄에 나온다
  }, []);
  if (failed) {
    return html`<${GameWindow} title="이 의뢰를 열 수 없어요">
      <div class="app-center">
        <div>지운 의뢰이거나 주소가 바뀌었어요.</div>
        <a class="pv-btn" href="#" style="text-decoration: none;">⌂ 마을로</a>
      </div>
    </${GameWindow}>`;
  }
  if (!view) return html`<${GameWindow} title="불러오는 중…" />`;
  if (screen === 'letter') return html`<${Letter} view=${view} />`;
  if (screen === 'hyp') return html`<${Hyp} view=${view} />`;
  if (screen === 'talk') return html`<${Talk} view=${view} />`;
  if (screen === 'doc') return html`<${Doc} view=${view} />`;
  if (screen === 'grading') return html`<${Grading} view=${view} />`;
  return html`<${Results} view=${view} screen=${screen} />`;
}

// ---------- 가설 ----------
// fde의 가설 양식(HYP_TEMPLATE) 안내 줄과 같은 여섯 영역
const AREAS = ['데이터·보안', '실제 사용자', '기존 시스템', '예산·일정', '결정권자', '성공 기준'];

function Hyp({ view }) {
  const s = useAutosave(view.round, 'hypothesis', view.hypothesis);
  const [busy, setBusy] = useState(false);

  async function meet() {
    setBusy(true);
    try {
      await s.save();
      go(view.round, 'talk');
    } catch {
      setBusy(false);
    }
  }

  return html`<${GameWindow} title=${`📓 가설 · ${roundLabel(view)}`} status=${s.status || '인터뷰 전 · 준비 시간 자유'}>
    <div class="app-split">
      <div class="app-main">
        <div class="pv-tabs"><span aria-selected="true">가설</span></div>
        <div style="margin-top: -12px;"><${NoteText} id="hyp" label="가설" value=${s.text} onInput=${s.change} /></div>
      </div>
      <div class="app-side">
        <div class="pv-box">
          <div class="label app-muted">의뢰</div>${view.customer} · "${view.request}"
        </div>
        <${NotePaper}>
          <div class="label app-muted">숨은 제약이 나오는 영역</div>
          <div class="app-actions" style="justify-content: flex-start; margin-top: 4px;">
            ${AREAS.map((a) => html`<span class="app-chip">${a}</span>`)}
          </div>
          <div class="label app-muted" style="margin-top: 8px;">영역마다 "이 고객이라면 뭐가 걸릴까?"를 한 줄씩 적어 보세요.</div>
        </${NotePaper}>
        <${PixelButton} busy=${busy} onClick=${meet}>만나러 가기 →</${PixelButton}>
      </div>
    </div>
  </${GameWindow}>`;
}

render(html`<${App} />`, document.getElementById('app'));
