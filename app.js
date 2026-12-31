// 未来のポータル（テスト）の枠（status-web-0.3.2）: ログインして、窓口が返した「その人が見てよい画面」だけを動かす。
//   ここ（公開される分）には、画面の名前・中身・数を書かない。どの画面を返すかは、窓口が毎回決める。
//   アドレスの ?v=（開きたい画面）と ?as=（見え方を試す・管理者だけ）は、だれでも打ち替えられる値。そのまま窓口に渡すだけで、ここでは信じない。
//   窓口が返す画面の台本は、決まった1つのアドレスの窓口が作った物だけ。blob の台本として動かす（文書の中に字で差し込まない）。
//   返った中身は端末に残さない（残すのは7日の札だけ）。字は textContent で出す。
(function () {
  'use strict';
  var BUILD = 'status-web-0.3.2';
  var CFG = window.APP_CONFIG || {}, L = window.StatusLogin;
  var SESSION_KEY = 'status-session-v1', WANT_KEY = 'status-want-v1', DEPTH_KEY = 'status-depth-v1';
  var $ = function (id) { return document.getElementById(id); };
  var session = '', clientId = '', bee = null, waiting = '', dom = false, tries = 0;
  var depth = 0; try { depth = Number(sessionStorage.getItem(DEPTH_KEY)) || 0; sessionStorage.removeItem(DEPTH_KEY); } catch (_) { depth = 0; } // ほかの画面から来たときの歩数（「ひとつ前に戻る」を押せるようにする）
  var guide = new URLSearchParams(location.search).get('guide') === '1';
  var PERF = window.__status = { build: BUILD, api: '', screens: '', calls: [], openMs: null };

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function word(s) { return /^[a-z]{1,8}$/.test(s || '') ? s : ''; }
  function want() { var p = new URLSearchParams(location.search); return { v: word(p.get('v')), as: word(p.get('as')), f: 3 }; } // f＝この枠の形（3＝上半分とカードを出せる）
  function addr(v, as) { var q = []; if (word(v)) q.push('v=' + v); if (word(as)) q.push('as=' + as); return location.pathname + (q.length ? '?' + q.join('&') : ''); }

  // ---------------- 窓口 ----------------
  async function call(action, data) {
    if (!CFG.gasUrl) throw new Error('窓口のアドレスが設定されていません（公開の準備の前）。');
    var ctl = new AbortController(), stop = setTimeout(function () { ctl.abort(); }, 30000), t0 = performance.now();
    try {
      var res = await fetch(CFG.gasUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: action, data: data || {}, session: session }), signal: ctl.signal, credentials: 'omit', cache: 'no-store' });
      var j = await res.json();
      PERF.calls.push({ action: action, ms: Math.round(performance.now() - t0) });
      if (j && j.version) PERF.api = String(j.version).slice(0, 40);
      if (!j || !j.ok) { var e = new Error((j && j.message) || '処理を完了できませんでした。'); e.code = (j && j.code) || 'ERROR'; throw e; }
      return j.data;
    } catch (err) {
      if (err && err.name === 'AbortError') { err = new Error('窓口の返事が30秒ありませんでした。'); err.code = 'NET'; }
      else if (err && !err.code && (err.name === 'TypeError' || err.name === 'SyntaxError')) { err = new Error('窓口につながりませんでした。通信を確かめてください。'); err.code = 'NET'; }
      throw err;
    } finally { clearTimeout(stop); }
  }

  // ---------------- 待ち・ログインの札 ----------------
  /** 画面の中身がまだ無い間は、上の帯の移動の釦と切り替えを出さない */
  function gate(on) {
    document.documentElement.classList.toggle('gated', on);
    if (bee) { bee.end(); bee = null; } waiting = '';
    $('gate').textContent = ''; $('gate').hidden = !on;
    [$('toTop'), $('gd'), $('back'), $('seg')].forEach(function (b) { b.hidden = on; });
  }
  function wait(text) {
    gate(true); waiting = text;
    if (window.Mitsubachi) bee = Mitsubachi.wait($('gate'), { text: text });
    else if (dom) $('gate').appendChild(el('p', '', text));
  }
  /** 止まったときの札。絵の部品がまだ来ていなくても、「もう一度」の釦は必ず出す */
  function halt(title, text) {
    gate(true);
    if (window.Mitsubachi) return Mitsubachi.error($('gate'), { title: title, text: text, retryLabel: 'もう一度', onRetry: load });
    var c = el('div', 'lcard'), b = el('button', 'go', 'もう一度'); b.type = 'button'; b.onclick = load;
    c.appendChild(el('h1', '', title)); c.appendChild(el('p', '', text)); c.appendChild(b); $('gate').appendChild(c);
  }
  document.addEventListener('DOMContentLoaded', function () { dom = true; if (waiting) wait(waiting); }); // 待ちの部品は、窓口を呼んだ後に来る。来てから絵を出す
  function forget() { session = ''; try { localStorage.removeItem(SESSION_KEY); } catch (_) { /* 無くてよい */ } }
  function showLogin(msg) {
    window.scrollTo(0, 0); // 使っている途中で切れたとき、札が上に見えるように
    gate(true); band(); $('who').textContent = ''; $('asInfo').textContent = ''; $('logout').hidden = true; $('asBox').hidden = true; $('asSel').replaceChildren();
    var c = el('section', 'lcard'); c.appendChild(el('h1', '', 'Aコープ業務ポータル（テスト）')); c.appendChild(el('p', '', '会社の Google のアカウントでログインします。'));
    var err = el('p', 'err', msg || ''); err.id = 'loginErr'; err.setAttribute('role', 'alert');
    if (CFG.dev && Array.isArray(CFG.devAccounts)) {
      var d = el('div', 'dev2'); CFG.devAccounts.forEach(function (a) { var b = el('button', 'go', a.label); b.type = 'button'; b.dataset.acc = a.key; b.onclick = function () { start(a.token); }; d.appendChild(b); }); c.appendChild(d);
    } else {
      var adv = L.inAppAdvice(L.detectBrowser(navigator.userAgent, navigator.standalone === true));
      if (adv) c.appendChild(advice(adv));
      else { var g = el('button', 'go', 'Google でログイン'); g.type = 'button'; g.id = 'googleLogin'; g.onclick = function () { g.disabled = true; googleLogin().catch(function (e) { err.textContent = e.message; }).then(function () { g.disabled = false; }); }; c.appendChild(g); }
    }
    c.appendChild(err); c.appendChild(el('p', 'cred', '生成物の作成にAIを利用しています。')); $('gate').appendChild(c);
  }
  /** LINE などのアプリの中の画面: Google のログインは通らないので、ふだんのブラウザで開き直してもらう */
  function advice(a) {
    var box = el('div', 'adv'); box.appendChild(el('p', '', a.text));
    var here = location.origin + addr(want().v, ''), b = el('button', 'go', a.action === 'copy' ? 'アドレスを写す' : a.browser + ' で開く'); b.type = 'button';
    b.onclick = function () {
      if (a.action === 'line') location.href = here + (here.indexOf('?') > 0 ? '&' : '?') + 'openExternalBrowser=1';
      else if (a.action === 'chrome') location.href = L.chromeIntentUrl(here);
      else navigator.clipboard.writeText(here).then(function () { b.textContent = '写した。' + a.browser + ' に貼って開く'; }, function () { b.textContent = here; });
    };
    box.appendChild(b); return box;
  }

  // ---------------- ログイン（ほかの画面と同じ形） ----------------
  async function googleLogin() {
    if (!clientId) clientId = (await call('bootstrap')).clientId;
    if (!clientId) throw new Error('ログインの設定（Client ID）が窓口にありません。');
    var m = L.chooseMode({ ua: navigator.userAgent, standalone: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true, redirectUri: CFG.oauthRedirectUri, origin: location.origin, hasUnsaved: false });
    if (m.mode === 'redirect') { // 戻り先のアドレスには ?v= が付かないので、行く前に控える
      var st = L.randomState(crypto); L.rememberState(localStorage, st, Date.now());
      try { localStorage.setItem(WANT_KEY, JSON.stringify({ v: want().v, as: want().as, guide: guide })); } catch (_) { /* 控えられなければ、いちばん上の画面から */ }
      location.assign(L.buildRedirectUrl(clientId, CFG.oauthRedirectUri, st)); return;
    }
    await new Promise(function (ok, ng) { if (window.google && google.accounts && google.accounts.oauth2) return ok(); var s = el('script'); s.src = 'https://accounts.google.com/gsi/client'; s.onload = function () { ok(); }; s.onerror = function () { ng(new Error('Google のログインの部品を読めませんでした。通信を確かめてください。')); }; document.head.appendChild(s); });
    google.accounts.oauth2.initTokenClient({ client_id: clientId, scope: 'openid email profile', prompt: 'select_account',
      callback: function (r) { if (r && r.access_token) start(r.access_token); else $('loginErr').textContent = 'ログインできませんでした。もう一度お試しください。'; },
      error_callback: function (e) { $('loginErr').textContent = e && e.type === 'popup_failed_to_open' ? 'ログインの窓が開けませんでした。ブラウザの「ポップアップを止める」を外してから、もう一度押してください。' : 'ログインを止めました。'; } }).requestAccessToken();
  }
  async function start(token) {
    var p = call('startSession', Object.assign({ accessToken: token }, want())); wait('ログインしています…');
    try {
      var d = await p;
      session = String(d.session);
      try { localStorage.setItem(SESSION_KEY, JSON.stringify({ token: session, exp: d.expiresAt })); } catch (_) { /* 残せない端末では、開いている間だけ */ }
      show(d);
    } catch (e) { showLogin(e.message); }
  }
  function resume() {
    if (/access_token|error/.test(location.hash)) {
      var got = L.consumeRedirect(location.hash, localStorage, Date.now()), w = {};
      try { w = JSON.parse(localStorage.getItem(WANT_KEY) || '{}') || {}; localStorage.removeItem(WANT_KEY); } catch (_) { w = {}; }
      guide = guide || w.guide === true;
      history.replaceState(null, '', addr(w.v, w.as));
      back = true;
      if (got && got.accessToken) return start(got.accessToken);
      if (got && got.error) return showLogin('ログインできませんでした。もう一度お試しください。');
    }
    var s = null; try { s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch (_) { s = null; }
    if (!s || typeof s.token !== 'string' || !(s.exp > Date.now() + 60000)) return showLogin();
    session = s.token; load();
  }
  async function load() {
    var p = call('getScreen', want()); wait('画面を開いています…');
    try { show(await p); }
    catch (e) {
      if (e.code === 'SESSION' || e.code === 'DENIED') { forget(); return showLogin(e.message); }
      if (e.code === 'NET' && tries < 2) { tries++; wait('もう一度つないでいます…'); setTimeout(load, 3000); return; }
      tries = 0; halt('開けませんでした', e.message);
    }
  }

  // ---------------- 新しい版（GitHub Pages は、前の画面を最大10分覚えさせる。ver.js を毎回ちがうアドレスで読んで比べる） ----------------
  var touched = false, back = false, leaving = false; // 何か押した後・ログインの戻りの直後は、勝手に読み直さない
  ['pointerdown', 'keydown'].forEach(function (k) { window.addEventListener(k, function () { touched = true; }, { capture: true, once: true }); });
  function verCheck() { var s = el('script'); s.src = 'ver.js?t=' + Date.now(); s.onload = s.onerror = function () { s.remove(); }; document.head.appendChild(s); }
  window.__statusVer = function (v) {
    if (typeof v !== 'string' || v === BUILD) return;
    var once = false; try { once = sessionStorage.getItem('status-ver') !== v; sessionStorage.setItem('status-ver', v); } catch (_) { once = false; }
    if (once && !touched && !back) { location.reload(); return; }
    note('新しい版があります。', '読み直す', function () { location.reload(); });
  };
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') verCheck(); });
  window.addEventListener('pageshow', function (e) { if (!e.persisted) return; if (leaving) location.reload(); else verCheck(); }); // ほかの画面へ行った後に「戻る」で前の姿のまま出てきたら、待ちの札が残るので開き直す
  setInterval(verCheck, 20 * 60 * 1000);
  function note(text, label, fn) { $('noteT').textContent = text; $('noteX').textContent = label; $('noteX').onclick = fn; $('note').hidden = false; }

  // ---------------- 窓口が返した画面を動かす ----------------
  /** いちばん下の行の字。字は窓口が決める */
  function band(b) { $('bandT').textContent = (b && b.text) || ''; }
  function show(d) {
    PERF.screens = String(d.build || '').slice(0, 40);
    gate(false);
    band(d.band);
    var as = d.me.as || '';
    $('who').textContent = d.me.email + '（' + d.me.roleLabel + '）'; $('logout').hidden = false;
    if (d.notice) note(d.notice, '閉じる', function () { $('note').hidden = true; });
    if (d.me.po) { $('asBox').hidden = false; $('asSel').replaceChildren.apply($('asSel'), d.me.po.list.map(function (o) { return new Option(o[1], o[0], false, o[0] === as); })); $('asInfo').textContent = d.me.po.info; } // 選ぶ物の字も窓口から（枠には書かない）
    if (d.closed) { gate(true); var c = el('section', 'lcard'); c.appendChild(el('h1', '', d.closed.title)); c.appendChild(el('p', '', d.closed.text)); $('gate').appendChild(c); PERF.openMs = Math.round(performance.now()); return; } // まだ開けない人: 台本も数もカードも届いていない
    var css = el('style'); css.textContent = String(d.css); document.head.appendChild(css);
    // away＝いま持っていない数がある画面の名前。そこへ行くときは、窓口から取り直す
    window.StatusHost = Object.freeze({ cards: d.cards, nums: d.nums, below: d.below, ask: function (k) { return call('getNums', { k: k, as: as }).then(function (r) { return r.parts; }, function (e) { if (e.code === 'SESSION' || e.code === 'DENIED') { forget(); showLogin(e.message); } throw e; }); }, view: d.view, away: d.away || [], addr: function (v) { return addr(v, as); }, depth: depth, open: function (v, n) { leaving = true; try { sessionStorage.setItem(DEPTH_KEY, String(n || 0)); } catch (_) { /* 無くてよい */ } wait('画面を開いています…'); location.assign(addr(v, as)); }, ver: [BUILD, PERF.api, PERF.screens].join('・') });
    var url = URL.createObjectURL(new Blob([String(d.js)], { type: 'text/javascript;charset=utf-8' })), s = el('script');
    s.onload = function () { URL.revokeObjectURL(url); PERF.openMs = Math.round(performance.now()); if (guide) { guide = false; $('gd').click(); } };
    s.onerror = function () { URL.revokeObjectURL(url); showLogin('画面を動かせませんでした。ブラウザを新しくしてから、もう一度開いてください。'); };
    s.src = url; document.body.appendChild(s);
  }
  $('asSel').addEventListener('change', function (e) { location.assign(addr(want().v, e.target.value)); });
  $('logout').addEventListener('click', function () { var p = call('endSession').catch(function () { /* 札を捨てるだけでよい */ }); forget(); p.then(function () { location.assign(addr(want().v, '')); }); });
  resume(); verCheck();
})();
