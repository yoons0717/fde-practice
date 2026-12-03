// 마을 지도(시작 화면). 주차별 구역 넷에 주제 집을 놓고, 집을 누르면 오른쪽에 주제 카드가 나온다.
import { html, useState, useEffect, useRef } from './preact-htm.js';
import { api, enc, go, GameWindow, PixelButton, NotePaper, Dialog, resumeScreen } from './parts.js';

const SPRITE = 'ds/sprites/';
// 구역 안에서 집을 놓는 자리 (구역 왼쪽 위 기준 %, 집 왼쪽 위)
// 주차마다 집 셋: 왼쪽 위, 오른쪽 위, 가운데 아래. 오른쪽 아래는 고양이, 왼쪽 아래는 주차 표 자리
const SLOTS = [[8, 10], [56, 10], [26, 50], [60, 52]];
const AREAS = { 1: [0, 0], 2: [50, 0], 3: [0, 50], 4: [50, 50] };
const TREES = [[1, 1], [34, 43], [84, 43], [34, 93], [84, 93]]; // 구역마다 아래쪽 집과 고양이 사이
const HOUSE = { visited: ['house-visited', '다녀온 곳'], open: ['house-open', '이번 주'], locked: ['house-locked', '다른 주'] };
// 진행 중인 의뢰: 이어서 갈 화면 → [버튼 글, 지금 어디까지 했는지]
const RESUME = {
  letter: ['의뢰서 열기', () => '의뢰서가 도착했어요.'],
  hyp: ['가설 이어 쓰기', () => '가설을 쓰는 중이에요.'],
  talk: ['인터뷰 이어 하기', (v) => `인터뷰 ${v.transcript.filter((l) => l.who === 'me').length}마디까지 했어요.`],
  grading: ['채점 화면으로', () => '채점을 시작했어요.'],
};
const POT = { bloom: ['pot-bloom', '꽃 핀 화분: 통과'], sprout: ['pot-sprout', '새싹 화분: 미달'], empty: ['pot-empty', '빈 화분: 아직 안 함'] };

/** 주제 상태(todo/making/doing/graded/done)에 따른 버튼 */
function TopicButtons({ t, make, view }) {
  const result = html`<${PixelButton} kind="ghost" onClick=${() => go(t.round, 'reveal')}>결과 보기</${PixelButton}>`;
  if (t.state === 'making') return html`<${PixelButton} busy>의뢰서가 오는 중…</${PixelButton}>`;
  if (t.state === 'todo') return html`<${PixelButton} onClick=${() => make(t.name)}>의뢰 받기</${PixelButton}>`;
  if (t.state === 'doing') {
    const label = view ? RESUME[resumeScreen(view)][0] : '이어 하기';
    return html`<${PixelButton} onClick=${() => go(t.round, 'resume')}>${label}</${PixelButton}>`;
  }
  if (t.state === 'graded') return html`<${PixelButton} onClick=${() => make(t.name)}>↻ 재도전</${PixelButton}>${result}`;
  return result;
}

function TopicCard({ t, last, make, refresh }) {
  const [view, setView] = useState(null); // 의뢰가 있으면: 요청 한 줄, 어디까지 했는지
  const [asking, setAsking] = useState(false); // 지우기 전에 팝업으로 한 번 더 묻는다
  const [dropping, setDropping] = useState(false);
  useEffect(() => {
    setView(null);
    if (t.round) api('GET', `rounds/${enc(t.round)}`).then(setView).catch(() => {});
  }, [t.name, t.round, t.state]);

  async function drop() {
    setDropping(true);
    try {
      await api('POST', `rounds/${enc(t.round)}/drop`, {});
      setAsking(false);
      refresh();
    } catch {
      // 이유는 알림 줄에 나온다
    } finally {
      setDropping(false);
    }
  }
  // 한 줄 안내는 상태와 상관없이 늘 버튼 바로 위에 둔다
  const progress = t.state === 'making' ? '의뢰서가 오고 있어요. 1분 안팎 걸리니 다른 곳에 가 있어도 돼요.'
    : t.state === 'doing' && view ? RESUME[resumeScreen(view)][1](view)
    : last ? `지난 의뢰: 제약 ${last['제약']} · 진짜 문제 ${last['진짜']}`
    : t.state === 'todo' ? '아직 다녀오지 않았어요.' : '';
  // 상태는 점수 도장과 헷갈리지 않게 작은 꼬리표로. 도장은 점수에만 쓴다
  const state = { todo: '시작 전', making: '의뢰서 오는 중', doing: '진행 중', graded: '채점 끝', done: '모두 끝' }[t.state];
  return html`<div class="pv-box" style="padding-top: 16px;">
    <span class="pv-tag">${t.customer}</span>
    <div class="app-actions" style="justify-content: space-between; margin-top: 4px;">
      <span class="label app-muted">${t.topic}${t.week ? ` · ${t.week}주차` : ''}</span>${state && html`<span class="app-chip">${state}</span>`}
    </div>
    ${view && html`<div class="app-request">"${view.request}"</div>`}
    ${progress && html`<div class="label app-muted">${progress}</div>`}
    <div class="app-actions" style="justify-content: flex-start; margin-top: 8px;">
      <${TopicButtons} t=${t} make=${make} view=${view} />
    </div>
    ${t.state === 'doing' && view && view.state === 'open' && html`
      <button type="button" class="app-more-btn" style="margin-top: 8px;" onClick=${() => setAsking(true)}>의뢰 지우고 처음부터</button>
      <${Dialog} open=${asking} title="🗑 의뢰 지우기" okLabel="지우기" busy=${dropping} onOk=${drop} onCancel=${() => setAsking(false)}>
        <div><b>${t.customer}</b> · ${t.topic}</div>
        <div>가설·대화(${view.transcript.filter((l) => l.who === 'me').length}마디)·문제 정의서가 모두 사라져요. 되돌릴 수 없어요.</div>
      </${Dialog}>`}
  </div>`;
}

export function VillageMap() {
  const [data, setData] = useState(null);
  const [sel, setSel] = useState(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  // 봉인은 서버가 1분 안팎 걸려 만든다. 마을을 떠나도 서버는 계속 만들고, 주제 목록이 "만드는 중"을 알려 준다.
  // 그래서 끝나도 화면을 옮기지 않고 목록만 다시 받는다.
  function refresh() {
    api('GET', 'topics').then((topics) => alive.current && setData((d) => ({ ...d, topics }))).catch(() => {});
  }

  function make(name) {
    setData((d) => ({ ...d, topics: d.topics.map((x) => (x.name === name ? { ...x, state: 'making' } : x)) }));
    api('POST', 'rounds', { name }).catch(() => {}).finally(() => alive.current && refresh());
  }

  const makingNow = data && data.topics.some((x) => x.state === 'making');
  useEffect(() => {
    if (!makingNow) return;
    const timer = setInterval(refresh, 3000); // 다른 탭이나 새로고침 전에 누른 것도 끝나면 바뀌게
    return () => clearInterval(timer);
  }, [makingNow]);

  useEffect(() => {
    Promise.all([api('GET', 'topics'), api('GET', 'week'), api('GET', 'dex')])
      .then(([topics, week, dex]) => {
        setData({ topics, week, dex });
        const here = topics.find((t) => t.state === 'doing') || topics.find((t) => week.houses[t.name] === 'open') || topics[0];
        setSel(here && here.name);
      }).catch(() => {});
  }, []);

  if (!data) return html`<${GameWindow} title="🗓 마을" here="map" />`;
  const { topics, week, dex } = data;
  const left = week.pots.filter((p) => p.state === 'empty').length;
  const blooms = week.pots.filter((p) => p.state === 'bloom').length; // 채점 기준은 봉투를 다 열었을 때 보여준다
  const t = topics.find((x) => x.name === sel);
  const last = (name) => (dex.topics.find((d) => d.name === name) || {}).last;
  const byWeek = (w) => topics.filter((x) => x.week === w);
  const customerOf = (name) => (topics.find((x) => x.name === name) || {}).customer || name; // 화분 이름도 집 이름과 같게

  return html`<${GameWindow} title=${`🗓 ${week.week}주차`} status=${`이번 주 의뢰 ${left}개 남음`} here="map">
    <div class="app-split">
      <div class="app-main">
        <div class="app-map" role="group" aria-label="마을 지도">
          ${Object.entries(AREAS).map(([w, [x, y]]) => html`<div class=${'app-map__area' + (w === week.week ? ' app-map__area--now'
              : Number(w) > Number(week.week) ? ' app-map__area--later' : '')}
              style=${`left: ${x}%; top: ${y}%;`}>
            <span class="pv-tag app-map__label">${w}주차</span>
            ${byWeek(w).slice(0, SLOTS.length).map((h, i) => {
              const [img, what] = HOUSE[week.houses[h.name]] || HOUSE.locked;
              return html`<button type="button" class=${'app-map__house' + (sel === h.name ? ' app-map__house--sel' : '')}
                  style=${`left: ${SLOTS[i][0]}%; top: ${SLOTS[i][1]}%;`} aria-pressed=${sel === h.name}
                  aria-label=${`${h.customer} (${what})`} onClick=${() => setSel(h.name)}>
                ${week.houses[h.name] === 'visited' && html`<img class="app-sprite app-map__flag" src=${SPRITE + 'flag.svg'} alt="" width="16" height="24" />`}
                <img class="app-sprite" src=${SPRITE + img + '.svg'} alt="" width="60" height="42" />
                <span class="caption app-map__name">${h.customer}</span>
              </button>`;
            })}
            ${w === week.week && html`<img class="app-sprite app-map__cat" src=${SPRITE + 'cat-customer.svg'} alt="지금 주차" width="48" height="48" />`}
          </div>`)}
          ${TREES.map(([x, y]) => html`<img class="app-sprite app-map__tree" src=${SPRITE + 'tree.svg'} alt="" width="32" height="28"
            style=${`left: ${x}%; top: ${y}%;`} />`)}
        </div>
      </div>
      <div class="app-side">
        ${t && html`<${TopicCard} key=${t.name} t=${t} last=${last(t.name)} make=${make} refresh=${refresh} />`}
        <${NotePaper}>
          <div class="app-actions" style="justify-content: space-between;">
            <div class="title">📌 ${week.week}주차 화분</div>
            <span class="app-chip">🌸 ${blooms} / 2${blooms >= 2 ? ' · 목표 달성' : ''}</span>
          </div>
          <div class="label">이번 주 목표: 꽃 두 송이</div>
          <div class="pv-pots" style="margin-top: 6px;">
            ${week.pots.map((p) => html`<span class=${'pv-pot' + (p.state === 'empty' ? ' pv-pot--empty' : '')}>
              <img src=${SPRITE + POT[p.state][0] + '.svg'} alt=${POT[p.state][1]} />${customerOf(p.name) || '남음'}</span>`)}
          </div>
        </${NotePaper}>
      </div>
    </div>
  </${GameWindow}>`;
}
