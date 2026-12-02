// Account in the top header, immediately after the version badge.
//
// Signed in, the brand row shows the username, the remaining balance
// ("44,128 积分") and a compact 退出. Signed out, that same spot is a 登录
// button that opens the existing full-screen gate. The old account dialog is gone.
//
// The balance is the account service's own read (clientAuthAccountDetails,
// the same call the modal used). It runs on mount, on the 60s idle poll,
// and again when a charge or refund lands (task settlement, feature quota,
// or the provider-usage message the desktop account card already listens for).

(function (root) {
  'use strict';

  const STRIP_ID = 'novaflow-web-account-header';
  const GATE_ID = 'novaflow-web-login-gate';
  const BALANCE_POLL_MS = 60000;

  const api = () => root.electronAPI || {};
  let refreshStarted = false;
  let refreshing = null;
  let refreshAgain = false;
  let liveBound = false;
  let lastAccount = null;
  let balanceTimer = 0;
  let seatTimer = 0;
  let pollBound = false;
  let accountEpoch = 0;
  let disposeLoginAtmosphere = null;

  const styles = el('style', '', `
#novaflow-web-account-header{display:inline-flex!important;align-items:center;gap:8px;height:28px;margin-left:10px;color:#d7dbe2;font:400 12px/1 "Segoe UI","Microsoft YaHei",sans-serif;white-space:nowrap;-webkit-app-region:no-drag}
#novaflow-web-account-header[data-novaflow-account-pending="1"]{opacity:.75}
#novaflow-web-account-header [data-novaflow-account-name]{display:block;max-width:140px;overflow:hidden;text-overflow:ellipsis;color:#e8eaed;font-weight:500}
#novaflow-web-account-header [data-novaflow-account-credits]{display:block;color:rgba(230,239,255,.74);font-variant-numeric:tabular-nums}
#novaflow-web-account-header button{height:24px;min-height:24px;padding:0 8px;border:1px solid #333;border-radius:6px;background:#24262a;color:#e8eaed;font:inherit;font-size:12px;font-weight:400;line-height:1;cursor:pointer;-webkit-app-region:no-drag}
#novaflow-web-account-header [data-novaflow-account-login]{border:0;background:#1ea672;color:#fff;font-weight:500}
#novaflow-web-account-header [hidden]{display:none!important}
html body [data-novaflow-client-auth-panel="1"]{display:none!important}
`);
  styles.id = 'novaflow-web-account-style';
  if (root.document && root.document.head) root.document.head.appendChild(styles);

  function el(tag, style, text) {
    const node = root.document.createElement(tag);
    if (style) node.setAttribute('style', style);
    if (text != null) node.textContent = text;
    return node;
  }

  function numeric(value) {
    if (value == null || value === '') return null;
    const text = typeof value === 'number' ? String(value) : String(value).replace(/,/g, '').trim();
    if (!text || !Number.isFinite(Number(text))) return null;
    return Number(text);
  }

  function displayNumber(value) {
    const amount = numeric(value);
    if (amount == null) return '—';
    if (amount > 0 && amount < 0.000001) return '<0.000001';
    return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: Math.abs(amount) >= 1 ? 2 : 6 }).format(amount);
  }

  function creditText(value) {
    if (value && typeof value === 'object' && ['unconfigured','error'].includes(value.status)) return '积分暂不可用';
    const raw = value && typeof value === 'object' ? (value.balance_text ?? value.balance) : value;
    const text = displayNumber(raw);
    return text === '—' ? '积分暂不可用' : text + ' 积分';
  }

  function stripNode() {
    return root.document.getElementById(STRIP_ID);
  }

  function part(strip, name) {
    return strip && typeof strip.querySelector === 'function'
      ? strip.querySelector('[data-novaflow-account-' + name + ']')
      : null;
  }

  function removeLegacyAccountModal() {
    const doc = root.document;
    if (!doc || typeof doc.getElementById !== 'function') return;
    const button = doc.getElementById('novaflow-web-account-button');
    if (button && typeof button.remove === 'function') button.remove();
    const dialog = doc.getElementById('novaflow-web-account-dialog');
    if (!dialog) return;
    try { if (dialog.open && typeof dialog.close === 'function') dialog.close(); } catch (_) {}
    if (typeof dialog.remove === 'function') dialog.remove();
  }

  function insertAfter(anchor, node) {
    if (!anchor || !node || anchor.nextElementSibling === node) return;
    const parent = anchor.parentNode;
    if (typeof anchor.after === 'function') {
      anchor.after(node);
      if (node.parentNode === parent && anchor.nextElementSibling === node) return;
    }
    if (parent && typeof parent.insertBefore === 'function' && anchor.nextSibling) parent.insertBefore(node, anchor.nextSibling);
    else if (parent && typeof parent.appendChild === 'function') parent.appendChild(node);
  }

  function ensureStrip() {
    const existing = stripNode();
    if (existing) return existing;
    const strip = el('div');
    strip.id = STRIP_ID;
    strip.setAttribute('data-novaflow-account-header', '1');
    strip.setAttribute('data-novaflow-account-pending', '1');
    const name = el('div', '', '账号信息加载中');
    name.setAttribute('data-novaflow-account-name', '1');
    name.hidden = false;
    const credits = el('div', '', '积分加载中');
    credits.setAttribute('data-novaflow-account-credits', '1');
    credits.title = '剩余积分';
    credits.hidden = false;
    const retry = el('button', '', '重试');
    retry.type = 'button';
    retry.setAttribute('data-novaflow-account-retry', '1');
    retry.setAttribute('aria-label', '重新获取账号和积分');
    retry.hidden = true;
    retry.addEventListener('click', () => { void refresh(); });
    const logout = el('button', '', '退出');
    logout.type = 'button';
    logout.setAttribute('data-novaflow-account-logout', '1');
    logout.setAttribute('aria-label', '退出登录');
    logout.hidden = true;
    logout.addEventListener('click', (event) => {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      void logoutAccount(logout);
    });
    const login = el('button', '', '登录');
    login.type = 'button';
    login.setAttribute('data-novaflow-account-login', '1');
    login.setAttribute('aria-label', '登录');
    login.hidden = true;
    login.addEventListener('click', (event) => {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      void guard();
    });
    strip.appendChild(name);
    strip.appendChild(credits);
    strip.appendChild(retry);
    strip.appendChild(logout);
    strip.appendChild(login);
    return strip;
  }

  function paintBalance(balance) {
    const credits = part(stripNode(), 'credits');
    if (!credits || credits.hidden) return;
    const text = creditText(balance);
    if (credits.textContent !== text) credits.textContent = text;
  }

  function paint(account) {
    const strip = stripNode();
    if (!strip) return;
    const name = part(strip, 'name');
    const credits = part(strip, 'credits');
    const retry = part(strip, 'retry');
    const logout = part(strip, 'logout');
    const login = part(strip, 'login');
    if (!account || !account.authenticated) {
      if (name) name.hidden = true;
      if (credits) credits.hidden = true;
      if (retry) retry.hidden = true;
      if (logout) logout.hidden = true;
      if (login) login.hidden = false;
      strip.removeAttribute('data-novaflow-account-signed-in');
      return;
    }
    if (name) {
      name.hidden = false;
      const text = account.name || '用户名待确认';
      if (name.textContent !== text) name.textContent = text;
      if (name.title !== text) name.title = text;
    }
    if (credits) {
      credits.hidden = false;
      const text = creditText(account.credits);
      if (credits.textContent !== text) credits.textContent = text;
    }
    if (retry) retry.hidden = !account.unavailable && !!account.name && creditText(account.credits) !== '积分暂不可用';
    if (logout) logout.hidden = false;
    if (login) login.hidden = true;
    strip.setAttribute('data-novaflow-account-signed-in', '1');
  }

  function reveal() {
    const strip = stripNode();
    if (strip) strip.removeAttribute('data-novaflow-account-pending');
  }

  async function currentUser() {
    try {
      const res = await api().clientAuthStatus();
      const result = res && res.result;
      return result && result.authenticated ? result : null;
    } catch (_) {
      return null;
    }
  }

  async function readAccount(epoch) {
    let reply = null;
    try {
      reply = await api().clientAuthAccountDetails();
    } catch (_) {}
    // Verify once after bootstrap: the runtime binds both requests to the
    // initiating session, and user IDs must still match before using profile.
    const latest = await currentUser();
    // Do not apply even non-visual profile data from a refresh invalidated
    // while either request was pending.
    if (epoch !== accountEpoch) return null;
    if (!latest) return { authenticated: false };
    const latestId = latest.user && latest.user.id;
    const profile = reply && reply.ok !== false && reply.result;
    const profileId = profile && profile.user && profile.user.id;
    const sameProfile = !!latestId && !!profileId && profileId === latestId;
    const available = !latest.temporarilyUnavailable;
    const nameOf = user => user && (user.display_name || user.account || user.username || user.email) || '';
    let name = available ? nameOf(latest.user) : '';
    let credits = available ? (latest.credits ?? null) : null;
    let unavailable = !available || !profile || !sameProfile;
    if (profile && sameProfile && available) {
        name = nameOf(profile.user) || name;
        if (profile.credits != null) credits = profile.credits;
        const prices = root.NovaFlowFeatureCreditPrices;
        if (profile.featureCreditPrices && prices && typeof prices.applyConfig === 'function') {
          prices.applyConfig(profile.featureCreditPrices);
        }
    }
    return { authenticated: true, name: name, credits: credits, unavailable };
  }

  async function refresh() {
    if (refreshing) {
      refreshAgain = true;
      return refreshing;
    }
    refreshing = (async () => {
      try {
        do {
          refreshAgain = false;
          const epoch = accountEpoch;
          const account = await readAccount(epoch);
          // A different account may have replaced this one while requests were
          // in flight. Never repaint the old account over the new session.
          if (epoch !== accountEpoch) { refreshAgain = true; continue; }
          lastAccount = account;
          paint(account);
          if (!account.authenticated) void guard();
        } while (refreshAgain);
      } finally {
        reveal();
        refreshing = null;
      }
    })();
    return refreshing;
  }

  function stopBalancePoll() {
    if (!balanceTimer) return;
    if (typeof root.clearInterval === 'function') root.clearInterval(balanceTimer);
    balanceTimer = 0;
  }

  function documentHidden() {
    return Boolean(root.document && root.document.hidden);
  }

  function startBalancePoll() {
    stopBalancePoll();
    if (!refreshStarted || documentHidden() || typeof root.setInterval !== 'function') return;
    balanceTimer = root.setInterval(() => { void refresh(); }, BALANCE_POLL_MS) || 0;
  }

  function onVisibilityChange() {
    if (!refreshStarted) return;
    if (documentHidden()) {
      stopBalancePoll();
      return;
    }
    startBalancePoll();
    void refresh();
  }

  function teardown() {
    refreshStarted = false;
    stopBalancePoll();
    if (seatTimer && typeof root.clearInterval === 'function') root.clearInterval(seatTimer);
    seatTimer = 0;
  }

  function bindPollLifecycle() {
    if (pollBound) return;
    pollBound = true;
    const doc = root.document;
    if (doc && typeof doc.addEventListener === 'function') doc.addEventListener('visibilitychange', onVisibilityChange);
    if (typeof root.addEventListener === 'function') root.addEventListener('pagehide', teardown);
  }

  function startRefresh() {
    if (refreshStarted) return;
    refreshStarted = true;
    bindPollLifecycle();
    startBalancePoll();
    void refresh();
  }

  function inEditorFrame() {
    try { return !!(root.top && root.top !== root && root.top.location.origin === root.location.origin); }
    catch (_) { return false; }
  }

  // Signing in or out always lands on the Foart homepage, never back inside a
  // workspace: navigate the top window (the editor runs in a same-origin frame)
  // to its URL without ?surface= and without editor.html.
  function goHome() {
    const loc = (inEditorFrame() ? root.top : root).location;
    if (!loc) return;
    try {
      const url = new URL(loc.href);
      url.searchParams.delete('surface');
      url.pathname = url.pathname.replace(/editor\.html$/, '');
      if (url.href !== loc.href && typeof loc.replace === 'function') { loc.replace(url.href); return; }
    } catch (_) { /* No usable href: plain reload below. */ }
    if (typeof loc.reload === 'function') loc.reload();
  }

  async function logoutAccount(button) {
    if (button) button.disabled = true;
    try {
      await api().clientAuthLogout();
      goHome();
    } catch (_) {
      if (button) button.disabled = false;
    }
  }

  function bindLiveRefresh() {
    if (liveBound || typeof root.addEventListener !== 'function') return;
    liveBound = true;
    const sessionChanged = () => {
      accountEpoch += 1;
      lastAccount = null;
      paint(null);
      if (refreshStarted) void refresh();
    };
    root.addEventListener('novaflow-client-auth-changed', sessionChanged);
    root.addEventListener('storage', (event) => {
      if (event && (event.key === 'novaflow_web_session_v1' || event.key === 'novaflow.client.auth.session.v1' || event.key === null)) sessionChanged();
    });
    root.addEventListener('novaflow:account-balance', (event) => {
      accountEpoch += 1;
      const balance = event && event.detail ? event.detail.balance : null;
      if (balance != null && balance !== '') paintBalance(balance);
      void refresh();
    });
    // Art generation already records a settlement on this event. Re-read the
    // account balance with the same call the header uses, rather than guessing.
    root.addEventListener('novaflow:art-generate-credit-updated', (event) => {
      if (!event || !event.detail || event.detail.kind !== 'settlement') return;
      accountEpoch += 1;
      void refresh();
    });
    root.addEventListener('message', (event) => {
      if (!event || event.source !== root) return;
      if (!event.data || event.data.type !== 'novaflow-provider-usage-settled') return;
      accountEpoch += 1;
      const credits = event.data.payload && event.data.payload.credits;
      const balance = credits && (credits.balance_text ?? credits.balance);
      if (balance != null && balance !== '') paintBalance(balance);
      void refresh();
    });
  }

  // brand is the .nf-brand node when a layout pass calls this. Otherwise the
  // current brand is found. The strip is the version badge's next sibling.
  function seat(brand) {
    try {
      removeLegacyAccountModal();
      const host = brand && typeof brand.querySelector === 'function'
        ? brand
        : (root.document && typeof root.document.querySelector === 'function'
          ? root.document.querySelector('.nf-brand')
          : null);
      if (!host || typeof host.appendChild !== 'function') return false;
      const strip = ensureStrip();
      const version = typeof host.querySelector === 'function' ? host.querySelector('.nf-brand-version') : null;
      if (version) insertAfter(version, strip);
      else if (strip.parentNode !== host) host.appendChild(strip);
      // A module switch rebuilds the brand and drops the strip. Paint the last
      // read now; the balance poll and charge events keep that read current.
      if (lastAccount) {
        paint(lastAccount);
        reveal();
      }
      startRefresh();
      return true;
    } catch (_) {
      return false;
    }
  }

  // -------------------------------------------------------------------------
  // The gate.
  //
  // Nothing in the app works signed out, so letting someone in and then failing
  // every action with an API error is the wrong order. Ask first.
  //
  // It covers the app rather than replacing it: the renderer boots underneath
  // exactly as it always does, which keeps this a patch module and not a fork
  // of the startup path.

  function removeGate() {
    if (disposeLoginAtmosphere) { disposeLoginAtmosphere(); disposeLoginAtmosphere = null; }
    const gate = root.document.getElementById(GATE_ID);
    if (gate && gate.parentNode) gate.parentNode.removeChild(gate);
  }

  function animateLoginAtmosphere(host) {
    // Selected from the login background previews: 柔光流体, at its original
    // speed and light intensity. Keep the production page on this one effect.
    host.setAttribute('data-effect', 'soft-fluid');
    const canvas = el('canvas'); canvas.className = 'nf-login-liquid';
    host.appendChild(canvas);
    host.setAttribute('data-renderer', 'css');
    if (typeof canvas.getContext !== 'function' || typeof root.requestAnimationFrame !== 'function') return () => {};
    let gl, program, buffer, frame = 0, disposed = false, previousFrame = -Infinity;
    const motion = typeof root.matchMedia === 'function' ? root.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
    try {
      gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
      if (!gl) return () => {};
      const compile = (type, source) => {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source); gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { gl.deleteShader(shader); throw new Error('Login background shader unavailable'); }
        return shader;
      };
      const vertex = compile(gl.VERTEX_SHADER, 'attribute vec2 position; void main(){gl_Position=vec4(position,0.0,1.0);}');
      const fragment = compile(gl.FRAGMENT_SHADER, `
        #ifdef GL_FRAGMENT_PRECISION_HIGH
        precision highp float;
        #else
        precision mediump float;
        #endif
        uniform vec2 resolution;
        uniform float time;
        void main() {
          vec2 uv=gl_FragCoord.xy/resolution; uv.y=1.0-uv.y;
          vec2 p=(uv-.5)*vec2(resolution.x/resolution.y,1.0);
          float t=time*.24;
          vec2 q=p;
          q.x+=.18*sin(p.y*3.2+t*.73)+.055*cos(p.y*7.0-t*.46);
          q.y+=.15*sin(p.x*2.8+t*.64)+.065*cos(p.x*5.2-t*.52);
          float a=q.y+.31*q.x+.13*sin(q.x*2.3+t*.55)+.12;
          float b=q.y-.38*q.x+.12*cos(q.x*2.0-t*.62)-.14;
          float c=q.y+.15*q.x+.19*cos(q.x*2.3+t*.39)+.35;
          float bandA=exp(-pow(a/.095,2.0));
          float bandB=exp(-pow(b/.12,2.0));
          float bandC=exp(-pow(c/.14,2.0));
          float foldA=exp(-abs(a+.04)*42.0);
          float foldB=exp(-abs(b-.045)*32.0);
          float drift=.5+.5*sin(t*.48+q.x*1.5+q.y*.8);
          vec3 jade=mix(vec3(.015,.24,.17),vec3(.035,.25,.32),drift);
          vec3 ember=mix(vec3(.30,.065,.045),vec3(.23,.055,.20),.5+.5*cos(t*.56-q.x));
          vec3 color=vec3(.032,.043,.043);
          color+=jade*(bandA*.62+foldA*.25+exp(-abs(a)*5.0)*.16);
          color+=ember*(bandB*.48+foldB*.21+exp(-abs(b)*4.0)*.12);
          color+=mix(jade,ember,.5+.5*sin(t*.43))*(bandC*.23);
          color*=1.0-.28*smoothstep(.1,1.05,length(p*vec2(.65,1.0)));
          gl_FragColor=vec4(color,1.0);
        }
      `);
      program = gl.createProgram(); gl.attachShader(program, vertex); gl.attachShader(program, fragment); gl.linkProgram(program);
      gl.deleteShader(vertex); gl.deleteShader(fragment);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('Login background program unavailable');
      gl.useProgram(program);
      buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, -1,1, 1,-1, 1,1]), gl.STATIC_DRAW);
      const position = gl.getAttribLocation(program, 'position');
      gl.enableVertexAttribArray(position); gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    } catch (_) {
      if (gl && buffer) gl.deleteBuffer(buffer);
      if (gl && program) gl.deleteProgram(program);
      return () => {};
    }
    const resolution = gl.getUniformLocation(program, 'resolution');
    const time = gl.getUniformLocation(program, 'time');
    function resize() {
      // Soft lighting does not need device-pixel resolution. Cap fill rate on
      // large displays and render at 30fps; typing never drives the renderer.
      const scale = Math.min(.75, 950 / Math.max(1, root.innerWidth, root.innerHeight));
      canvas.width = Math.max(1, Math.round(root.innerWidth * scale));
      canvas.height = Math.max(1, Math.round(root.innerHeight * scale));
      gl.viewport(0, 0, canvas.width, canvas.height);
    }
    function draw(timestamp) {
      frame = 0;
      if (disposed || !host.isConnected) return;
      if (root.document.hidden) return;
      if (timestamp - previousFrame >= 1000 / 30 || motion.matches) {
        gl.uniform2f(resolution, canvas.width, canvas.height);
        gl.uniform1f(time, motion.matches ? 8 : timestamp / 1000);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        if (host.getAttribute('data-renderer') !== 'webgl') host.setAttribute('data-renderer', 'webgl');
        previousFrame = timestamp;
      }
      if (!motion.matches) frame = root.requestAnimationFrame(draw);
    }
    function refresh() {
      if (frame) root.cancelAnimationFrame(frame);
      frame = 0; previousFrame = -Infinity;
      if (!disposed && !root.document.hidden) { resize(); frame = root.requestAnimationFrame(draw); }
    }
    function contextLost(event) {
      event.preventDefault();
      cleanup(); host.setAttribute('data-renderer', 'css');
    }
    function cleanup() {
      if (disposed) return;
      disposed = true;
      if (frame) root.cancelAnimationFrame(frame);
      root.removeEventListener('resize', refresh);
      root.document.removeEventListener('visibilitychange', refresh);
      if (motion.removeEventListener) motion.removeEventListener('change', refresh);
      canvas.removeEventListener('webglcontextlost', contextLost);
      gl.deleteBuffer(buffer); gl.deleteProgram(program);
    }
    root.addEventListener('resize', refresh);
    root.document.addEventListener('visibilitychange', refresh);
    if (motion.addEventListener) motion.addEventListener('change', refresh);
    canvas.addEventListener('webglcontextlost', contextLost);
    refresh();
    return cleanup;
  }

  // Static, local icons: the login page must render before any remote service
  // is available. These labels describe capabilities; they are not navigation.
  function loginIcon(name) {
    const paths = {
      user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',
      lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0v4m-4 5v2"/>',
      bone: '<path d="M17 10c1.7 0 3-1.3 3-3a3 3 0 0 0-3-3c0-1.7-1.3-3-3-3s-3 1.3-3 3c0 .5.1 1 .3 1.4l-5.9 5.9A3 3 0 0 0 4 11c-1.7 0-3 1.3-3 3s1.3 3 3 3c0 1.7 1.3 3 3 3s3-1.3 3-3c0-.5-.1-1-.3-1.4l5.9-5.9c.4.2.9.3 1.4.3Z"/>',
      video: '<rect x="3" y="6" width="18" height="15" rx="2"/><path d="M3 11h18M8 6l3 5m4-5 3 5m-8 3 5 3-5 3z"/>',
      audio: '<path d="M4 10v4m4-8v12m4-15v18m4-15v12m4-8v4"/>',
      ui: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11"/>',
      brush: '<path d="m14 6 4-4 4 4-10 10-4-4 6-6Zm-6 6c-6 0-1 7-6 9 7 1 10-2 10-5"/>',
      box: '<path d="m12 3 9 5v9l-9 5-9-5V8l9-5Zm-9 5 9 5 9-5m-9 5v9"/>',
      shield: '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Zm-4 9 3 3 5-6"/>'
    };
    const icon = el('span');
    icon.className = 'nf-login-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' + paths[name] + '</svg>';
    return icon;
  }

  function buildGate() {
    // The shared modal scanner may clear inline backdrop styles. Keep the
    // login screen opaque and above the editor while it is signed out.
    if (!root.document.getElementById(GATE_ID + '-style')) {
      // background-COLOR, not the `background` shorthand: this rule is injected
      // after the theme stylesheet and carries !important, so a shorthand here
      // would reset the theme's background-image and wipe the backdrop.
      const style = el('style', '', '#' + GATE_ID + '{background-color:#090c0d!important;z-index:2147483640!important}');
      style.id = GATE_ID + '-style';
      root.document.head.appendChild(style);
    }
    // Two columns at a desktop width: what the product is on the left, the
    // sign-in form on the right. The inline rules here are the ones that must
    // hold even if the stylesheet has not arrived - it covers the running app,
    // so it may not be transparent or scrollable-behind for a frame.
    const gate = el('div', [
      'position:fixed', 'inset:0', 'z-index:2147483640',
      // Colour only, for the same reason as the rule above: the shorthand
      // would take the theme's backdrop layers with it.
      'background-color:#090c0d', 'display:flex', 'align-items:center',
      'justify-content:center', 'overflow:hidden',
      'font:13px "Segoe UI","Microsoft YaHei",sans-serif'
    ].join(';'));
    gate.id = GATE_ID;
    gate.setAttribute('aria-label', 'Foart 登录');
    // Keep the signed-out layout independent of the editor's radius scanner.
    gate.setAttribute('data-novaflow-keep-radius', '1');

    const atmosphere = el('div'); atmosphere.className = 'nf-login-atmosphere';
    atmosphere.setAttribute('aria-hidden', 'true');
    for (const tone of ['green', 'red']) {
      const fog = el('div'); fog.className = 'nf-login-fog nf-login-fog-' + tone;
      atmosphere.appendChild(fog);
    }
    gate.appendChild(atmosphere);
    disposeLoginAtmosphere = animateLoginAtmosphere(atmosphere);

    const shell = el('div'); shell.className = 'nf-login-shell';
    const header = el('header'); header.className = 'nf-login-header';
    const identity = el('div'); identity.className = 'nf-login-identity';
    const logo = el('img'); logo.className = 'nf-login-logo';
    logo.src = './assets/foart-logo-dark.svg?brand=geo-v3';
    logo.alt = 'Foart';
    logo.draggable = false;
    identity.appendChild(logo);
    const brandNote = el('span', '', 'GAME × ART × AI'); brandNote.className = 'nf-login-brand-note';
    identity.appendChild(brandNote);
    header.appendChild(identity);

    // Native disclosure keeps help usable by keyboard, without adding a
    // second modal or shipping placeholder contact/policy links.
    const support = el('details'); support.className = 'nf-login-support';
    support.appendChild(el('summary', '', '登录帮助'));
    const supportCopy = el('div'); supportCopy.className = 'nf-login-support-copy';
    supportCopy.appendChild(el('p', '', '账号由管理员开通。'));
    supportCopy.appendChild(el('p', '', '忘记密码、账号到期或无法登录，请联系为你开通账号的管理员。'));
    support.appendChild(supportCopy);
    header.appendChild(support);
    shell.appendChild(header);

    const main = el('main'); main.className = 'nf-login-main';
    const brand = el('section'); brand.className = 'nf-login-brand';
    brand.setAttribute('aria-label', 'Foart 游戏美术创作工作台');
    const eyebrow = el('div', '', 'A LITTLE IDEA. A NEW POSSIBILITY.');
    eyebrow.className = 'nf-login-eyebrow'; brand.appendChild(eyebrow);
    const headline = el('h1');
    headline.className = 'nf-login-headline';
    headline.appendChild(root.document.createTextNode('让创意'));
    headline.appendChild(el('br'));
    headline.appendChild(el('em', '', '更快'));
    headline.appendChild(root.document.createTextNode('变成作品。'));
    brand.appendChild(headline);

    const lede = el('p'); lede.className = 'nf-login-lede';
    lede.appendChild(root.document.createTextNode('游戏美术与动画的 AI 创作平台'));
    brand.appendChild(lede);

    // Descriptive labels for what is inside. They are deliberately not
    // controls: the only way in from this screen is the form on the right.
    const tags = el('div'); tags.className = 'nf-login-tags';
    tags.setAttribute('aria-label', '平台能力说明');
    for (const [icon, label] of [['bone', '骨骼动画'], ['video', 'AI 视频'], ['audio', 'AI 音频'], ['ui', 'UI 设计'], ['brush', '绘画编辑'], ['box', '常用工具']]) {
      const tag = el('div'); tag.className = 'nf-login-tag';
      tag.appendChild(loginIcon(icon));
      tag.appendChild(el('span', '', label));
      tags.appendChild(tag);
    }
    brand.appendChild(tags);

    main.appendChild(brand);

    const card = el('section'); card.className = 'nf-login-card';
    card.setAttribute('aria-label', '登录账号');
    const kicker = el('div', '', 'YOUR CREATIVE SPACE'); kicker.className = 'nf-login-card-kicker';
    card.appendChild(kicker);
    const cardTitle = el('h2', '', '欢迎回来'); cardTitle.className = 'nf-login-card-title';
    card.appendChild(cardTitle);
    const cardNote = el('p', '', '登录，继续你的创作。');
    cardNote.className = 'nf-login-card-note';
    card.appendChild(cardNote);

    const accountLabel = el('label', '', '账号');
    accountLabel.className = 'nf-login-field';
    accountLabel.htmlFor = 'novaflow-web-login-account';
    const account = el('input');
    account.className = 'nf-login-input';
    account.id = 'novaflow-web-login-account';
    account.placeholder = '请输入账号';
    account.autocomplete = 'username';
    account.name = 'username';
    account.spellcheck = false;
    account.setAttribute('autocapitalize', 'none');
    account.setAttribute('aria-required', 'true');

    const passwordLabel = el('label', '', '密码');
    passwordLabel.className = 'nf-login-field';
    passwordLabel.htmlFor = 'novaflow-web-login-password';
    const password = el('input');
    password.className = 'nf-login-input';
    password.id = 'novaflow-web-login-password';
    password.placeholder = '请输入密码';
    password.type = 'password';
    password.autocomplete = 'current-password';
    password.name = 'password';
    password.setAttribute('aria-required', 'true');

    // The icon is drawn on the wrapper, not on the input: Chrome paints an
    // autofilled field with its own background, which would cover a
    // background-image set on the input itself.
    const wrap = (kind, field) => {
      const node = el('div');
      node.className = 'nf-login-input-wrap nf-login-input-wrap-' + kind;
      node.appendChild(loginIcon(kind));
      node.appendChild(field);
      return node;
    };

    card.appendChild(accountLabel);
    card.appendChild(wrap('user', account));
    const gap = el('div'); gap.className = 'nf-login-gap'; card.appendChild(gap);
    card.appendChild(passwordLabel);
    const passwordWrap = wrap('lock', password);
    const revealPassword = el('button'); revealPassword.className = 'nf-login-reveal';
    revealPassword.type = 'button';
    revealPassword.setAttribute('aria-label', '显示密码');
    revealPassword.setAttribute('aria-pressed', 'false');
    revealPassword.setAttribute('aria-controls', password.id);
    revealPassword.setAttribute('data-foart-button-theme', 'off');
    revealPassword.addEventListener('click', () => {
      const visible = password.type === 'password';
      password.type = visible ? 'text' : 'password';
      revealPassword.setAttribute('aria-label', visible ? '隐藏密码' : '显示密码');
      revealPassword.setAttribute('aria-pressed', String(visible));
    });
    passwordWrap.appendChild(revealPassword);
    card.appendChild(passwordWrap);

    const submit = el('button', '', '进入工作台');
    submit.className = 'nf-login-submit';
    submit.type = 'button';
    submit.setAttribute('data-foart-button-theme', 'off');
    card.appendChild(submit);

    const note = el('div');
    note.className = 'nf-login-note';
    note.style.color = '#a0a0a0';
    note.setAttribute('role', 'status');
    note.setAttribute('aria-live', 'polite');
    card.appendChild(note);
    // Why the last session ended, when the server said: 账号已在其他设备登录 / 账号已到期.
    try {
      const reason = root.sessionStorage.getItem('novaflow.web.signout-reason');
      if (reason) {
        root.sessionStorage.removeItem('novaflow.web.signout-reason');
        note.style.color = '#fca5a5';
        note.textContent = reason;
      }
    } catch (_) {}

    const help = el('p'); help.className = 'nf-login-help';
    help.appendChild(loginIcon('shield'));
    help.appendChild(root.document.createTextNode('账号由管理员开通'));
    card.appendChild(help);
    main.appendChild(card);
    shell.appendChild(main);
    const footer = el('footer'); footer.className = 'nf-login-footer';
    const copyright = el('div'); copyright.className = 'nf-login-copyright';
    const footerBrand = el('span', '', 'Foart'); footerBrand.className = 'nf-login-footer-brand';
    copyright.appendChild(footerBrand);
    copyright.appendChild(el('span', '', '© ' + new Date().getFullYear() + ' Foart'));
    footer.appendChild(copyright);
    footer.appendChild(el('span', '', '为创作，留一点想象。'));
    shell.appendChild(footer);

    async function login() {
      if (submit.disabled) return;
      const name = account.value.trim();
      if (!name || !password.value) {
        note.style.color = '#fca5a5';
        note.textContent = '请填账号和密码。';
        return;
      }
      submit.disabled = true;
      submit.textContent = '登录中…';
      note.style.color = '#a0a0a0';
      note.textContent = '';
      try {
        const res = await api().clientAuthLogin({ account: name, password: password.value });
        if (!res || res.ok === false) throw new Error((res && res.error) || '登录失败');
        note.style.color = '#7ce8b5';
        note.textContent = '已登录，正在进入…';
        // Reload rather than just lifting the gate: panels read the session at
        // boot, and a half-initialised app is worse than a second of waiting.
        // The reload lands on the homepage, not the workspace in the URL.
        setTimeout(goHome, 400);
      } catch (error) {
        note.style.color = '#fca5a5';
        note.textContent = String((error && error.message) || error);
        submit.disabled = false;
        submit.textContent = '进入工作台';
      }
    }
    submit.addEventListener('click', login);
    password.addEventListener('keydown', (e) => { if (e.key === 'Enter') login(); });
    account.addEventListener('keydown', (e) => { if (e.key === 'Enter') password.focus(); });

    gate.appendChild(shell);
    setTimeout(() => { try { account.focus(); } catch (_) {} }, 80);
    return gate;
  }

  async function guard() {
    if (await currentUser()) {
      removeGate();
      return;
    }
    if (root.document.getElementById(GATE_ID)) return;
    // Inside the editor frame the gate belongs to the homepage, not the workspace.
    if (inEditorFrame()) { goHome(); return; }
    if (!root.document.body) { setTimeout(guard, 120); return; }
    root.document.body.appendChild(buildGate());
  }

  bindLiveRefresh();

  let attempts = 0;
  if (typeof root.setInterval === 'function') {
    seatTimer = root.setInterval(() => {
      attempts += 1;
      if (seat() || attempts > 120) {
        if (typeof root.clearInterval === 'function') root.clearInterval(seatTimer);
        seatTimer = 0;
      }
    }, 500) || 0;
  }

  guard();

  root.NovaFlowWebAccount = { seat: seat, refresh: refresh, logout: logoutAccount, teardown: teardown, mount: seat, guard: guard, removeGate: removeGate };
})(typeof globalThis !== 'undefined' ? globalThis : this);
