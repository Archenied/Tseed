/* ================= Tseed app ================= */
(() => {
  'use strict';

  const PASSAGES = window.TSEED_PASSAGES || [];
  const $ = (s) => document.querySelector(s);

  // ---------------- settings + saving ----------------
  const DEFAULTS = { time: 30, customTime: 45, showWpm: false, shadow: false, noMotion: false, punctuation: true };
  const TIME_CHOICES = [15, 30, 60, 120, 'custom', 'unlimited'];
  const STORE_KEY = 'tseed.data.v1';
  const CONSENT_KEY = 'tseed.consent';
  const DECLINED_KEY = 'tseed.declined';   // sessionStorage only: do not ask again this visit

  let settings = { ...DEFAULTS };
  let pb = 0;                // best WPM (whole number)
  let consent = false;       // true = user accepted saving

  function cleanSettings(s) {
    const out = { ...DEFAULTS };
    if (TIME_CHOICES.includes(s.time)) out.time = s.time;
    const ct = Math.round(Number(s.customTime));
    if (ct >= 5 && ct <= 3600) out.customTime = ct;
    for (const k of ['showWpm', 'shadow', 'noMotion', 'punctuation']) {
      if (typeof s[k] === 'boolean') out[k] = s[k];
    }
    return out;
  }

  function load() {
    try {
      consent = localStorage.getItem(CONSENT_KEY) === 'yes';
      if (!consent) return;
      const d = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
      if (d && d.settings) settings = cleanSettings(d.settings);
      if (d && Number.isFinite(d.pb) && d.pb > 0) pb = Math.round(d.pb);
    } catch (e) { consent = false; }
  }

  function save() {
    if (!consent) return;
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ settings, pb })); } catch (e) { /* storage full or blocked */ }
  }

  function setConsent(yes) {
    consent = yes;
    try {
      if (yes) {
        localStorage.setItem(CONSENT_KEY, 'yes');
        save();
      } else {
        localStorage.removeItem(CONSENT_KEY);
        localStorage.removeItem(STORE_KEY);
        sessionStorage.setItem(DECLINED_KEY, '1');
      }
    } catch (e) { /* storage blocked: work for this visit only */ }
    $('#cookie').hidden = true;
    renderSaving();
  }

  // ---------------- DOM ----------------
  const el = {
    track: $('#track'), trackWrap: $('#trackWrap'), shadowTrack: $('#shadowTrack'),
    shadowWrap: $('#shadowWrap'), shadowLabel: $('#shadowLabel'), shadowChip: $('#shadowChip'),
    stage: $('#stage'), input: $('#hiddenInput'), veil: $('#veil'),
    timer: $('#timer'), liveWpm: $('#liveWpm'), liveWpmNum: $('#liveWpmNum'), modeChip: $('#modeChip'),
    results: $('#results'), hints: $('#hints'), imeWarn: $('#imeWarn'),
  };

  // ---------------- test state ----------------
  const T = {
    text: '', typed: [], spans: [], sspans: [],
    cursor: 0, state: 'idle',            // idle | running | done
    start: 0, duration: null,            // seconds, or null = unlimited
    keys: 0, wrongKeys: 0, hits: [],      // hits = times of correct key presses (for live WPM)
    shadowPos: 0, firstPassage: -1, loop: 0,
  };
  let recent = [];       // last passages used, so they don't repeat too soon
  let fxLevel = 0;
  let view = 'test';
  let settingsDirty = false;

  function pickPassage() {
    let idx, tries = 0;
    do { idx = Math.floor(Math.random() * PASSAGES.length); tries++; }
    while (recent.includes(idx) && tries < 50);
    recent.push(idx);
    if (recent.length > Math.min(40, PASSAGES.length - 1)) recent.shift();
    return idx;
  }

  function formatPassage(p) {
    if (settings.punctuation) return p;
    return p.toLowerCase().replace(/[^a-z0-9 ]+/g, '').replace(/\s+/g, ' ').trim();
  }

  function testDuration() {
    if (settings.time === 'unlimited') return null;
    if (settings.time === 'custom') return settings.customTime;
    return settings.time;
  }

  function makeSpan(ch, i, shadow) {
    const s = document.createElement('span');
    s.className = ch === ' ' ? 'ch sp' : 'ch';
    s.textContent = ch === ' ' ? '' : ch;
    if (!shadow) {
      s.style.setProperty('--i', i % 40);
      s.style.setProperty('--j', (i * 7) % 9);
    }
    return s;
  }

  function appendText(str) {
    const from = T.text.length;
    T.text += str;
    const f1 = document.createDocumentFragment(), f2 = document.createDocumentFragment();
    for (let i = from; i < T.text.length; i++) {
      const a = makeSpan(T.text[i], i, false), b = makeSpan(T.text[i], i, true);
      T.spans.push(a); T.sspans.push(b); f1.appendChild(a); f2.appendChild(b);
    }
    el.track.appendChild(f1); el.shadowTrack.appendChild(f2);
  }

  // Timed tests never run out of text: add the next passage when getting close to the end.
  function maybeExtend() {
    if (T.duration === null) return;
    const far = Math.max(T.cursor, T.shadowPos);
    if (T.text.length - far < 80) appendText(' ' + formatPassage(PASSAGES[pickPassage()]));
  }

  function newTest(samePassage) {
    clearInterval(T.loop);
    setFx(0);
    if (!samePassage || T.firstPassage < 0) T.firstPassage = pickPassage();
    T.text = ''; T.typed = []; T.spans = []; T.sspans = [];
    T.cursor = 0; T.state = 'idle'; T.start = 0; T.keys = 0; T.wrongKeys = 0; T.hits = []; T.shadowPos = 0;
    T.duration = testDuration();
    el.track.textContent = ''; el.shadowTrack.textContent = '';
    appendText(formatPassage(PASSAGES[T.firstPassage]));
    maybeExtend();
    settingsDirty = false;

    el.results.hidden = true; el.results.classList.remove('pop');
    el.stage.hidden = false; el.hints.hidden = false;
    el.imeWarn.hidden = true;
    renderBar();
    renderShadowIdle();
    setCursor(true);
    focusInput();
  }

  // ---------------- drawing ----------------
  function setCursor(instant) {
    const prev = el.track.querySelector('.ch.cur');
    if (prev) prev.classList.remove('cur');
    const cur = T.spans[T.cursor];
    if (cur) cur.classList.add('cur');
    positionTracks(instant);
  }

  function positionTracks(instant) {
    const target = T.spans[Math.min(T.cursor, T.spans.length - 1)];
    if (!target) return;
    const center = el.trackWrap.clientWidth * 0.5;
    const x = Math.round(center - (target.offsetLeft + target.offsetWidth / 2));
    const tf = `translate3d(${x}px,0,0)`;
    for (const t of [el.track, el.shadowTrack]) {
      if (instant) {
        t.style.transition = 'none';
        t.style.transform = tf;
        void t.offsetWidth;            // apply now, then bring the slide back
        t.style.transition = '';
      } else {
        t.style.transform = tf;
      }
    }
  }

  function restoreSpan(i) {
    const s = T.spans[i];
    s.className = T.text[i] === ' ' ? 'ch sp' : 'ch';
    s.textContent = T.text[i] === ' ' ? '' : T.text[i];
  }

  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    if (sec < 60) return String(sec);
    return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
  }

  function renderBar() {
    const d = T.duration;
    el.modeChip.textContent = d === null ? 'Unlimited' : (d % 60 === 0 && d >= 60 ? `${d / 60} min` : `${d} seconds`);
    el.timer.textContent = d === null ? '0' : fmtTime(d);
    el.timer.classList.add('idle');
    el.liveWpm.hidden = !settings.showWpm;
    el.liveWpmNum.textContent = '0';
    el.shadowChip.hidden = !(settings.shadow && pb > 0);
    if (!el.shadowChip.hidden) el.shadowChip.textContent = `Shadow PB ${pb}`;
    document.body.classList.toggle('no-motion', settings.noMotion);
  }

  // ---------------- shadow ----------------
  function shadowOn() { return settings.shadow && pb > 0; }

  function renderShadowIdle() {
    el.shadowWrap.hidden = !settings.shadow;
    if (!settings.shadow) return;
    if (pb <= 0) {
      el.shadowLabel.innerHTML = 'Shadow PB: finish one test to make your first PB, then your shadow appears here';
      el.shadowTrack.parentElement.hidden = true;
      return;
    }
    el.shadowTrack.parentElement.hidden = false;
    el.shadowLabel.innerHTML = `<b>PB shadow ${pb} WPM</b> &middot; starts when you start`;
    const c = T.sspans[0];
    if (c) c.classList.add('scur');
  }

  function updateShadow(elapsed) {
    if (!shadowOn()) return;
    const cps = pb * 5 / 60;
    const pos = Math.min(T.text.length, Math.floor(cps * elapsed));
    if (pos !== T.shadowPos) {
      const old = T.sspans[T.shadowPos];
      if (old) old.classList.remove('scur');
      for (let i = T.shadowPos; i < pos; i++) T.sspans[i].classList.add('sdone');
      T.shadowPos = pos;
      const now = T.sspans[pos];
      if (now) now.classList.add('scur');
      maybeExtend();
    }
    const gap = T.shadowPos - T.cursor;
    let msg;
    if (T.duration === null && T.shadowPos >= T.text.length) msg = 'shadow finished the passage';
    else if (gap > 0) msg = `shadow is ${gap} letter${gap === 1 ? '' : 's'} ahead`;
    else if (gap < 0) msg = `you are ${-gap} letter${gap === -1 ? '' : 's'} ahead!`;
    else msg = 'neck and neck!';
    el.shadowLabel.innerHTML = `<b>PB shadow ${pb} WPM</b> &middot; ${msg}`;
  }

  // ---------------- speed effects ----------------
  function levelFor(wpm) { return wpm >= 300 ? 4 : wpm >= 200 ? 3 : wpm >= 150 ? 2 : wpm >= 100 ? 1 : 0; }
  const LEVEL_MIN = [0, 100, 150, 200, 300];

  function setFx(level) {
    if (settings.noMotion || T.state !== 'running') level = 0;
    if (level === fxLevel) return;
    fxLevel = level;
    const b = document.body.classList;
    b.toggle('fx-line', level >= 1);
    b.toggle('fx-screen', level >= 2);
    b.toggle('fx-rainbow', level >= 3);
    b.toggle('fx-wild', level >= 4);
  }

  // live WPM = correct letters typed during the last 5 seconds
  function liveWpm(now, elapsed) {
    while (T.hits.length && now - T.hits[0] > 5000) T.hits.shift();
    if (elapsed < 1) return 0;
    const win = Math.min(5, elapsed);
    return (T.hits.length / 5) / (win / 60);
  }

  // ---------------- the test loop ----------------
  function startTest() {
    T.state = 'running';
    T.start = performance.now();
    el.timer.classList.remove('idle');
    T.loop = setInterval(tick, 50);
  }

  function tick() {
    if (T.state !== 'running') return;
    const now = performance.now();
    const elapsed = (now - T.start) / 1000;
    if (T.duration !== null && elapsed >= T.duration) { finish(T.duration); return; }

    el.timer.textContent = T.duration === null ? fmtTime(elapsed) : fmtTime(Math.ceil(T.duration - elapsed));

    const wpm = liveWpm(now, elapsed);
    if (settings.showWpm) el.liveWpmNum.textContent = String(Math.round(wpm));

    // small "hysteresis": you must drop 8 WPM below a line before the effect turns off
    let lvl = levelFor(wpm);
    if (lvl < fxLevel && wpm > LEVEL_MIN[fxLevel] - 8) lvl = fxLevel;
    setFx(lvl);

    updateShadow(elapsed);
  }

  function typeChar(c) {
    if (T.state === 'done') return;
    if (T.cursor >= T.text.length) return;
    if (T.state === 'idle') startTest();
    const i = T.cursor, s = T.spans[i];
    T.typed[i] = c;
    T.keys++;
    if (c === T.text[i]) {
      s.className = T.text[i] === ' ' ? 'ch sp ok' : 'ch ok';
      T.hits.push(performance.now());
    } else {
      T.wrongKeys++;
      s.className = T.text[i] === ' ' ? 'ch sp bad' : 'ch bad';
      s.textContent = c === ' ' ? '_' : c;          // show the letter YOU typed
    }
    T.cursor++;
    maybeExtend();
    setCursor(false);
    if (T.duration === null && T.cursor >= T.text.length) finish(null);
  }

  function backspace(word) {
    if (T.state !== 'running' || T.cursor === 0) return;
    T.cursor--; T.typed[T.cursor] = undefined; restoreSpan(T.cursor);
    if (word) {
      while (T.cursor > 0 && T.text[T.cursor - 1] !== ' ') {
        T.cursor--; T.typed[T.cursor] = undefined; restoreSpan(T.cursor);
      }
    }
    setCursor(false);
  }

  function finish(fixedSeconds) {
    if (T.state !== 'running') return;
    clearInterval(T.loop);
    const seconds = fixedSeconds !== null ? fixedSeconds : (performance.now() - T.start) / 1000;
    T.state = 'done';
    setFx(0);

    let correct = 0;
    for (let i = 0; i < T.cursor; i++) if (T.typed[i] === T.text[i]) correct++;
    const left = T.cursor - correct;
    const minutes = Math.max(seconds, 0.001) / 60;
    const wpm = Math.round((correct / 5) / minutes);
    const acc = T.cursor ? (correct / T.cursor) * 100 : 0;
    const actual = T.keys ? ((T.keys - T.wrongKeys) / T.keys) * 100 : 0;

    const oldPb = pb;
    const isPb = wpm > pb;
    if (isPb) { pb = wpm; save(); renderPb(); }

    $('#resWpm').textContent = String(wpm);
    $('#resPb').textContent = isPb ? (oldPb > 0 ? `old PB ${oldPb}` : 'your first PB') : `PB ${pb}`;
    $('#newPb').hidden = !isPb;
    $('#resAcc').textContent = fmtPct(acc);
    $('#resActual').textContent = fmtPct(actual);
    $('#resWrong').textContent = String(T.wrongKeys);
    $('#resWrongSub').textContent = `${Math.max(0, T.wrongKeys - left)} fixed, ${left} left wrong`;
    $('#resTime').textContent = seconds < 60 ? `${round1(seconds)}s` : fmtTime(seconds);
    $('#resChars').textContent = `${T.cursor} letters typed, ${correct} right`;

    el.stage.hidden = true; el.hints.hidden = true; el.imeWarn.hidden = true;
    el.results.hidden = false;
    if (!settings.noMotion) { void el.results.offsetWidth; el.results.classList.add('pop'); }
    el.timer.textContent = T.duration === null ? fmtTime(seconds) : '0';
    el.liveWpm.hidden = true;
    if (document.activeElement) document.activeElement.blur();   // no focused button = Space/Enter can't press it
  }

  function round1(n) { return (Math.round(n * 10) / 10).toString(); }
  function fmtPct(n) { return (n >= 99.95 ? '100' : n.toFixed(1)) + '%'; }

  // ---------------- keyboard ----------------
  function isSettingsField(t) {
    return t && t !== el.input && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
  }

  function focusInput() {
    if (view !== 'test' || T.state === 'done') return;
    try { el.input.focus({ preventScroll: true }); } catch (e) { el.input.focus(); }
  }

  document.addEventListener('keydown', (e) => {
    if (view !== 'test') return;
    if (isSettingsField(e.target)) return;

    // Results screen: you must CLICK "Next test" / "Retry passage". No key can skip it,
    // so keys you were still typing when the time ran out cannot hide your results.
    if (T.state === 'done') {
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'Tab' || e.key === 'Escape' || e.key.length === 1) e.preventDefault();
      return;
    }
    if (e.target && e.target.tagName === 'BUTTON' && e.key === 'Enter') return;   // let buttons click

    if (e.key === 'Tab') { e.preventDefault(); newTest(false); return; }
    if (e.key === 'Escape') { e.preventDefault(); newTest(true); return; }
    if (e.key === 'Process') { el.imeWarn.hidden = false; return; }   // Korean / other IME is on
    if (e.isComposing || e.keyCode === 229) return;                   // phone keyboards: handled by 'input'
    if (e.key === 'Backspace') {
      e.preventDefault();
      backspace(e.ctrlKey || e.altKey || e.metaKey);
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;   // shortcuts like Ctrl+R keep working
    if (e.key && e.key.length === 1) {
      e.preventDefault();
      el.imeWarn.hidden = true;
      if (document.activeElement !== el.input) focusInput();
      typeChar(e.key);
    }
  });

  // Phones send letters through the input box instead of keydown.
  el.input.addEventListener('input', () => {
    const v = el.input.value;
    el.input.value = '';
    if (view !== 'test' || T.state === 'done') return;
    for (const ch of v) {
      if (ch.charCodeAt(0) > 126) { el.imeWarn.hidden = false; continue; }
      el.imeWarn.hidden = true;
      typeChar(ch);
    }
  });
  el.input.addEventListener('compositionstart', () => { el.imeWarn.hidden = false; });
  el.input.addEventListener('compositionend', () => { el.input.value = ''; });

  el.stage.addEventListener('mousedown', (e) => { e.preventDefault(); focusInput(); el.veil.hidden = true; });
  el.stage.addEventListener('touchstart', () => focusInput(), { passive: true });

  window.addEventListener('blur', () => { if (view === 'test' && T.state !== 'done') el.veil.hidden = false; });
  window.addEventListener('focus', () => { el.veil.hidden = true; focusInput(); });
  document.addEventListener('keydown', () => { if (!el.veil.hidden) el.veil.hidden = true; }, true);

  let resizeT = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeT);
    resizeT = setTimeout(() => positionTracks(true), 60);
  });

  $('#btnNext').addEventListener('click', () => newTest(false));
  $('#btnRetry').addEventListener('click', () => newTest(true));

  // ---------------- views ----------------
  function showView(v) {
    if (v === view) return;
    if (view === 'test' && T.state === 'running') newTest(true);   // leaving stops the test
    view = v;
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
    $('#view-test').hidden = v !== 'test';
    $('#view-settings').hidden = v !== 'settings';
    if (v === 'test') {
      if (settingsDirty || T.state === 'done') newTest(false);
      else { renderBar(); renderShadowIdle(); requestAnimationFrame(() => setCursor(true)); focusInput(); }
    } else {
      renderSettings();
    }
  }
  document.querySelectorAll('.nav-btn').forEach((b) => b.addEventListener('click', (e) => {
    showView(b.dataset.view);
    b.blur();
  }));
  $('#logo').addEventListener('click', (e) => { e.preventDefault(); showView('test'); });

  // ---------------- settings page ----------------
  function changed() { settingsDirty = true; save(); renderSettings(); }

  function renderSettings() {
    document.querySelectorAll('#timeSeg button').forEach((b) => {
      const val = /^\d+$/.test(b.dataset.time) ? Number(b.dataset.time) : b.dataset.time;
      const on = val === settings.time;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
      b.setAttribute('role', 'radio');
    });
    $('#customRow').hidden = settings.time !== 'custom';
    if (document.activeElement !== $('#customTime')) $('#customTime').value = settings.customTime;
    setSwitch('#swWpm', settings.showWpm);
    setSwitch('#swShadow', settings.shadow);
    setSwitch('#swMotion', settings.noMotion);
    setSwitch('#swPunct', settings.punctuation);
    $('.fx-list').classList.toggle('off', settings.noMotion);
    $('#fxDesc').textContent = settings.noMotion
      ? 'No movement is on, so these effects are turned off.'
      : 'These happen while you type fast (live speed over the last 5 seconds).';
    document.body.classList.toggle('no-motion', settings.noMotion);
    renderPb();
    renderSaving();
  }

  function setSwitch(sel, on) { $(sel).setAttribute('aria-checked', String(!!on)); }

  function renderPb() { $('#pbVal').textContent = pb > 0 ? `${pb} WPM` : 'none yet'; }

  function renderSaving() {
    const d = $('#saveDesc'), b = $('#btnSave');
    if (consent) {
      d.textContent = 'Saving is on. Your settings and PB are kept in this browser (cookies / local storage) on this device.';
      b.textContent = 'Turn off saving and delete saved data';
      b.classList.add('danger');
    } else {
      d.textContent = 'Saving is off. Your settings and PB work now, but they are forgotten when you close Tseed.';
      b.textContent = 'Allow saving (accept cookies)';
      b.classList.remove('danger');
    }
  }

  document.querySelectorAll('#timeSeg button').forEach((b) => b.addEventListener('click', () => {
    const v = b.dataset.time;
    settings.time = /^\d+$/.test(v) ? Number(v) : v;
    changed();
    if (settings.time === 'custom') $('#customTime').focus();
  }));
  $('#customTime').addEventListener('change', () => {
    let v = Math.round(Number($('#customTime').value));
    if (!Number.isFinite(v)) v = settings.customTime;
    v = Math.min(3600, Math.max(5, v));
    settings.customTime = v;
    $('#customTime').value = v;
    changed();
  });
  $('#customTime').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#customTime').blur(); });

  const toggle = (sel, key) => $(sel).addEventListener('click', () => { settings[key] = !settings[key]; changed(); });
  toggle('#swWpm', 'showWpm');
  toggle('#swShadow', 'shadow');
  toggle('#swMotion', 'noMotion');
  toggle('#swPunct', 'punctuation');

  let resetArmed = 0;
  $('#btnResetPb').addEventListener('click', () => {
    const b = $('#btnResetPb');
    if (pb <= 0) return;
    if (!resetArmed) {
      b.textContent = 'Click again to reset';
      b.classList.add('confirm');
      resetArmed = setTimeout(() => { resetArmed = 0; b.textContent = 'Reset PB'; b.classList.remove('confirm'); }, 3000);
      return;
    }
    clearTimeout(resetArmed); resetArmed = 0;
    b.textContent = 'Reset PB'; b.classList.remove('confirm');
    pb = 0; save(); settingsDirty = true; renderPb();
  });

  $('#btnSave').addEventListener('click', () => setConsent(!consent));
  $('#cookieYes').addEventListener('click', () => { setConsent(true); focusInput(); });
  $('#cookieNo').addEventListener('click', () => { setConsent(false); focusInput(); });

  // ---------------- start ----------------
  load();
  $('#passageCount').textContent = String(PASSAGES.length);
  let declined = false;
  try { declined = sessionStorage.getItem(DECLINED_KEY) === '1'; } catch (e) { /* ignore */ }
  $('#cookie').hidden = consent || declined;
  renderSettings();
  newTest(false);
  // fonts can change letter widths after they load: re-center once they are ready
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => positionTracks(true));

  // small hook for automatic tests (does nothing for normal users)
  window.__tseed = { T, get settings() { return settings; }, get pb() { return pb; }, get fx() { return fxLevel; } };
})();
