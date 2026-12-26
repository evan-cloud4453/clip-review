'use strict';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const main = $('#main'), topBar = $('#top'), foot = $('#foot'), player = $('#player'), video = $('#player video'), cover = $('#player .cover'), load = $('#player .load');
const YES = '1', NO = '0';
const HELP = [
  '영상의 말과 화면으로 정답이 하나로 정해지고, 다른 보기는 모두 지워집니다.',
  '말만 들어도, 화면만 봐도 정답이 정해지지 않습니다.',
  '',
  '문항 속 인용이나 발표자가 말했다고 전한 내용이 실제로 들리는 말과 같습니다. 군말과 띄어쓰기 차이는 같다고 봅니다.',
  '전문 용어가 없고, 근거가 되는 글씨나 그림을 확대하지 않고 바로 알아볼 수 있습니다.',
];
const HELP3 = {
  확인: '말만 듣고 정답이 정해지고, 화면과 어긋나지 않습니다.',
  기타: '정답이 영상 어디에서도 말로 나오지 않고, 상식으로 풀리지 않습니다.',
};
const GUIDE = `<p><b>표시하는 줄</b><br>가리킨 대상이나 값이 말로는 나오지 않아 화면을 봐야 아는 줄입니다. 예를 들어 「이쪽이 훨씬 높습니다」라고만 하고 어느 쪽이 얼마인지 말하지 않는 경우입니다.</p>
<p><b>표시하지 않는 줄</b><br>앞뒤 말에서 무엇인지 알 수 있는 줄입니다. 뒤에서 밝혀도 7초 안이면 표시하지 않습니다.</p>
<p>받아쓰기는 틀린 곳이 있으니 소리로 판단합니다.</p>`;

/* ---------- 저장 ---------- */
let D, KEY, S, who;
const box = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); return true; } catch { return false; } },
};
const blank = () => ({ g: {}, c: {}, q: {}, early: false });
let warned = false;
function save() {
  S.at = Date.now();
  if (!box.set(`clip-review:${who}`, JSON.stringify(S)) && !warned) {
    warned = true;
    toast('이 브라우저에는 저장되지 않습니다. 비공개 창을 닫고 다시 열어 주세요.', 6000);
  }
}
const gap = c => (S.g[c] ??= { m: [], n: {}, done: false });
const cj = c => (S.c[c] ??= { a: Array(D.cq.length).fill(''), v: '', m: '', hand: false });
const qj = q => (S.q[q] ??= { p: '', open: false, a: ['', '', '', '', ''], v: '', x: '', m: '', pc: false, hand: false });
function openStore(w) {
  who = w;
  try { S = { ...blank(), ...JSON.parse(box.get(`clip-review:${w}`) || '{}') }; } catch { S = blank(); }
  box.set('clip-review:who', w);
}

/* ---------- 판정 규칙(엑셀 판정표와 같음) ---------- */
const needs = q => [0, ...(q.kind === '통합' ? [1] : []), 2, 3, 4];
const qFull = q => { const j = S.q[q.id]; return !!j && needs(q).every(i => j.a[i]) && !!j.v && (j.v !== '인용 수정' || !!j.x.trim()); };
const qPart = q => { const j = S.q[q.id]; return !!j && (j.open || !!j.v); };
const cFull = c => { const j = S.c[c.id]; return !!j && j.a.every(Boolean) && !!j.v; };
const gDone = c => !!S.g[c.id]?.done;
function autoVerdict(q, j) {
  if (!needs(q).every(i => j.a[i])) return '';
  if ([0, 1, 2, 4].some(i => j.a[i] === NO)) return '폐기';
  if (j.a[3] === NO) return q.quote ? '인용 수정' : '폐기';
  return '채택';
}
function qWarn(q, j) {
  const w = [];
  if (j.v && j.v !== '폐기' && [0, 1, 2, 4].some(i => j.a[i] === NO)) w.push('①②③⑤에 「아니오」가 있으면 「폐기」입니다.');
  if (j.v === '채택' && j.a[3] === NO) w.push('④가 「아니오」이면 「채택」할 수 없습니다.');
  if (j.v === '인용 수정' && !j.x.trim()) w.push('들리는 그대로 고친 인용을 적어 주세요.');
  return w;
}

/* ---------- 암호 풀기와 내려받기 ---------- */
const hex = s => Uint8Array.from(s.match(/../g), x => parseInt(x, 16));
async function unlock(code) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: hex(CFG.salt), iterations: CFG.iter }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const raw = await decrypt(await grab(CFG.data), key);
  D = JSON.parse(new TextDecoder().decode(raw));
  KEY = key;
}
const decrypt = (buf, key) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, key, buf.slice(12));
const store = () => ('caches' in window ? caches.open('clip-review').catch(() => null) : Promise.resolve(null));
async function grab(path, onStep) {
  const c = await store();
  const hit = c && await c.match(path).catch(() => null);
  if (hit) return hit.arrayBuffer();
  const res = await fetch(path);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const total = +res.headers.get('content-length') || 0;
  let buf;
  if (res.body && onStep && total) {
    const parts = [], rd = res.body.getReader();
    let got = 0;
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      parts.push(value); got += value.length;
      onStep(Math.min(1, got / total));
    }
    buf = await new Blob(parts).arrayBuffer();
  } else buf = await res.arrayBuffer();
  if (c) await c.put(path, new Response(buf.slice(0))).catch(() => {});
  return buf;
}
const pics = {};
const picture = path => (pics[path] ??= grab(path).then(b => decrypt(b, KEY)).then(b => URL.createObjectURL(new Blob([b], { type: 'image/jpeg' }))).catch(e => { delete pics[path]; throw e; }));

/* ---------- 영상 ---------- */
let cur = null, url = null, wait = null, mode = 'both';
async function setClip(c) {
  player.hidden = !c;
  if (!c) { video.pause(); return; }
  if (cur === c.id) return;
  cur = c.id; wait = null;
  video.pause(); video.removeAttribute('src'); video.load();
  if (url) URL.revokeObjectURL(url);
  url = null;
  load.hidden = false; load.textContent = '영상을 여는 중입니다.';
  try {
    const buf = await grab(c.video, p => { if (cur === c.id) load.textContent = `영상을 받는 중 ${Math.round(p * 100)}%`; });
    const raw = await decrypt(buf, KEY);
    if (cur !== c.id) return;
    url = URL.createObjectURL(new Blob([raw], { type: 'video/mp4' }));
    video.src = url; video.load();
    load.hidden = true;
  } catch {
    if (cur !== c.id) return;
    cur = null;
    load.innerHTML = '영상을 받지 못했습니다.<button type="button" data-act="reload-video">다시 받기</button>';
  }
}
video.addEventListener('loadedmetadata', () => { video.currentTime = wait ?? 0.05; if (wait !== null) video.play().catch(() => {}); wait = null; });
function seek(t) {
  t = Math.max(0, t);
  if (video.readyState < 1) { wait = t; return; }
  video.currentTime = t;
  video.play().catch(() => {});
}
function setMode(m) {
  mode = m;
  cover.hidden = m !== 'audio';
  video.muted = m === 'screen';
  $$('[data-act=mode]').forEach(b => b.classList.toggle('on', b.dataset.v === m));
}
const coverBtn = $('button', cover);
for (const e of ['play', 'pause', 'ended']) video.addEventListener(e, () => { coverBtn.textContent = video.paused ? '재생' : '멈춤'; });

/* ---------- 화면 ---------- */
let V = { v: 'home' }, tab = 'gap';
const clipOf = id => D.clips.find(c => c.id === id);
const allQ = () => D.clips.flatMap(c => c.qs.map((q, i) => ({ c, q, i })));
function go(v, replace) {
  history[replace ? 'replaceState' : 'pushState']({ ...v }, '');
  show(v);
}
addEventListener('popstate', e => { if (D && who) show(e.state?.v ? e.state : { v: 'home' }); });
function show(v) {
  V = v;
  if ($('#ask').open) $('#ask').close();
  $('#zoom').hidden = true;
  const c = v.c && clipOf(v.c);
  setMode('both');
  setClip(['gap', 'q'].includes(v.v) || (v.v === 'clip') ? c : null);
  foot.hidden = true; foot.innerHTML = '';
  VIEWS[v.v](c, v);
  scrollTo({ top: 0, behavior: 'instant' });
}
const bar = (title, right = '', back = true) => {
  topBar.hidden = false;
  topBar.innerHTML = `${back ? '<button type="button" data-act="home" aria-label="목록으로">〈 목록</button>' : '<span style="width:12px"></span>'}<b>${esc(title)}</b><span>${esc(right)}</span>`;
};
const tag = c => `<span class="tag ${c.cat}">${c.cat}</span>`;
const src = c => `<p class="sub">영상 출처: ${esc(c.src.by)}, 「${esc(c.src.title)}」 (<a href="${esc(c.src.url)}" target="_blank" rel="noopener">유튜브</a>, <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noopener">CC BY</a>). 구간을 잘라 썼습니다.</p>`;

const VIEWS = {
  lock() {
    topBar.hidden = true;
    main.innerHTML = `<div style="height:8vh"></div><h1>영상 문항 검수</h1><p class="sub">받은 링크로 열면 코드가 자동으로 들어갑니다.</p>
<form id="lock" class="card"><label>접속 코드<input class="code" name="code" autocomplete="off" autocapitalize="none" spellcheck="false"></label><button class="btn main wide">열기</button></form>`;
  },
  who() {
    topBar.hidden = true;
    main.innerHTML = `<div style="height:8vh"></div><h1>어느 검수자인가요?</h1><p class="sub">엑셀 판정표의 검수자와 같은 쪽을 고릅니다. 기록은 검수자마다 따로 저장됩니다.</p>
<div class="who"><button type="button" data-act="who" data-v="A">검수자 A</button><button type="button" data-act="who" data-v="B">검수자 B</button></div>`;
  },
  home() {
    const qs = allQ(), nq = qs.filter(x => qFull(x.q)).length, ng = D.clips.filter(c => gDone(c) && cFull(c)).length;
    const next = nextStep();
    bar('영상 문항 검수', `검수자 ${who}`, false);
    const row = c => {
      if (tab === 'gap') {
        const g = S.g[c.id], done = gDone(c) && cFull(c);
        const t = done ? '마침' : gDone(c) ? '클립 판정 남음' : g?.m.length ? `표시 ${g.m.length}개` : '시작 전';
        return `<button type="button" class="row" data-act="open-gap" data-c="${c.id}"><b>${tag(c)}${esc(c.name)}</b><em class="${done ? 'done' : ''}">${t}</em><span class="sub">${clock(c.sec)}, 받아쓰기 ${c.lines.length}줄</span></button>`;
      }
      const n = c.qs.filter(qFull).length;
      return `<button type="button" class="row" data-act="open-q" data-c="${c.id}"><b>${tag(c)}${esc(c.name)}</b><em class="${n === c.qs.length ? 'done' : ''}">${n === c.qs.length ? '마침' : `${n} / ${c.qs.length}`}</em><span class="bar"><i style="width:${n / c.qs.length * 100}%"></i></span></button>`;
    };
    main.innerHTML = `<section class="card"><h3>${next ? esc(next.title) : '검수를 모두 마쳤습니다.'}</h3><p class="sub">${next ? esc(next.sub) : '결과 화면에서 결과를 보내 주세요.'}</p>
<button type="button" class="btn main wide" data-act="${next ? 'next' : 'result'}">${next ? '이어서 하기' : '결과 보내기'}</button></section>
<div class="tabs"><button type="button" data-act="tab" data-v="gap" class="${tab === 'gap' ? 'on' : ''}">1. 영상 보고 표시<small>${ng} / ${D.clips.length} 영상</small></button><button type="button" data-act="tab" data-v="q" class="${tab === 'q' ? 'on' : ''}">2. 문제 풀고 판정<small>${nq} / ${qs.length} 문항</small></button></div>
<div class="list">${D.clips.map(row).join('')}</div>
<button type="button" class="btn wide" data-act="result">결과 확인하고 보내기</button>
<button type="button" class="btn wide" data-act="prefetch">영상 미리 받기 (약 ${Math.round(D.clips.reduce((a, c) => a + c.size, 0) / 1e6)}MB)</button>
<p class="sub">적은 내용은 이 휴대폰의 브라우저에만 자동으로 저장됩니다. 다른 검수자와 상의하지 않습니다.</p>`;
  },

  gap(c) {
    const g = gap(c.id);
    bar(c.name, `표시 ${g.m.length}개`);
    main.innerHTML = `<h1>화면을 봐야 아는 말에 표시합니다</h1><p class="sub">영상을 끝까지 한 번 본 뒤, 줄을 눌러 다시 들으며 표시합니다.</p>
<details class="card" ${D.clips.some(gDone) ? '' : 'open'}><summary>표시 기준</summary>${GUIDE}</details>
<ol class="lines">${c.lines.map(([t, s], i) => lineHtml(g, t, s, i + 1)).join('')}</ol>${src(c)}`;
    foot.hidden = false;
    foot.innerHTML = '<button type="button" class="btn" data-act="mark-now">1번 줄 표시</button><button type="button" class="btn main" data-act="gap-done">표시 마침</button>';
    nowLine = 0; follow();
  },

  clip(c) {
    const j = cj(c.id);
    bar(c.name, '클립 판정');
    main.innerHTML = `<h1>이 영상을 쓸 수 있는지 판정합니다</h1>
${c.note ? `<section class="card look"><h3>확인해 볼 곳</h3><p>${esc(c.note)}</p></section>` : ''}
<section class="card"><h3>영상 기준</h3>${D.cq.map((t, i) => crit(t, '', i, j.a[i])).join('')}</section>
<section class="card"><h3>판정</h3><div class="seg" data-g="v">${['사용', '제외'].map(v => seg('cv', v, j.v)).join('')}</div><div id="warn"></div>
<label>메모<textarea data-f="m" placeholder="제외한 까닭, 애매했던 점, 확인해 볼 곳의 답">${esc(j.m)}</textarea></label></section>`;
    foot.hidden = false;
    foot.innerHTML = '<button type="button" class="btn" data-act="open-gap" data-c="' + c.id + '">표시 고치기</button><button type="button" class="btn main" data-act="after-clip">저장하고 다음</button>';
    paintClip(c);
  },

  q(c, v) {
    const q = c.qs[v.i], j = qj(q.id), all = allQ(), no = all.findIndex(x => x.q === q) + 1;
    bar(c.name, `${no} / ${all.length}`);
    const [t0] = q.speech[0] ?? q.screen[0] ?? [0];
    const opt = ([l, t]) => {
      const cls = !j.open ? (j.p === l ? 'pick' : '') : l === q.ok ? 'right' : l === j.p ? 'wrong' : '';
      const say = !j.open ? '' : l === q.ok ? (l === j.p ? '정답, 내 답' : '정답') : l === j.p ? '내 답' : '';
      return `<button type="button" class="opt ${cls}" data-act="pick" data-v="${l}" ${j.open ? 'disabled' : ''}><i>${l}</i><span>${esc(t)}</span><em>${say}</em></button>`;
    };
    main.innerHTML = `<div class="dots line" style="--n:${c.qs.length}" aria-label="이 영상의 문항">${c.qs.map((x, i) => `<button type="button" data-act="open-q" data-c="${c.id}" data-i="${i}" class="${qFull(x) ? 'full' : qPart(x) ? 'part' : ''} ${i === v.i ? 'cur' : ''}">${i + 1}</button>`).join('')}</div>
<p class="stem">${esc(q.stem)}</p>
<button type="button" class="seek" data-act="seek" data-t="${t0}">▶ 관련 구간 재생 ${clock(t0)}</button>
<div class="opts">${q.opts.map(opt).join('')}</div>
${j.open ? judged(c, q, j) : ''}`;
    foot.hidden = false;
    foot.innerHTML = `<button type="button" class="btn" data-act="prev">이전</button>${j.open ? '<button type="button" class="btn main" data-act="after-q">저장하고 다음 문제</button>' : `<button type="button" class="btn main" data-act="check" ${j.p ? '' : 'disabled'}>정답 확인</button>`}`;
    if (j.open) { paintQ(q); fillPics(); }
  },

  result() {
    bar('결과', `검수자 ${who}`);
    const all = allQ(), solved = all.filter(x => S.q[x.q.id]?.open), right = solved.filter(x => S.q[x.q.id].p === x.q.ok);
    const left = all.filter(x => !qFull(x.q)), odd = all.filter(x => S.q[x.q.id] && qFull(x.q) && qWarn(x.q, S.q[x.q.id]).length), pc = all.filter(x => S.q[x.q.id]?.pc);
    const dots = list => `<div class="dots">${list.map(x => `<button type="button" data-act="open-q" data-c="${x.c.id}" data-i="${x.i}" class="${qPart(x.q) ? 'part' : ''}" aria-label="${esc(x.c.name)} ${x.i + 1}번">${all.indexOf(x) + 1}</button>`).join('')}</div>`;
    const part = (t, list, note) => list.length ? `<section class="card"><h3>${t} ${list.length}개</h3>${note ? `<p class="sub">${note}</p>` : ''}${dots(list)}</section>` : '';
    main.innerHTML = `<section class="card"><h3>진행</h3><div class="kv">
<span>공백 표시</span><b>${D.clips.filter(gDone).length} / ${D.clips.length}</b><span>클립 판정</span><b>${D.clips.filter(cFull).length} / ${D.clips.length}</b>
<span>문항 판정</span><b>${all.length - left.length} / ${all.length}</b><span>문제 풀이</span><b>${solved.length}개 중 ${right.length}개 맞힘</b></div></section>
<section class="card"><h3>결과 보내기</h3><p class="sub">파일을 카카오톡 「나와의 채팅」이나 메일로 보내 PC에서 받습니다. 중간에 보내 두면 기록을 잃지 않습니다.</p>
<button type="button" class="btn main wide" data-act="share">결과 파일 보내기</button><button type="button" class="btn wide" data-act="copy">글로 복사하기</button></section>
${part('다시 볼 문항', odd, '기준과 판정이 서로 맞지 않습니다.')}${part('PC에서 다시 볼 문항', pc, '')}${part('아직 남은 문항', left, '')}
<section class="card"><details><summary>저장한 결과 불러오기</summary><p>다른 기기에서 이어서 할 때 씁니다. 지금 이 기기의 검수자 ${who} 기록은 불러온 내용으로 바뀝니다.</p><p><input type="file" accept=".txt,.json,text/plain" id="file"></p></details></section>
<button type="button" class="btn wide" data-act="switch">검수자 바꾸기</button>`;
  },
};

const seg = (act, v, on, label) => `<button type="button" data-act="${act}" data-v="${v}" class="${on === v ? 'on' : ''} ${v === NO || v === '제외' || v === '폐기' ? 'neg' : ''}" aria-pressed="${on === v}">${label ?? v}</button>`;
const crit = (t, help, i, val) => `<div class="crit"><p>${esc(t)}</p><div class="seg" data-g="${i}">${seg('yn', YES, val, '예')}${seg('yn', NO, val, '아니오')}</div>${help ? `<p class="sub">${esc(help)}</p>` : ''}</div>`;
const press = (g, v) => $$('button', g).forEach(b => { const on = b.dataset.v === v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });

function judged(c, q, j) {
  const good = j.p === q.ok;
  const ev = q.speech.map(([t, s]) => `<div class="ev"><b>말</b><p>「${esc(s)}」</p><button type="button" class="seek" data-act="seek" data-t="${t}">▶ ${clock(t)}부터 듣기</button></div>`).join('')
    + q.screen.map(([t, s, p]) => `<div class="ev"><b>화면</b><p>${esc(s)}</p><button type="button" class="framebtn" data-act="zoom" data-p="${p}" aria-label="화면 크게 보기"><img class="frame" data-p="${p}" alt="${clock(t)} 화면"></button><button type="button" class="seek" data-act="seek" data-t="${t}">▶ ${clock(t)} 화면 보기</button></div>`).join('');
  return `<div class="res ${good ? 'good' : 'bad'}" id="res">${good ? '맞혔습니다.' : `정답은 ${q.ok}입니다.`} 이제 문항을 판정합니다.</div>
<section class="card"><h3>정답의 근거</h3>${ev}</section>
${q.note ? `<section class="card look"><h3>확인해 볼 곳</h3><p>${esc(q.note)}</p></section>` : ''}
${q.memo.length ? `<section class="card"><details><summary>문항을 만든 쪽의 메모</summary>${q.memo.map(([a, b]) => `<p><b>${esc(a)}</b><br>${esc(b)}</p>`).join('')}</details></section>` : ''}
<section class="card"><h3><span class="tag">${q.kind}</span>문항 기준</h3>
<div class="modes"><span class="sub">나눠서 들어 보기</span><div class="seg">${seg('mode', 'both', mode, '함께')}${seg('mode', 'audio', mode, '소리만')}${seg('mode', 'screen', mode, '화면만')}</div></div>
${needs(q).map(i => crit(D.q[i], i === 2 ? HELP3[q.kind] ?? HELP3.기타 : HELP[i], i, j.a[i])).join('')}
<label class="chk"><input type="checkbox" data-f="pc" ${j.pc ? 'checked' : ''}>글씨가 휴대폰이라 작은 것 같습니다. PC에서 다시 봅니다.</label></section>
<section class="card"><h3>판정</h3><div class="seg" data-g="v">${['채택', '인용 수정', '폐기'].map(v => seg('qv', v, j.v)).join('')}</div><div id="warn"></div>
<label id="fix">고친 인용<textarea data-f="x" placeholder="들리는 그대로 적습니다">${esc(j.x)}</textarea></label>
<label>메모<textarea data-f="m" placeholder="폐기한 까닭, 애매했던 점, 확인해 볼 곳의 답">${esc(j.m)}</textarea></label></section>`;
}
function paintQ(q) {
  const j = qj(q.id);
  press($('[data-g=v]'), j.v);
  $('#fix').hidden = j.v !== '인용 수정';
  $('#warn').innerHTML = qWarn(q, j).map(w => `<p class="warn">${w}</p>`).join('');
  const d = $('.dots .cur');
  d.classList.toggle('full', qFull(q)); d.classList.toggle('part', !qFull(q));
}
function paintClip(c) {
  const j = cj(c.id);
  press($('[data-g=v]'), j.v);
  $('#warn').innerHTML = j.v === '사용' && j.a.includes(NO) ? '<p class="warn">「아니오」가 있으면 「제외」입니다.</p>' : '';
}
function fillPics() {
  $$('img[data-p]').forEach(i => picture(i.dataset.p).then(u => { i.src = u; }).catch(() => { i.alt = '화면을 받지 못했습니다.'; }));
}

/* 1단계 줄 표시 */
let nowLine = 0, held = 0;
const lineHtml = (g, t, s, n) => {
  const on = g.m.includes(n);
  return `<li data-n="${n}" class="${on ? 'on' : ''}"><button type="button" class="say" data-act="say" data-t="${t}"><small>${n}번, ${clock(t)}</small>${esc(s)}</button><button type="button" class="mark" data-act="mark" data-n="${n}" aria-pressed="${on}" aria-label="${n}번 줄 표시"><i>${on ? '○' : '표시'}</i></button>${on ? `<input data-f="n" data-n="${n}" value="${esc(g.n[n] ?? '')}" placeholder="화면에서 찾은 내용 (선택)">` : ''}</li>`;
};
function toggleLine(n) {
  const c = clipOf(V.c), g = gap(c.id), at = g.m.indexOf(n);
  if (at < 0) { g.m.push(n); g.m.sort((a, b) => a - b); } else g.m.splice(at, 1);
  save();
  const li = $(`.lines li[data-n="${n}"]`), [t, s] = c.lines[n - 1], now = li.classList.contains('now');
  li.outerHTML = lineHtml(g, t, s, n);
  if (now) $(`.lines li[data-n="${n}"]`).classList.add('now');
  $('#top span').textContent = `표시 ${g.m.length}개`;
  paintNow();
}
function paintNow() {
  const b = $('[data-act=mark-now]');
  if (b) b.textContent = `${nowLine}번 줄 ${gap(V.c).m.includes(nowLine) ? '표시 취소' : '표시'}`;
}
function follow() {
  if (V.v !== 'gap') return;
  const c = clipOf(V.c), t = video.currentTime + 0.35;
  let n = 1;
  c.lines.forEach(([s], i) => { if (s <= t) n = i + 1; });
  if (n === nowLine) return;
  nowLine = n;
  $$('.lines li').forEach(li => li.classList.toggle('now', +li.dataset.n === n));
  paintNow();
  if (!video.paused && Date.now() - held > 4000) $('.lines li.now')?.scrollIntoView({ block: 'start' });
}
video.addEventListener('timeupdate', () => {
  follow();
  $('#cover-time').textContent = `${clock(video.currentTime)} / ${clock(video.duration || 0)}`;
});
for (const e of ['touchmove', 'wheel']) addEventListener(e, () => { held = Date.now(); }, { passive: true });

/* ---------- 순서 ---------- */
function nextStep() {
  const g = D.clips.find(c => !gDone(c));
  if (g) return { v: { v: 'gap', c: g.id }, title: `공백 표시: ${g.name}`, sub: '화면을 봐야 아는 말에 표시합니다.' };
  const k = D.clips.find(c => !cFull(c));
  if (k) return { v: { v: 'clip', c: k.id }, title: `클립 판정: ${k.name}`, sub: '이 영상을 쓸 수 있는지 판정합니다.' };
  const q = allQ().find(x => !qFull(x.q));
  return q && { v: { v: 'q', c: q.c.id, i: q.i }, title: `문제 풀이: ${q.c.name} ${q.i + 1}번`, sub: '문제를 풀고 정답을 확인한 뒤 문항을 판정합니다.' };
}
async function openQ(c, i) {
  const left = D.clips.filter(x => !gDone(x) || !cFull(x));
  if (left.length && !S.early) {
    const a = await ask(`문항을 먼저 보면 공백 표시에 영향을 줍니다. 1단계가 남은 영상이 ${left.length}개 있습니다.`, [['1단계 이어서 하기', 'gap', 'main'], ['그래도 문항 보기', 'q']]);
    if (a === 'gap') { const n = nextStep(); go(n.v); return; }
    if (a !== 'q') return;
    S.early = true; save();
  }
  tab = 'q';
  go({ v: 'q', c, i: i ?? Math.max(0, clipOf(c).qs.findIndex(q => !qFull(q))) }, V.v === 'q');
}
function stepQ(d) {
  const all = allQ(), at = all.findIndex(x => x.c.id === V.c && x.i === V.i) + d;
  if (at < 0) return toast('첫 문항입니다.');
  if (at >= all.length) return go({ v: 'result' });
  go({ v: 'q', c: all[at].c.id, i: all[at].i }, true);
}
function ask(text, buttons) {
  const d = $('#ask');
  $('p', d).textContent = text;
  $('div', d).innerHTML = buttons.map(([t, v, c]) => `<button type="button" class="btn ${c ?? ''}" value="${v}">${esc(t)}</button>`).join('');
  return new Promise(ok => {
    d.returnValue = '';
    $$('button', d).forEach(b => { b.onclick = () => d.close(b.value); });
    d.onclose = () => ok(d.returnValue);
    d.showModal();
  });
}
let tt;
function toast(s, ms = 2200) { const t = $('#toast'); t.textContent = s; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => { t.hidden = true; }, ms); }

/* ---------- 결과 ---------- */
function pack() {
  const row = a => a.map(x => x || '-').join(''), o = { f: 'clip-review-1', r: who, at: new Date().toISOString(), early: S.early, g: {}, c: {}, q: {} };
  for (const c of D.clips) {
    const g = S.g[c.id], j = S.c[c.id];
    if (g && (g.m.length || g.done)) o.g[c.id] = { done: g.done, m: g.m, n: Object.fromEntries(Object.entries(g.n).filter(([k, v]) => v.trim() && g.m.includes(+k))) };
    if (j && (j.v || j.m || j.a.some(Boolean))) o.c[c.id] = { a: row(j.a), v: j.v, m: j.m.trim() };
    for (const q of c.qs) {
      const k = S.q[q.id];
      if (k?.p) o.q[q.id] = { p: k.open ? k.p : '', a: row(k.a), v: k.v, x: k.v === '인용 수정' ? k.x.trim() : '', m: k.m.trim(), pc: k.pc ? 1 : 0 };
    }
  }
  return JSON.stringify(o);
}
function unpack(text) {
  const o = JSON.parse(text), row = (a, n) => Array.from({ length: n }, (_, i) => ('01'.includes(a[i]) ? a[i] : ''));
  if (o.f !== 'clip-review-1') throw new Error('형식');
  const s = blank();
  s.early = !!o.early;
  for (const [k, v] of Object.entries(o.g)) s.g[k] = { m: v.m, n: v.n ?? {}, done: !!v.done };
  for (const [k, v] of Object.entries(o.c)) s.c[k] = { a: row(v.a, 5), v: v.v, m: v.m, hand: true };
  for (const [k, v] of Object.entries(o.q)) if (v.p) s.q[k] = { p: v.p, open: true, a: row(v.a, 5), v: v.v, x: v.x, m: v.m, pc: !!v.pc, hand: !!v.v };
  return [o.r, s];
}
const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`; };
async function share() {
  const file = new File([pack()], `검수결과_${who}_${stamp()}.txt`, { type: 'text/plain' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  toast('결과 파일을 내려받았습니다.');
}
async function prefetch(b) {
  b.disabled = true;
  if (!await store()) { toast('이 브라우저에서는 미리 받을 수 없습니다.'); b.disabled = false; return; }
  try {
    for (const [i, c] of D.clips.entries()) {
      await grab(c.video, p => { b.textContent = `받는 중 ${i + 1} / ${D.clips.length} (${Math.round(p * 100)}%)`; });
      for (const p of new Set(c.qs.flatMap(q => q.screen.map(s => s[2])))) await grab(p);
    }
    b.textContent = '영상을 모두 받았습니다';
  } catch { b.disabled = false; b.textContent = '영상 이어서 받기'; toast('연결이 끊겼습니다. 다시 눌러 주세요.'); }
}

/* ---------- 누르기 ---------- */
const ACT = {
  who: b => { openStore(b.dataset.v); tab = 'gap'; go({ v: 'home' }, true); },
  home: () => go({ v: 'home' }),
  tab: b => { tab = b.dataset.v; const y = scrollY; VIEWS.home(); scrollTo({ top: y, behavior: 'instant' }); },
  next: () => { const n = nextStep(); n.v.v === 'q' ? openQ(n.v.c, n.v.i) : go(n.v); },
  'open-gap': b => { const c = clipOf(b.dataset.c); tab = 'gap'; go({ v: V.v === 'home' && gDone(c) && !cFull(c) ? 'clip' : 'gap', c: c.id }); },
  'open-q': b => openQ(b.dataset.c, b.dataset.i === undefined ? undefined : +b.dataset.i),
  result: () => go({ v: 'result' }),
  say: b => { held = 0; seek(+b.dataset.t - 0.3); },
  mark: b => toggleLine(+b.dataset.n),
  'mark-now': () => toggleLine(nowLine),
  'gap-done': async () => {
    const g = gap(V.c);
    if (!g.m.length && await ask('표시한 줄이 없습니다. 그대로 마칠까요?', [['계속 표시하기', '', 'main'], ['표시 없이 마치기', 'ok']]) !== 'ok') return;
    g.done = true; save(); go({ v: 'clip', c: V.c });
  },
  yn: b => {
    const g = b.closest('[data-g]'), i = +g.dataset.g, c = clipOf(V.c), v = b.dataset.v;
    if (V.v === 'clip') {
      const j = cj(c.id);
      j.a[i] = v; press(g, v);
      if (!j.hand && j.a.every(Boolean)) j.v = j.a.includes(NO) ? '제외' : '사용';
      save(); paintClip(c);
    } else {
      const q = c.qs[V.i], j = qj(q.id);
      j.a[i] = v; press(g, v);
      if (!j.hand) j.v = autoVerdict(q, j);
      save(); paintQ(q);
    }
  },
  cv: b => { const j = cj(V.c); j.v = b.dataset.v; j.hand = true; save(); paintClip(clipOf(V.c)); },
  qv: b => { const q = clipOf(V.c).qs[V.i], j = qj(q.id); j.v = b.dataset.v; j.hand = true; save(); paintQ(q); },
  'after-clip': () => {
    if (!cFull(clipOf(V.c))) return toast('아직 고르지 않은 칸이 있습니다.');
    const n = nextStep();
    if (n && n.v.v !== 'q') return go(n.v);
    tab = 'q'; go({ v: 'home' }); toast('1단계를 모두 마쳤습니다.');
  },
  pick: b => { const j = qj(clipOf(V.c).qs[V.i].id); if (j.open) return; j.p = b.dataset.v; save(); $$('.opt').forEach(o => o.classList.toggle('pick', o === b)); $('[data-act=check]').disabled = false; },
  check: () => { const j = qj(clipOf(V.c).qs[V.i].id); j.open = true; save(); VIEWS.q(clipOf(V.c), V); $('#res').scrollIntoView({ block: 'start' }); },
  prev: () => stepQ(-1),
  'after-q': () => { const q = clipOf(V.c).qs[V.i]; if (!qFull(q)) toast('빈 칸을 남기고 넘어갑니다.'); stepQ(1); },
  seek: b => seek(+b.dataset.t - 3),
  mode: b => setMode(b.dataset.v),
  'cover-play': () => { video.paused ? video.play().catch(() => {}) : video.pause(); },
  'reload-video': () => setClip(clipOf(V.c)),
  zoom: async b => { const i = $('#zoom img'); i.src = await picture(b.dataset.p); $('#zoom>div').classList.remove('big'); $('#zoom').hidden = false; },
  'zoom-close': () => { $('#zoom').hidden = true; },
  share,
  copy: async () => { try { await navigator.clipboard.writeText(pack()); toast('복사했습니다.'); } catch { toast('복사하지 못했습니다. 결과 파일 보내기를 써 주세요.'); } },
  prefetch,
  switch: () => go({ v: 'who' }),
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b && !b.disabled) ACT[b.dataset.act]?.(b);
});
$('#zoom>div').addEventListener('click', e => e.currentTarget.classList.toggle('big'));
main.addEventListener('input', e => {
  const f = e.target.dataset.f;
  if (!f) return;
  if (V.v === 'gap') gap(V.c).n[e.target.dataset.n] = e.target.value;
  else if (V.v === 'clip') cj(V.c).m = e.target.value;
  else {
    const q = clipOf(V.c).qs[V.i], j = qj(q.id);
    j[f] = f === 'pc' ? e.target.checked : e.target.value;
    if (f === 'x') paintQ(q);
  }
  save();
});
main.addEventListener('change', async e => {
  if (e.target.id !== 'file' || !e.target.files[0]) return;
  try {
    const [r, s] = unpack(await e.target.files[0].text());
    if (r !== who) return toast(`검수자 ${r}의 결과입니다. 검수자를 바꾼 뒤 불러와 주세요.`, 4000);
    if (await ask(`이 기기의 검수자 ${who} 기록을 불러온 내용으로 바꿉니다.`, [['바꾸기', 'ok', 'main'], ['그만두기', '']]) !== 'ok') return;
    S = s; save(); go({ v: 'home' }); toast('불러왔습니다.');
  } catch { toast('결과 파일을 읽지 못했습니다.'); }
});
main.addEventListener('submit', e => { e.preventDefault(); start(new FormData(e.target).get('code')); });

/* ---------- 시작 ---------- */
async function start(raw) {
  const code = String(raw ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!code) return VIEWS.lock();
  main.innerHTML = '<p class="center">자료를 여는 중입니다.</p>';
  try { await unlock(code); } catch (e) {
    VIEWS.lock();
    return toast(e.name === 'OperationError' ? '접속 코드가 맞지 않습니다.' : '자료를 받지 못했습니다. 연결을 확인해 주세요.', 4000);
  }
  box.set('clip-review:code', code);
  const w = box.get('clip-review:who');
  if (!w) return go({ v: 'who' }, true);
  openStore(w);
  const v = history.state?.v && VIEWS[history.state.v] ? history.state : { v: 'home' };
  if (v.v === 'q') tab = 'q';
  go(v, true);
  store().then(async c => {  // 새 자료로 바뀌면 옛 자료는 지운다
    if (!c) return;
    const live = new Set([CFG.data, ...D.clips.flatMap(x => [x.video, ...x.qs.flatMap(q => q.screen.map(s => s[2]))])].map(p => new URL(p, location.href).href));
    for (const r of await c.keys()) if (!live.has(r.url)) c.delete(r);
  }).catch(() => {});
}
start(new URLSearchParams(location.hash.slice(1)).get('k') || box.get('clip-review:code'));
