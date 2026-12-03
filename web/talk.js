// 인터뷰 화면: 왼쪽 대화, 오른쪽 문제 정의서(들으면서 적는다).
import { html, useState, useEffect, useRef } from './preact-htm.js';
import { api, enc, go, notify, GameWindow, PixelButton, NotePaper, AutoText, NoteText, ChatList, Dialog, useAutosave } from './parts.js';

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

/** 말풍선 이름표. 봉인의 고객 글은 긴 설명일 때가 많아서, 길면 "고객"으로. */
export function shortName(customer) {
  return [...customer].length <= 12 ? customer : '고객';
}

function useMinutes() {
  const [start] = useState(Date.now());
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 15000);
    return () => clearInterval(t);
  }, []);
  return Math.floor((Date.now() - start) / 60000);
}

function Mic({ onText, disabled }) {
  const [on, setOn] = useState(false);
  const [told, setTold] = useState(false);
  const rec = useRef();
  useEffect(() => () => rec.current && rec.current.abort(), []); // 화면을 떠나면 받아쓰기도 끈다
  if (!Recognition) return null;

  function toggle() {
    setTold(true);
    if (on) { rec.current.stop(); return; }
    const r = new Recognition();
    r.lang = 'ko-KR';
    r.onresult = (e) => onText([...e.results].map((x) => x[0].transcript).join(' '));
    r.onerror = (e) => { if (e.error !== 'no-speech' && e.error !== 'aborted') notify('음성 인식이 멈췄어요. 다시 눌러 주세요.'); };
    r.onend = () => setOn(false);
    rec.current = r;
    r.start();
    setOn(true);
  }

  return html`<${PixelButton} kind=${on ? 'tag' : 'ghost'} disabled=${disabled} label=${on ? '받아쓰기 멈추기' : '말로 입력'}
      onClick=${toggle}>${on ? '■' : '🎤'}</${PixelButton}>
    ${told && html`<div class="label app-muted" role="status" style="flex-basis: 100%;">음성은 Google 서버로 보내져 글자로 바뀌어요</div>`}`;
}

export function Talk({ view }) {
  const [lines, setLines] = useState(view.transcript);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(null); // 보내는 중인 내 말
  const [tab, setTab] = useState('doc');
  const [note, setNote] = useState(() => {
    // 지난 의뢰 쪽지는 의뢰마다 한 번만. 저장이 안 되는 브라우저면 들어올 때마다
    try {
      const key = 'note:' + view.round;
      if (!view.prev || sessionStorage.getItem(key)) return false;
      sessionStorage.setItem(key, '1');
    } catch {}
    return !!view.prev;
  });
  const [leaving, setLeaving] = useState(false);
  const doc = useAutosave(view.round, 'doc', view.doc);
  const minutes = useMinutes();
  const input = useRef();
  const name = shortName(view.customer);

  async function send() {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(text);
    try {
      const r = await api('POST', `rounds/${enc(view.round)}/messages`, { text });
      setLines(r.transcript);
      setDraft('');
      if (input.current) input.current.style.height = '';
      notify('');
    } catch {
      // 실패하면 입력칸의 글을 그대로 둔다
    } finally {
      setSending(null);
      setTimeout(() => input.current && input.current.focus());
    }
  }

  function onKey(e) {
    // 한글 조합 중의 엔터는 글자를 확정하는 엔터라 보내지 않는다
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      send();
    }
  }

  function grow(el) {
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 6 + 'px';
  }

  async function finish() {
    setLeaving(true);
    try {
      await doc.save();
      go(view.round, 'doc');
    } catch {
      setLeaving(false);
    }
  }

  const shown = sending ? [...lines, { who: 'me', text: sending, turn: null }] : lines;

  return html`<${GameWindow} title=${`🏫 ${view.customer} · "${view.request}"`} status=${`⏱ ${minutes}분`} scene=${false}>
    ${view.prev && html`<${Dialog} open=${note} title="📝 지난 의뢰에서 남긴 쪽지" okLabel="인터뷰 시작 →" cancelLabel=${null}
        onOk=${() => setNote(false)} onCancel=${() => setNote(false)}>
      <${NotePaper}>
        <div class="label app-muted">놓친 영역</div><div>${view.prev.missed || '없음'}</div>
        <div class="label app-muted" style="margin-top: 6px;">이번 의뢰에서 고칠 것</div><div>${view.prev.fix || '없음'}</div>
      </${NotePaper}>
      <div class="label app-muted">인터뷰 중에는 다시 안 보여요. 지금 한 번 읽고 시작해요.</div>
    </${Dialog}>`}
    ${view.hyp_empty && html`<div class="app-hint">가설이 아직 비어 있어요. 그래도 시작할 수 있어요.</div>`}
    <div class="app-split">
      <div class="app-main">
        <${ChatList} lines=${shown} name=${name} waiting=${!!sending} head=${html`
          <img class="app-sprite" src="ds/sprites/cat-customer.svg" alt="" width="40" height="40" />
          <span class="pv-tag">${name}</span>`} />
        <div class="app-actions" style="flex-wrap: wrap;">
          <label for="ask" class="app-sr">고객에게 할 말</label>
          <textarea id="ask" ref=${input} rows="1" class="app-input" value=${draft} disabled=${!!sending}
            placeholder="고객에게 할 말" title="엔터 = 보내기, Shift+엔터 = 줄바꿈"
            onInput=${(e) => { setDraft(e.target.value); grow(e.target); }} onKeyDown=${onKey}></textarea>
          <${Mic} disabled=${!!sending} onText=${(t) => setDraft((d) => (d ? d + ' ' : '') + t)} />
          <${PixelButton} kind="tag" busy=${!!sending} disabled=${!draft.trim()} onClick=${send}>보내기</${PixelButton}>
          <div class="label app-muted" style="flex-basis: 100%;">엔터 = 보내기 · Shift+엔터 = 줄바꿈</div>
        </div>
      </div>
      <div class="app-side">
        <div class="pv-tabs" role="tablist">
          <span role="tab" tabindex="0" aria-selected=${tab === 'doc'} onClick=${() => setTab('doc')}
            onKeyDown=${(e) => e.key === 'Enter' && setTab('doc')} style="cursor: pointer;">문제 정의서</span>
          <span role="tab" tabindex="0" aria-selected=${tab === 'hyp'} onClick=${() => setTab('hyp')}
            onKeyDown=${(e) => e.key === 'Enter' && setTab('hyp')} style="cursor: pointer;">내 가설</span>
        </div>
        <div style="margin-top: -12px;">
          ${tab === 'doc'
            ? html`<${NoteText} label="문제 정의서" value=${doc.text} onInput=${doc.change} />`
            : html`<${AutoText} label="내 가설 (읽기만)" value=${view.hypothesis} readOnly />`}
        </div>
        <div class="app-actions" style="justify-content: space-between;">
          <span class="label app-muted">${doc.status}</span>
          <${PixelButton} kind="ghost" busy=${leaving} onClick=${finish}>인터뷰 마치기 → 다듬고 제출</${PixelButton}>
        </div>
      </div>
    </div>
  </${GameWindow}>`;
}
