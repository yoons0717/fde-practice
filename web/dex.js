// 도감: 다녀온 주제, 자주 놓치는 영역, 고칠 것 모음, 기록 표. 기록.md만 읽는다.
import { html, useState, useEffect } from './preact-htm.js';
import { api, go, GameWindow, PixelButton } from './parts.js';

const BAR_COLORS = ['var(--pink)', 'var(--tag)', 'var(--grass)', 'var(--lilac)', 'var(--card-back)', 'var(--sky)'];

export function Dex() {
  const [data, setData] = useState(null);
  const [sel, setSel] = useState(null);
  useEffect(() => {
    Promise.all([api('GET', 'dex'), api('GET', 'week')]).then(([dex, week]) => setData({ dex, week })).catch(() => {});
  }, []);
  if (!data) return html`<${GameWindow} title="📖 도감" dex=${false} />`;
  const { dex, week } = data;
  const met = dex.topics.filter((t) => t.last);
  const blooms = week.pots.filter((p) => p.state === 'bloom').length;
  const n = dex.rows.length;
  const picked = dex.topics.find((t) => t.name === sel);

  return html`<${GameWindow} title=${`📖 다녀온 곳 ${met.length} / ${dex.topics.length}`} status=${`${week.week}주차 · 화분 ${blooms}송이`} dex=${false}>
    <div class="app-dex">
      ${dex.topics.map((t) => t.last
        ? html`<button type="button" class=${'pv-box app-dex__tile app-card-btn' + (sel === t.name ? ' pv-seal--selected' : '')}
            aria-label=${`${t.customer} 결과`} aria-pressed=${sel === t.name} onClick=${() => setSel(t.name)}>
            <img class="app-sprite" src="ds/sprites/house-visited.svg" alt="" width="50" height="35" />
            <span class="label">${t.customer}</span><span class="caption">진짜 문제 ${t.last['진짜']}</span></button>`
        : html`<div class="pv-box app-dex__tile app-dex__tile--empty">
            <img class="app-sprite" src="ds/sprites/house-locked.svg" alt="" width="50" height="35" />
            <span class="label">${t.customer}</span><span class="caption">${t.week}주차 · 아직</span></div>`)}
    </div>
    ${picked && html`<div class="pv-box app-actions" style="justify-content: flex-start;">
      <b>${picked.customer}</b><span class="label app-muted">${picked.topic}</span>
      ${picked.rounds.map((r) => html`<${PixelButton} kind="ghost" onClick=${() => go(r, 'reveal')}>
        ${r === picked.name ? '새 의뢰 결과' : '재도전 결과'}</${PixelButton}>`)}
    </div>`}
    <div class="app-split" style="align-items: stretch;">
      <div class="pv-box app-main">
        <div class="title">자주 놓치는 영역</div>
        ${dex.missed.length === 0 ? html`<div class="label app-muted">아직 기록이 없어요. 의뢰를 채점하면 놓친 영역이 막대로 쌓여요.</div>`
          : html`<div class="app-bars label">${dex.missed.map((m, i) => html`
            <span>${m.area}</span>
            <span class="app-bar" role="img" aria-label=${`${n}번 중 ${m.count}번`}>
              <span style=${`width: ${Math.round(m.ratio * 100)}%; background: ${BAR_COLORS[i % BAR_COLORS.length]};`}></span></span>
            <span>${m.count}/${n}</span>`)}</div>`}
      </div>
      <div class="pv-box app-side">
        <div class="title">고칠 것 모음</div>
        ${dex.fixes.length === 0 && html`<div class="label app-muted">아직 기록이 없어요. 채점 때 고른 "고칠 것"이 여기에 모이고, 두 번 넘게 나오면 횟수가 붙어요.</div>`}
        ${dex.fixes.map((f) => html`<div>· ${f.text} ${f.count >= 2 && html`<span class="pv-tag">${f.count}번</span>`}</div>`)}
      </div>
    </div>
    ${n > 0 && html`<div class="pv-box" style="overflow-x: auto;">
      <table class="app-table">
        <thead><tr>${['날짜', '이름', '구분', '제약', '진짜 문제', '마무리', '문서'].map((h) => html`<th>${h}</th>`)}</tr></thead>
        <tbody>${[...dex.rows].reverse().map((r) => html`<tr>
          ${['날짜', '이름', '구분', '제약', '진짜', '마무리', '문서'].map((k) => html`<td>${r[k]}</td>`)}</tr>`)}</tbody>
      </table>
    </div>`}
  </${GameWindow}>`;
}
