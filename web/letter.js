// 의뢰 편지: 의뢰를 만든 직후와, 가설이 처음 양식 그대로인 의뢰를 열 때 보인다.
import { html } from './preact-htm.js';
import { go, roundLabel, GameWindow, PixelButton, NotePaper } from './parts.js';

export function Letter({ view }) {
  return html`<${GameWindow} title=${view.retry ? '📮 재도전 의뢰' : '📮 새 의뢰'} status=${roundLabel(view)}>
    <div class="app-split">
      <div class="app-main">
        <${NotePaper}>
          <div class="title">보낸 사람: ${view.customer}</div>
          <p style="margin: 14px 0; white-space: pre-wrap;">"${view.request}"</p>
          <span class="pv-paper__hint">— 봉투 안에 뭔가 더 들어 있는 것 같다 🔒 (채점 후 열림)</span>
        </${NotePaper}>
      </div>
      <div class="app-side" style="align-items: center;">
        <img class="app-sprite" src="ds/sprites/cat-customer.svg" alt="" width="96" height="96" />
        ${view.prev && html`<div class="pv-box" style="align-self: stretch;">
          <div class="label app-muted">지난 의뢰에서 놓친 영역</div>${view.prev.missed || '없음'}
          <div class="label app-muted" style="margin-top: 6px;">이번 의뢰에서 고칠 것</div>${view.prev.fix || '없음'}
        </div>`}
        <div style="align-self: stretch; display: flex; flex-direction: column;">
          <${PixelButton} onClick=${() => go(view.round, 'hyp')}>가설 쓰러 가기 →</${PixelButton}>
        </div>
      </div>
    </div>
  </${GameWindow}>`;
}
