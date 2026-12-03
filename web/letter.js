// 의뢰 편지: 의뢰를 만든 직후와, 가설이 처음 양식 그대로인 의뢰를 열 때 보인다.
import { html } from './preact-htm.js';
import { go, roundLabel, GameWindow, PixelButton, NotePaper } from './parts.js';

export function Letter({ view }) {
  return html`<${GameWindow} title=${view.retry ? '📮 재도전 의뢰서' : '📮 새 의뢰서'} status=${roundLabel(view)}>
    <div class="app-letter">
      <${NotePaper}>
        <div class="app-letter__from">
          <img class="app-sprite" src="ds/sprites/cat-customer.svg" alt="" width="64" height="64" />
          <div><div class="label app-muted">보낸 사람</div><div class="title">${view.customer}</div></div>
          <span class="app-letter__stamp" aria-hidden="true"><img class="app-sprite" src="ds/sprites/house-open.svg" alt="" width="40" height="28" /></span>
        </div>
        <p class="app-letter__request">"${view.request}"</p>
        <span class="pv-paper__hint app-letter__seal">— 봉투 안에 뭔가 더 들어 있는 것 같다 🔒 (채점 후 열림)</span>
      </${NotePaper}>
      ${view.prev && html`<div class="pv-box">
        <div class="label app-muted">지난 의뢰에서 놓친 영역</div>${view.prev.missed || '없음'}
        <div class="label app-muted" style="margin-top: 6px;">이번 의뢰에서 고칠 것</div>${view.prev.fix || '없음'}
      </div>`}
      <div class="app-actions">
        <${PixelButton} onClick=${() => go(view.round, 'hyp')}>가설 쓰러 가기 →</${PixelButton}>
      </div>
    </div>
    <div class="app-hero" aria-hidden="true"><img class="app-sprite" src="ds/sprites/cat-customer.svg" alt="" width="144" height="144" /></div>
  </${GameWindow}>`;
}
