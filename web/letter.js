// 의뢰서: 의뢰를 만든 직후와, 가설이 처음 양식 그대로인 의뢰를 열 때 보인다.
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
        <span class="pv-paper__hint app-letter__seal">— 고객이 말하지 않은 비밀 쪽지가 있어요. 채점 후에 열려요 🔒</span>
      </${NotePaper}>
      <div class="app-actions">
        <${PixelButton} onClick=${() => go(view.round, 'hyp')}>가설 쓰러 가기 →</${PixelButton}>
      </div>
    </div>
    <div class="app-hero" aria-hidden="true"><img class="app-sprite" src="ds/sprites/cat-customer.svg" alt="" width="144" height="144" /></div>
  </${GameWindow}>`;
}
