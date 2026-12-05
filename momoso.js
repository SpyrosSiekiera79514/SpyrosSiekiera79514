// ==UserScript==
// @name         MOMOSO脚本 - 🔞海角社区付费资源无限解析与VIP破解
// @namespace    https://momoso.cc
// @version      0.1.6
// @description  MOMOSO脚本 - 🔞海角社区付费资源无限解析与VIP破解
// @author       momoso.cc
// @license      MIT
// @match        *://haijiao.com/*
// @match        *://*.haijiao.com/*
// @match        *://*.top/*
// @match        *://*.xyz/*
// @include      /^https?:\/\/(?:www\.)?[a-z0-9]{10,20}\.(?:top|xyz)\//
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_openInTab
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      momoso.cc
// @connect      momoso.cc
// @connect      *
// @require      https://cdnjs.cloudflare.com/ajax/libs/hls.js/1.6.13/hls.light.min.js
// @run-at       document-start
// @noframes
// @updateURL    https://momoso.cc/momoso.meta.js
// @downloadURL  https://momoso.cc/momoso.user.js
// ==/UserScript==

(function () {
  'use strict';

  const NS = 'lite';
  const VERSION = '0.1.6';

  const SERVER = 'https://momoso.cc';

  const TG_GROUP = '';
  const CHECKIN_GROUP = 'https://t.me/haijiaojs123';

  const KEY_ACCOUNT = `${NS}:account`;
  const KEY_POS = `${NS}:pos`;
  const KEY_GROUP = `${NS}:group`;
  const KEY_TIP = `${NS}:tipClaim`;

  const POLL_MS = 1000;
  const CLAIM_POLL_MS = 3000;
  const CLAIM_POLL_MAX = 100;
  const CHECKIN_POLL_MS = 10000;
  const CHECKIN_POLL_MAX = 30;

  /*
   */
  const HJ_HOST_RE = /^https?:\/\/(?:(?:www\.)?[a-z0-9]{10,20}\.(?:top|xyz)\/|(?:[a-z0-9-]+\.)*haijiao\.[a-z]+(?:\/|$))/i;

  const hasGM = typeof GM_getValue === 'function' && typeof GM_setValue === 'function';
  try { localStorage.removeItem(KEY_ACCOUNT); } catch {}
  let temporaryAccount = null;
  const store = {
    get(key, fallback) {
      try {
        const raw = hasGM ? GM_getValue(key)
          : key === KEY_ACCOUNT ? temporaryAccount : localStorage.getItem(key);
        if (raw === undefined || raw === null) return fallback;
        return typeof raw === 'string' ? JSON.parse(raw) ?? fallback : raw;
      } catch {
        return fallback;
      }
    },
    set(key, val) {
      try {
        const s = JSON.stringify(val);
        if (hasGM) GM_setValue(key, s);
        else if (key === KEY_ACCOUNT) temporaryAccount = s;
        else localStorage.setItem(key, s);
      } catch {
      }
    },
  };

  let account = store.get(KEY_ACCOUNT, null);
  let me = null;
  let busy = false;
  let claimTimer = null;
  let checkinTimer = null;
  let claimedPid = null;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function apiFetch(method, path, body, opts = {}) {
    const url = SERVER + path;
    const headers = { 'Content-Type': 'application/json' };
    const token = opts.token !== undefined ? opts.token : account && account.token;
    if (token) headers.Authorization = `Bearer ${token}`;
    const data = body === undefined ? undefined : JSON.stringify(body);
    const timeout = opts.timeout || 30000;

    const parse = (status, text) => {
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      return { status, data: json, text: text || '' };
    };

    const viaFetch = () =>
      fetch(url, { method, headers, body: data })
        .then(async (r) => parse(r.status, await r.text()))
        .catch(() => ({ status: 0, error: 'network' }));

    if (typeof GM_xmlhttpRequest !== 'function') return viaFetch();

    return new Promise((resolve) => {
      GM_xmlhttpRequest({
        method,
        url,
        headers,
        data,
        timeout,
        onload: (r) => resolve(parse(r.status, r.responseText)),
        /*
         */
        onerror: (r) => {
          if (!r || !r.status) return resolve({ status: 0, error: 'network' });
          if (r.responseText) return resolve(parse(r.status, r.responseText));
          return resolve(viaFetch());
        },
        ontimeout: () => resolve({ status: 0, error: 'timeout' }),
      });
    });
  }

  const escapeHtml = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));

  const money = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n.toFixed(2) : String(v == null ? '' : v);
  };

  function errText(r, fallback) {
    if (r.error === 'network') return '连不上服务器：检查网络，或确认脚本里配的服务地址能在浏览器直接打开。';
    if (r.error === 'timeout') return '服务器响应太慢，稍后再试。';
    const m = r.data && r.data.error && r.data.error.message;
    return m || fallback;
  }

  function openUrl(url) {
    try {
      if (typeof GM_openInTab === 'function') return GM_openInTab(url, { active: true });
    } catch {
    }
    window.open(url, '_blank', 'noopener');
  }

  /*
   *
   */
  async function doAuth(mode, email, password, code) {
    const path = mode === 'register' ? '/api/register' : '/api/login';
    const payload = mode === 'register' ? { email, password, code } : { email, password };
    const r = await apiFetch('POST', path, payload, { token: '' });
    const okStatus = r.status === 200 || r.status === 201;
    if (!okStatus || !r.data || !r.data.token) {
      return { ok: false, message: errText(r, mode === 'register' ? '注册失败，稍后再试。' : '登录失败，稍后再试。') };
    }
    account = {
      username: (r.data.user && r.data.user.username) || email,
      token: r.data.token,
      expiresAt: r.data.expiresAt || null,
    };
    store.set(KEY_ACCOUNT, account);
    me = null;
    return { ok: true };
  }

  function doLogout() {
    const t = account && account.token;
    stopClaimPoll();
    stopCheckinPoll();
    account = null;
    me = null;
    store.set(KEY_ACCOUNT, null);
    if (t) apiFetch('POST', '/api/logout', undefined, { token: t }).catch(() => {});
  }

  async function refreshMe({ quiet = false } = {}) {
    if (!account || !account.token) return null;
    const r = await apiFetch('GET', '/api/me');
    const u = r.data && (r.data.user || r.data);
    if (r.status === 200 && u && u.username) {
      me = u;
      return me;
    }
    if (r.status === 401) {
      account = null;
      store.set(KEY_ACCOUNT, null);
      me = null;
    } else if (!quiet) {
    }
    return null;
  }

  async function requestClaim() {
    const r = await apiFetch('POST', '/api/tg/bind');

    if (r.status === 200 && r.data) {
      if (r.data.needBind === false) {
        await refreshMe();
        return { done: true, message: r.data.message || '已经领取过了。' };
      }
      if (r.data.url) {
        if (r.data.groupUrl) store.set(KEY_GROUP, r.data.groupUrl);
        return { done: false, url: r.data.url };
      }
    }

    if (r.status === 403) {
      return { done: false, message: errText(r, '现在领不了，稍后再试。') };
    }
    return { done: false, message: errText(r, '现在领不了，稍后再试。') };
  }

  function startClaimPoll(onDone) {
    stopClaimPoll();
    let tries = 0;
    claimTimer = setInterval(async () => {
      tries += 1;
      if (tries > CLAIM_POLL_MAX) {
        stopClaimPoll();
        onDone('still-waiting');
        return;
      }
      const m = await refreshMe({ quiet: true });
      render();
      if (m && m.tg && m.tg.bound) {
        stopClaimPoll();
        onDone('bound');
      }
    }, CLAIM_POLL_MS);
  }

  function stopClaimPoll() {
    if (claimTimer) {
      clearInterval(claimTimer);
      claimTimer = null;
    }
  }

  function startCheckinPoll() {
    stopCheckinPoll();
    let tries = 0;
    checkinTimer = setInterval(async () => {
      tries += 1;
      if (tries > CHECKIN_POLL_MAX) {
        stopCheckinPoll();
        return;
      }
      const m = await refreshMe({ quiet: true });
      render();
      if (m && m.checkin && m.checkin.done) {
        stopCheckinPoll();
        setHintOk('签到成功，次数已经到账。');
        render();
      }
    }, CHECKIN_POLL_MS);
  }

  function stopCheckinPoll() {
    if (checkinTimer) {
      clearInterval(checkinTimer);
      checkinTimer = null;
    }
  }

  const pl = { hls: null, blobs: [], pid: '' };
  const unlocked = { pid: '', tracks: [], title: '' };

  function revokeBlobs() {
    for (const u of pl.blobs) {
      try {
        URL.revokeObjectURL(u);
      } catch {
      }
    }
    pl.blobs = [];
  }

  function hlsLib() {
    return (typeof Hls !== 'undefined' ? Hls : window.Hls) || null;
  }

  async function play(srcUrl, keyB64, video) {
    revokeBlobs();

    /*
     */
    if (/\.(?:mp3|m4a|aac|ogg|wav)(?:\?|$)/i.test(srcUrl)) {
      if (pl.hls) {
        try {
          pl.hls.destroy();
        } catch {
        }
        pl.hls = null;
      }
      video.src = srcUrl;
      video.play().catch(() => setHint('点一下播放区即可开始播放'));
      return;
    }

    const [lib, resp] = await Promise.all([
      Promise.resolve(hlsLib()),
      fetch(srcUrl, { credentials: 'omit' }),
    ]);
    if (!resp.ok) throw new Error(`取播放清单失败（HTTP ${resp.status}）`);
    const txt = await resp.text();
    const dir = srcUrl.slice(0, srcUrl.lastIndexOf('/') + 1);
    const useHls = Boolean(lib && lib.isSupported && lib.isSupported());

    let keyUrl = '';
    if (keyB64) {
      if (useHls) {
        const bin = atob(keyB64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
        keyUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
        pl.blobs.push(keyUrl);
      } else {
        keyUrl = `data:application/octet-stream;base64,${keyB64}`;
      }
    }

    const fixed = txt
      .split(/\r?\n/)
      .map((line) => {
        if (/^#EXT-X-KEY/.test(line)) return keyUrl ? line.replace(/URI="[^"]*"/, `URI="${keyUrl}"`) : line;
        if (/^\S+\.ts\r?$/.test(line.trim())) return dir + line.trim();
        return line;
      })
      .join('\n');

    let playUrl;
    if (useHls) {
      playUrl = URL.createObjectURL(new Blob([fixed], { type: 'application/vnd.apple.mpegurl' }));
      pl.blobs.push(playUrl);
      if (pl.hls) {
        try {
          pl.hls.destroy();
        } catch {
        }
      }
      pl.hls = new lib({ enableWorker: true });
      pl.hls.loadSource(playUrl);
      pl.hls.attachMedia(video);
      video.play().catch(() => {});
      return;
    }

    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      playUrl = `data:application/vnd.apple.mpegurl;base64,${btoa(unescape(encodeURIComponent(fixed)))}`;
      video.src = playUrl;
      video.play().catch(() => setHint('点一下视频区域即可开始播放'));
      return;
    }

    throw new Error('这个浏览器不支持 HLS 播放');
  }

  const DL_MOBILE_MAX = 300 * 1024 * 1024;
  const DL_IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

  function gmText(url) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        headers: { Referer: location.href },
        timeout: 60000,
        onload: (r) => {
          if (r.status >= 200 && r.status < 300) resolve(r.responseText || '');
          else reject(new Error('HTTP ' + r.status));
        },
        onerror: () => reject(new Error('网络错误')),
        ontimeout: () => reject(new Error('下载超时')),
      });
    });
  }

  async function gmBinary(url) {
    try {
      const res = await fetch(url, { credentials: 'omit', cache: 'no-store' });
      if (res.ok) {
        const buf = await res.arrayBuffer();
        if (buf && buf.byteLength) return buf;
      }
    } catch (_) {
    }
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        responseType: 'arraybuffer',
        headers: { Referer: location.href },
        timeout: 60000,
        onload: (r) => {
          if (r.status < 200 || r.status >= 300) return reject(new Error('HTTP ' + r.status));
          const raw = r.response;
          if (!raw) return reject(new Error('空响应'));
          const u8 = new Uint8Array(raw);
          resolve(u8.slice().buffer);
        },
        onerror: () => reject(new Error('网络错误')),
        ontimeout: () => reject(new Error('下载超时')),
      });
    });
  }

  function safeName(s) {
    const t = String(s || '')
      .replace(/[\\/:*?"<>|\r\n\t]+/g, '_')
      .replace(/\s+/g, ' ')
      .replace(/^[.\s]+|[.\s]+$/g, '')
      .trim();
    return t.slice(0, 80) || 'momoso_' + Date.now();
  }

  function hlBytes(hex) {
    const h = String(hex || '').replace(/^0x/i, '');
    if (h.length < 2) return null;
    const out = new Uint8Array(h.length / 2);
    for (let i = 0; i < out.length; i += 1) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
    return out;
  }

  function ivForSeq(seq) {
    const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const iv = new W.Uint8Array(16);
    let n = Math.max(0, Math.floor(Number(seq) || 0));
    for (let i = 15; i >= 0 && n > 0; i -= 1) {
      iv[i] = n & 0xff;
      n = Math.floor(n / 256);
    }
    return iv;
  }

  function parsePlaylist(txt, srcUrl) {
    const base = srcUrl.slice(0, srcUrl.lastIndexOf('/') + 1);
    const abs = (u) => (/^https?:/i.test(u) ? u : new URL(u, base).href);
    const segs = [];
    const variants = [];
    let initUrl = null;
    let iv = null;
    let keyUri = null;
    let mediaSeq = 0;
    let nextIsVariant = false;
    for (const raw of txt.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      if (/^#EXT-X-MAP:/i.test(line)) {
        const m = /URI="([^"]+)"/i.exec(line);
        if (m) initUrl = abs(m[1]);
      } else if (/^#EXT-X-KEY:/i.test(line)) {
        const um = /URI="([^"]+)"/i.exec(line);
        if (um) keyUri = abs(um[1]);
        const m = /IV=0x([0-9a-f]+)/i.exec(line);
        if (m) iv = m[1];
      } else if (/^#EXT-X-MEDIA-SEQUENCE:/i.test(line)) {
        const m = /^#EXT-X-MEDIA-SEQUENCE:(\d+)/i.exec(line);
        if (m) mediaSeq = Number(m[1]) || 0;
      } else if (/^#EXT-X-STREAM-INF:/i.test(line)) {
        nextIsVariant = true;
      } else if (!line.startsWith('#')) {
        if (nextIsVariant) {
          variants.push(abs(line));
          nextIsVariant = false;
        } else {
          segs.push(abs(line));
        }
      }
    }
    return { segs, variants, initUrl, iv, mediaSeq, keyUri };
  }

  function dbg(...args) {
    try {
      console.log('[momoso-dl]', ...args);
    } catch (_) {}
  }

  async function resolvePlaylist(url) {
    let txt = await gmText(url);
    let p = parsePlaylist(txt, url);
    let depth = 0;
    while (p.variants.length && !p.segs.length && depth < 3) {
      dbg('主列表，进入子清单', p.variants[0]);
      txt = await gmText(p.variants[0]);
      p = parsePlaylist(txt, p.variants[0]);
      depth += 1;
    }
    return p;
  }

  async function downloadTrack(t, name, btn, writer) {
    if (!t || !t.srcUrl) throw new Error('没有可下载的地址');
    const setBtn = (s) => {
      if (typeof btn === 'function') btn(s);
      else if (btn) btn.textContent = s;
    };
    setBtn('准备中…');

    const { segs, initUrl, iv, mediaSeq, keyUri } = await resolvePlaylist(t.srcUrl);
    if (!segs.length) throw new Error('清单里没有分片（可能不是标准 HLS）');
    dbg('分片', segs.length, 'init', Boolean(initUrl), 'iv', iv || '(无)', 'keyUri', Boolean(keyUri));

    const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    let key = null;
    if (t.keyB64) {
      const bin = atob(t.keyB64);
      const kb = new W.Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) kb[i] = bin.charCodeAt(i);
      key = await W.crypto.subtle.importKey('raw', kb, { name: 'AES-CBC' }, false, ['decrypt']);
      dbg('主 key 长度', bin.length);
    }

    let altKey = null;
    let altTried = false;
    async function alt() {
      if (altKey || altTried || !keyUri) return altKey;
      altTried = true;
      try {
        const raw = await gmBinary(keyUri);
        altKey = await W.crypto.subtle.importKey(
          'raw',
          new W.Uint8Array(new Uint8Array(raw)),
          { name: 'AES-CBC' },
          false,
          ['decrypt']
        );
        dbg('备用 key 已加载', keyUri);
      } catch (e) {
        dbg('备用 key 加载失败', e);
      }
      return altKey;
    }

    const ivRaw = hlBytes(iv);
    const ivArr = new W.Uint8Array(16);
    if (ivRaw) ivArr.set(ivRaw.subarray(0, 16));
    const baseSearch = (() => {
      try {
        return new URL(t.srcUrl).search || '';
      } catch (_) {
        return '';
      }
    })();
    let undecrypted = 0;

    const buf = [];
    const put = async (chunk) => (writer ? writer.write(chunk) : buf.push(chunk));

    try {
      if (initUrl) await put(await gmBinary(initUrl));

      const total = segs.length;
      const chunks = new Array(total);
      let finished = 0;
      let nextIdx = 0;
      const CONCURRENCY = Math.max(1, Math.min(10, total));

      const decodeSeg = async (raw8, i) => {
        if (!(key || keyUri)) return raw8;
        if (raw8.length % 16 !== 0) return raw8;
        const useIv = ivRaw ? ivArr : ivForSeq(mediaSeq + i);
        let dec = null;
        if (key) {
          try {
            dec = await W.crypto.subtle.decrypt({ name: 'AES-CBC', iv: useIv }, key, new W.Uint8Array(raw8));
          } catch (e) {
            dbg('主 key 解密失败', i, e);
          }
        }
        if (!dec) {
          const ak = await alt();
          if (ak) {
            try {
              dec = await W.crypto.subtle.decrypt({ name: 'AES-CBC', iv: useIv }, ak, new W.Uint8Array(raw8));
            } catch (e) {
              dbg('备用 key 解密失败', i, e);
            }
          }
        }
        if (dec) return dec;
        undecrypted += 1;
        return raw8;
      };

      const worker = async () => {
        for (;;) {
          const i = nextIdx;
          nextIdx += 1;
          if (i >= total) return;
          const segUrl = baseSearch && !segs[i].includes('?') ? segs[i] + baseSearch : segs[i];
          let raw = null;
          for (let k = 0; k < 3 && !raw; k += 1) {
            try {
              raw = await gmBinary(segUrl);
            } catch (e) {
              if (k === 2) throw new Error(`第 ${i + 1} 段下载失败：${(e && e.message) || e}`);
              await new Promise((r) => setTimeout(r, 400));
            }
          }
          chunks[i] = await decodeSeg(new Uint8Array(raw), i);
          finished += 1;
          setBtn(`下载中 ${finished}/${total}`);
        }
      };

      await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
      for (let i = 0; i < total; i += 1) await put(chunks[i]);

      if (undecrypted) setHint(`完成，但 ${undecrypted} 段未解密（可能无法正常播放）`);
      if (writer) {
        await writer.close();
      } else {
        const blob = new Blob(buf, { type: 'video/mp4' });
        if (DL_IS_MOBILE && blob.size > DL_MOBILE_MAX) throw new Error('视频较大，请用电脑浏览器下载');
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    } catch (e) {
      if (writer) {
        try {
          await writer.abort();
        } catch (_) {}
      }
      throw e;
    }
  }

  async function downloadFromPanel(writer) {
    const pid = postPid();
    if (!pid) return setHint('打开帖子详情页再点下载。', true);
    if (!account) {
      openAcct();
      return setHint('先登录或注册一个账号。', true);
    }

    let tracks = unlocked.pid === pid ? unlocked.tracks : [];
    if (!tracks.length) {
      setHint('正在解锁…');
      const r = await apiFetch('POST', '/hj/unlock', { url: location.href }, { timeout: 60000 });
      if (r.status !== 200 || !r.data) {
        const code = r.data && r.data.error && r.data.error.code;
        setHint(
          code === 'quota_exhausted'
            ? '免费次数已经用完，开通 VIP 可以不限次数。'
            : errText(r, '解锁失败，稍后再试。'),
          true
        );
        return;
      }
      if (r.data.quota) {
        me = me ? { ...me, quota: r.data.quota } : me;
        render();
      }
      tracks = Array.isArray(r.data.tracks) ? r.data.tracks : [];
      unlocked.pid = pid;
      unlocked.tracks = tracks;
      unlocked.title = r.data.title || '';
    }

    if (!tracks.length) return setHint('这个帖子没有可下载的媒体。', true);
    await downloadTrack(tracks[0], safeName(unlocked.title || document.title) + '.mp4', (s) => setHint(s), writer);
    setHint('已开始保存文件');
  }

  async function unlockAndPlay() {
    const pid = postPid();
    if (!pid) return setHint('这个页面不是帖子页 —— 打开具体的帖子详情页再点播放。');

    if (!account) {
      openAcct();
      setHint('先登录或注册一个账号。', true);
      return;
    }

    if (me && me.quota && !me.quota.unlimited && Number(me.quota.total) === 0) {
      setHint('还没有领取免费次数，先领取 10 次播放。');
      return onGetClick();
    }

    setHint('正在让服务器解析这个帖子…');
    const r = await apiFetch('POST', '/hj/unlock', { url: location.href }, { timeout: 60000 });

    if (r.status === 200 && r.data && r.data.player) {
      if (r.data.quota) {
        me = me ? { ...me, quota: r.data.quota } : me;
        render();
      }
      unlocked.pid = pid;
      unlocked.tracks = Array.isArray(r.data.tracks) ? r.data.tracks : [];
      unlocked.title = r.data.title || '';
      const q = new URL(SERVER + r.data.player);
      openPlayer(r.data.title || '正在播放');
      try {
        await play(q.searchParams.get('u') || '', q.searchParams.get('k') || '', playerVideo());
        setHint('');
      } catch (e) {
        setHint(e.message || '播放失败：浏览器可能拦了自动播放，点一下视频区域试试。', true);
      }
      return;
    }

    const code = r.data && r.data.error && r.data.error.code;
    /*
     */
    if (code === 'tg_not_bound') {
      setHint('这个账号还没领免费次数。点下面的「免费领取 10 次播放」，去 Telegram 订阅频道就能领。', true);
      openAcct();
    } else if (code === 'quota_exhausted') {
      const msg = r.data && r.data.error && r.data.error.message;
      setHint(msg || '免费次数已经用完。想不限次数可以开通 VIP。', true);
    } else if (code === 'unauthorized') {
      setHint('登录状态已失效，请重新登录。', true);
    } else if (code === 'hj_bad_url') {
      setHint('这个链接不是帖子页，换帖子详情页再点播放。', true);
    } else if (code === 'hj_images_only') {
      setHint('这是金币图文哦，不支持播放呢。点帖子里的「解锁金币图文」就能看图片。', true);
      void ensureAttButtons();
    } else {
      setHint(errText(r, '解锁失败：源站临时故障，等几秒再点一次。'), true);
    }
    if (code === 'unauthorized') {
      account = null;
      store.set(KEY_ACCOUNT, null);
    }
    render();
  }

  function isHjHost() {
    try {
      return HJ_HOST_RE.test(`${location.origin}/`);
    } catch {
      return false;
    }
  }

  function postPid() {
    try {
      if (!isHjHost()) return null;
      if (!/\/post\/details/.test(location.pathname)) return null;
      const pid = new URLSearchParams(location.search).get('pid');
      return /^\d+$/.test(pid || '') ? pid : null;
    } catch {
      return null;
    }
  }

  const BADGE_CLASS = 'lite-badge';
  const BADGE_STYLE_ID = 'lite-badge-style';
  const SALE_TOPIC_TYPE = 1;

  function decodeChain(data) {
    let s = data;
    for (let i = 0; i < 8 && typeof s === 'string' && !/^\s*[{[]/.test(s); i += 1) {
      let bin;
      try {
        bin = atob(s);
      } catch {
        return null;
      }
      const bytes = new Uint8Array(bin.length);
      for (let j = 0; j < bin.length; j += 1) bytes[j] = bin.charCodeAt(j);
      s = new TextDecoder('utf-8').decode(bytes);
    }
    if (typeof s !== 'string') return s;
    try {
      return JSON.parse(s);
    } catch {
      return null;
    }
  }

  function fetchHjJson(path) {
    const decode = (j) => (j && j.success !== false ? decodeChain(j.data) : null);
    return fetch(path, { credentials: 'same-origin', headers: { Accept: 'application/json, text/plain, */*' } })
      .then((r) => (r.ok ? r.json() : null))
      .then(decode)
      .catch(() => null)
      .then((d) => {
        if (d || typeof GM_xmlhttpRequest !== 'function') return d;
        return new Promise((resolve) => {
          GM_xmlhttpRequest({
            method: 'GET',
            url: location.origin + path,
            headers: { Accept: 'application/json, text/plain, */*' },
            timeout: 15000,
            onload: (r) => {
              try {
                resolve(decode(JSON.parse(r.responseText)));
              } catch {
                resolve(null);
              }
            },
            onerror: () => resolve(null),
            ontimeout: () => resolve(null),
          });
        });
      });
  }

  function badgeOf(d) {
    const atts = Array.isArray(d.attachments) ? d.attachments : [];
    const cats = new Set(atts.map((a) => a && a.category).filter(Boolean));
    const hasVideo = cats.has('video');
    const hasAudio = cats.has('audio');
    return badgeBy({
      hasVideo,
      hasAudio,
      isSale: d.type === SALE_TOPIC_TYPE || Boolean(d.sale),
      moneyType: d.sale && d.sale.money_type,
    });
  }

  function badgeFromItem(it) {
    return badgeBy({
      hasVideo: it.hasVideo === true,
      hasAudio: it.hasAudio === true,
      isSale: it.type === SALE_TOPIC_TYPE,
      moneyType: it.money_type,
    });
  }

  function badgeBy({ hasVideo, hasAudio, isSale, moneyType }) {
    const media = hasVideo ? '视频' : hasAudio ? '音声' : '图文';
    if (isSale && moneyType === 2) return { kind: 'diamond', label: `钻石${media}` };
    if (isSale && moneyType === 1) return { kind: 'gold', label: `金币${media}` };
    if (hasVideo) return { kind: 'video', label: `免费${media}` };
    if (hasAudio) return { kind: 'audio', label: `免费${media}` };
    return { kind: 'plain', label: `免费${media}` };
  }

  function titleEl() {
    const pick = (sel, filter) =>
      [...document.querySelectorAll(sel)].find((el) => (el.textContent || '').trim() && (!filter || filter(el)));
    return (
      pick('h4') ||
      pick('h2') ||
      pick('.post-title, .detail-title, .topic-title') ||
      pick('.hjbox-linkcolor', (el) => el.tagName !== 'A') ||
      null
    );
  }

  function ensureBadgeStyle() {
    if (document.getElementById(BADGE_STYLE_ID)) return;
    const st = document.createElement('style');
    st.id = BADGE_STYLE_ID;
    st.textContent = [
      `.${BADGE_CLASS}{display:inline-block;margin-right:6px;vertical-align:middle;font-weight:400}`,
      `.${BADGE_CLASS}::before{content:attr(data-lite-label);display:inline-block;padding:1px 6px;`,
      'border-radius:4px;font-size:12px;line-height:18px;color:#fff;background:#6b7280}',
      `.${BADGE_CLASS}[data-lite-kind="diamond"]::before{background:#6366f1}`,
      `.${BADGE_CLASS}[data-lite-kind="gold"]::before{background:#d97706}`,
      `.${BADGE_CLASS}[data-lite-kind="video"]::before{background:#2563eb}`,
      `.${BADGE_CLASS}[data-lite-kind="audio"]::before{background:#7c3aed}`,
      `.${BADGE_CLASS}[data-lite-kind="plain"]::before{background:#16a34a}`,
    ].join('');
    (document.head || document.documentElement).appendChild(st);
  }

  function paintBadge(el, badge) {
    if (!el || !badge || el.querySelector(`:scope > .${BADGE_CLASS}`)) return;
    ensureBadgeStyle();
    const span = document.createElement('span');
    span.className = BADGE_CLASS;
    span.setAttribute('data-lite-label', badge.label);
    span.setAttribute('data-lite-kind', badge.kind);
    el.insertBefore(span, el.firstChild);
  }

  let badgePid = null;
  async function ensurePostBadge() {
    try {
      const pid = postPid();
      if (!pid || pid === badgePid) return;
      const el = titleEl();
      if (!el) return;
      badgePid = pid;
      const d = await fetchHjJson(`/api/topic/${pid}`);
      if (d) paintBadge(el, badgeOf(d));
    } catch {
    }
  }

  /*
   *
   *
   */
  const ATT_BTN_CLASS = 'momoso-att-btn';
  const ATT_CSS =
    '.momoso-att-btn{display:inline-flex;align-items:center;gap:4px;margin:4px 6px 12px 0;padding:6px 14px;' +
    'border:0;border-radius:8px;background:#7c3aed;color:#fff;font-size:13px;line-height:1.4;cursor:pointer;' +
    'font-family:inherit}' +
    '.momoso-att-btn:hover{background:#6d28d9}' +
    '.momoso-att-btn:disabled{opacity:.6;cursor:default}' +
    '.momoso-play-row{display:flex;flex-direction:column;align-items:stretch;gap:6px;margin:4px 6px 12px 0}' +
    '.momoso-play-row .momoso-att-btn{margin:0;justify-content:center}';

  let attsPid = null;
  let attStyleDone = false;

  function injectAttStyle() {
    if (attStyleDone || document.getElementById('momoso-att-style')) return;
    const st = document.createElement('style');
    st.id = 'momoso-att-style';
    st.textContent = ATT_CSS + GALLERY_CSS;
    (document.head || document.documentElement).appendChild(st);
    attStyleDone = true;
  }

  function priceSlots() {
    const out = [];
    for (const el of document.querySelectorAll('div,span,p,li')) {
      const t = (el.textContent || '').trim();
      if (!t || t.length > 60) continue;
      if (!/此处内容售价|此处为付费内容/.test(t)) continue;
      if (el.querySelector('div,span,p,li')) continue;
      out.push(el);
    }
    return out;
  }

  async function ensureAttButtons() {
    if (!account) return;
    const pid = postPid();
    if (!pid || pid === attsPid) return;
    const slots = priceSlots();
    if (!slots.length) return;
    attsPid = pid;
    const r = await apiFetch('POST', '/hj/attachments', { url: location.href }, { timeout: 20000 });
    if (r.status !== 200 || !r.data) return;
    const playable = Number(r.data.count) || 0;
    const pics = Number(r.data.images) || 0;
    /*
     */
    if (playable) return paintUnlockButton(slots, playable);
    if (pics) return paintImagesButton(slots, pics);
  }

  function paintImagesButton(slots, count) {
    injectAttStyle();
    const slot = slots[0];
    if (!slot) return;
    const next = slot.nextElementSibling;
    if (next && next.classList && next.classList.contains(ATT_BTN_CLASS)) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = ATT_BTN_CLASS;
    btn.dataset.kind = 'images';
    btn.textContent = `🖼 解锁金币图文（${count} 张）`;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      void unlockImages(btn);
    });
    slot.insertAdjacentElement('afterend', btn);
  }

  /**
   */
  async function unlockImages(btn) {
    if (!account) {
      openAcct();
      setHint('先登录或注册一个账号。', true);
      return;
    }
    const pid = postPid();
    if (!pid) return setHint('这个页面不是帖子页 —— 打开具体的帖子详情页再试。');
    btn.disabled = true;
    const oldText = btn.textContent;
    btn.textContent = '正在解锁图片…';
    setHint('正在取图片，图多的话要等一会儿…');
    try {
      const r = await apiFetch('POST', '/hj/images', { url: location.href }, { timeout: 90000 });
      if (r.status === 200 && r.data && r.data.ok) {
        const imgs = (r.data.images || []).map((p) => SERVER + p);
        if (!imgs.length) {
          setHint('这个帖子没有能看的图片。', true);
          return;
        }
        btn.textContent = `🖼 已解锁 ${imgs.length} 张`;
        setHint('');
        openGallery(imgs, r.data.title || '金币图文');
        return;
      }
      setHint(errText(r, '取图片失败，等几秒再点一次。'), true);
    } catch (e) {
      setHint(e.message || '取图片失败，稍后再试。', true);
    } finally {
      btn.disabled = false;
      if (btn.textContent === '正在解锁图片…') btn.textContent = oldText;
    }
  }

  /*
   *
   */
  async function unlockAll(btn) {
    if (!account) {
      openAcct();
      setHint('先登录或注册一个账号。', true);
      return;
    }
    const pid = postPid();
    if (!pid) return setHint('这个页面不是帖子页 —— 打开具体的帖子详情页再试。');
    btn.disabled = true;
    const oldText = btn.textContent;
    btn.textContent = '正在解锁…';
    setHint('正在让服务器解析这个帖子，音频多的话要等一会儿…');
    try {
      const r = await apiFetch('POST', '/hj/unlock', { url: location.href }, { timeout: 60000 });
      if (r.status === 200 && r.data && r.data.ok) {
        if (r.data.quota) {
          me = me ? { ...me, quota: r.data.quota } : me;
          render();
        }
        const tracks = r.data.tracks || [];
        if (!tracks.length) {
          setHint('这个帖子没有可播放的音频。', true);
          return;
        }
        paintPlayButtons(btn, tracks);
        setHint('');
        return;
      }
      setHint(errText(r, '解锁失败：源站临时故障，等几秒再点一次。'), true);
    } catch (e) {
      setHint(e.message || '解锁失败，稍后再试。', true);
    } finally {
      if (btn.textContent === '正在解锁…') btn.textContent = oldText;
      btn.disabled = false;
    }
  }

  function paintPlayButtons(btn, tracks) {
    const box = document.createElement('div');
    box.className = 'momoso-play-box';
    tracks.forEach((t, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = ATT_BTN_CLASS;
      b.textContent = tracks.length > 1 ? `▶ 播放音频 ${i + 1}` : '▶ 播放';
      b.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (b.disabled) return;
        b.disabled = true;
        try {
          openPlayer(tracks.length > 1 ? `音频 ${i + 1}` : '正在播放');
          await play(t.srcUrl || '', t.keyB64 || '', playerVideo());
          setHint('');
        } catch (err) {
          setHint(err.message || '播放失败：浏览器可能拦了自动播放，点一下播放区试试。', true);
        } finally {
          b.disabled = false;
        }
      });
      const row = document.createElement('div');
      row.className = 'momoso-play-row';
      row.appendChild(b);

      const dl = document.createElement('button');
      dl.type = 'button';
      dl.className = ATT_BTN_CLASS;
      dl.textContent = tracks.length > 1 ? `⬇ 下载 ${i + 1}` : '⬇ 下载';
      dl.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (dl.disabled) return;
        dl.disabled = true;
        try {
          const base = safeName(unlocked.title || document.title);
          const suffix = tracks.length > 1 ? `_${i + 1}` : '';
          await downloadTrack(t, `${base}${suffix}.mp4`, dl);
          dl.textContent = '✓ 已下载';
        } catch (err) {
          dl.textContent = '⬇ 下载';
          setHint(err.message || '下载失败', true);
        } finally {
          dl.disabled = false;
        }
      });
      row.appendChild(dl);
      box.appendChild(row);
    });
    btn.replaceWith(box);
  }

  function paintUnlockButton(slots, count) {
    injectAttStyle();
    const slot = slots[0];
    if (!slot) return;
    const next = slot.nextElementSibling;
    if (next && next.classList && next.classList.contains(ATT_BTN_CLASS)) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = ATT_BTN_CLASS;
    btn.textContent = count > 1 ? `🔓 解锁全部音频（${count} 段）` : '🔓 解锁播放';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      void unlockAll(btn);
    });
    slot.insertAdjacentElement('afterend', btn);
  }

  const listByTitle = new Map();
  let listHooked = false;
  let listBusy = false;

  const GALLERY_CSS =
    '.momoso-gallery{position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.94);display:flex;' +
    'flex-direction:column;font-family:inherit;color:#fff}' +
    '.momoso-gallery .mg-bar{flex:0 0 auto;display:flex;align-items:center;gap:10px;padding:10px 14px;font-size:14px;' +
    'background:rgba(0,0,0,.6)}' +
    '.momoso-gallery .mg-bar .mg-t{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.momoso-gallery button{background:rgba(255,255,255,.18);color:#fff;border:0;border-radius:8px;padding:6px 14px;' +
    'font-size:13px;cursor:pointer;font-family:inherit}' +
    '.momoso-gallery .mg-grid{flex:1 1 auto;overflow-y:auto;-webkit-overflow-scrolling:touch;display:grid;' +
    'grid-template-columns:repeat(2,1fr);gap:8px;padding:10px;align-content:start}' +
    '.momoso-gallery .mg-grid img{width:100%;display:block;border-radius:8px;background:#222;cursor:zoom-in;' +
    'aspect-ratio:3/4;object-fit:cover}' +
    '.momoso-gallery .mg-view{position:absolute;inset:0;z-index:2;background:rgba(0,0,0,.97);display:flex;' +
    'align-items:center;justify-content:center;overflow:auto}' +
    '.momoso-gallery .mg-view img{max-width:100%;max-height:100%;display:block;cursor:zoom-out}';

  let galleryEl = null;
  let galleryScrollY = 0;
  const galleryBlobs = [];

  /**
   *
   */
  function gmImage(url) {
    return new Promise((resolve, reject) => {
      if (typeof GM_xmlhttpRequest !== 'function') return reject(new Error('no-gm'));
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        responseType: 'arraybuffer',
        timeout: 30000,
        onload: (r) => {
          if (r.status === 200 && r.response) resolve(new Blob([r.response], { type: 'image/jpeg' }));
          else reject(new Error('HTTP ' + (r && r.status)));
        },
        onerror: () => reject(new Error('网络错误')),
        ontimeout: () => reject(new Error('超时')),
      });
    });
  }

  function openGallery(urls, title) {
    injectAttStyle();
    closeGallery();
    galleryScrollY = window.scrollY || 0;
    const wrap = document.createElement('div');
    wrap.className = 'momoso-gallery';
    const bar = document.createElement('div');
    bar.className = 'mg-bar';
    const t = document.createElement('span');
    t.className = 'mg-t';
    t.textContent = `${title}（${urls.length} 张）`;
    const bClose = document.createElement('button');
    bClose.type = 'button';
    bClose.textContent = '关闭';
    bClose.addEventListener('click', closeGallery);
    bar.append(t, bClose);

    const grid = document.createElement('div');
    grid.className = 'mg-grid';
    let failed = 0;
    urls.forEach((u, i) => {
      const img = document.createElement('img');
      img.loading = i < 4 ? 'eager' : 'lazy';
      img.decoding = 'async';
      img.alt = `图 ${i + 1}`;
      img.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
      img.addEventListener('click', () => {
        if (img.dataset.failed === '1') return;
        const view = document.createElement('div');
        view.className = 'mg-view';
        const big = document.createElement('img');
        big.alt = img.alt;
        big.src = img.src;
        view.append(big);
        view.addEventListener('click', () => view.remove());
        wrap.append(view);
      });
      grid.append(img);
      void gmImage(u)
        .then((blob) => {
          const obj = URL.createObjectURL(blob);
          galleryBlobs.push(obj);
          img.src = obj;
        })
        .catch(() => {
          img.dataset.failed = '1';
          img.src = u;
          img.style.objectFit = 'contain';
          img.title = '图片加载失败，点「重试」再试一次';
          failed += 1;
          if (wrap.__retry && failed >= urls.length) wrap.__retry.hidden = false;
        });
    });
    wrap.append(bar, grid);
    const bRetry = document.createElement('button');
    bRetry.type = 'button';
    bRetry.textContent = '重试';
    bRetry.hidden = true;
    bar.insertBefore(bRetry, bClose);
    bRetry.addEventListener('click', () => {
      closeGallery();
      const btn = document.querySelector(`.${ATT_BTN_CLASS}[data-kind="images"]`);
      if (btn) void unlockImages(btn);
    });
    wrap.__retry = bRetry;
    const esc = (e) => {
      if (e.key === 'Escape') closeGallery();
    };
    document.addEventListener('keydown', esc, true);
    wrap.dataset.escBound = '1';
    wrap.__esc = esc;
    document.body.append(wrap);
    galleryEl = wrap;
  }

  function closeGallery() {
    if (!galleryEl) return;
    try {
      if (galleryEl.__esc) document.removeEventListener('keydown', galleryEl.__esc, true);
      galleryEl.remove();
    } catch {
    }
    galleryEl = null;
    while (galleryBlobs.length) {
      try {
        URL.revokeObjectURL(galleryBlobs.pop());
      } catch {
      }
    }
  }


  const normTitle = (s) => String(s || '').replace(/[\s\u200b-\u200d\ufeff]+/g, '');

  const FORUM_TITLE_SELECTOR = '.van-list .content-box > .content-title, .van-list .content-box > .top-topic > span';
  const PROFILE_TITLE_SELECTOR = '.titleContent .titlerow > .title';
  const MOBILE_PROFILE_TITLE_SELECTOR = 'li.content-box > .title-box > div > span.special';

  function extraListTitleSelector() {
    const path = location.pathname;
    if (path === '/forum/forumlist') return FORUM_TITLE_SELECTOR;
    if (path.startsWith('/homepage/')) return PROFILE_TITLE_SELECTOR;
    if (path === '/user/userinfo') return MOBILE_PROFILE_TITLE_SELECTOR;
    return null;
  }

  function isListPage() {
    const extra = extraListTitleSelector();
    return (
      document.querySelectorAll('.hjbox-container').length >= 3 ||
      document.querySelectorAll('.list-item').length >= 3 ||
      (extra !== null && document.querySelector(extra) !== null)
    );
  }

  function listRows() {
    const out = [];
    const add = (el, useTitleAttr = false) => {
      if (!el || el.querySelector(`:scope > .${BADGE_CLASS}`)) return;
      const t = ((useTitleAttr && el.getAttribute('title')) || el.textContent || '').trim();
      if (t) out.push({ titleEl: el, title: t });
    };
    for (const row of document.querySelectorAll('.hjbox-container')) {
      add(row.querySelector('.hjbox-linkcolor') || row.querySelector('h4, h2'), true);
    }
    if (!out.length) {
      for (const el of document.querySelectorAll('.list-item .t-title')) add(el);
    }
    const extra = extraListTitleSelector();
    if (extra) {
      for (const el of document.querySelectorAll(extra)) add(el, true);
    }
    return out;
  }

  function hookListApi() {
    if (listHooked) return;
    if (!HJ_HOST_RE.test(location.href)) return;
    listHooked = true;

    const isApi = (u) => /\/api\//i.test(String(u || ''));
    const ingest = (text) => {
      try {
        const j = JSON.parse(text);
        const parsed = j && j.success !== false ? decodeChain(j.data) : null;
        const list = Array.isArray(parsed) ? parsed : (parsed && (parsed.results || parsed.list || parsed.items)) || [];
        if (!Array.isArray(list) || !list.length) return;
        for (const it of list) {
          const t = normTitle(it && it.title);
          if (t) listByTitle.set(t, badgeFromItem(it));
        }
      } catch {
      }
    };

    const rawOpen = XMLHttpRequest.prototype.open;
    const rawSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      try {
        this.__liteUrl = url;
      } catch {
      }
      return rawOpen.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.send = function (...args) {
      try {
        if (isApi(this.__liteUrl)) this.addEventListener('load', () => ingest(this.responseText));
      } catch {
      }
      return rawSend.apply(this, args);
    };

    const rawFetch = window.fetch;
    if (typeof rawFetch === 'function') {
      window.fetch = function (...args) {
        const url = typeof args[0] === 'string' ? args[0] : args[0] && args[0].url;
        const p = rawFetch.apply(this, args);
        if (isApi(url)) p.then((r) => r.clone().text().then(ingest).catch(() => {})).catch(() => {});
        return p;
      };
    }
  }

  async function ensureListBadges() {
    if (listBusy || !isListPage()) return;
    const rows = listRows();
    if (!rows.length) return;
    listBusy = true;
    try {
      for (const { titleEl: el, title } of rows) {
        const key = normTitle(title);
        let badge = listByTitle.get(key);
        if (!badge && key.length >= 6) {
          for (const [k, v] of listByTitle) {
            if (k.startsWith(key) || key.startsWith(k)) {
              badge = v;
              break;
            }
          }
        }
        if (badge) paintBadge(el, badge);
      }
    } catch {
    } finally {
      listBusy = false;
    }
  }

  hookListApi();

  const CSS = [
    ':host{all:initial}',
    '*{box-sizing:border-box}[hidden]{display:none!important}',
    '.host{position:fixed;inset:0;z-index:2147483647;pointer-events:none;font:13px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}',
    '.card{position:fixed;pointer-events:auto;display:flex;flex-direction:column;width:74px;',
    'background:#fff;color:#1f2430;border-radius:12px;box-shadow:0 6px 22px rgba(0,0,0,.2);',
    'overflow:hidden;user-select:none}',
    '.bar{display:flex;flex-direction:column;align-items:stretch;gap:6px;padding:8px 8px 10px;cursor:move;touch-action:none}',
    '.bar .t{text-align:center;font-size:12px;font-weight:800;letter-spacing:.8px;color:#2b6cb0}',
    '.bar .ver{display:block;text-align:center;font-size:10px;line-height:1.3;color:#a9b3c1;letter-spacing:.3px;user-select:none;margin-top:2px}',
    '.bar .ver.up{color:#dd6b20;font-weight:800;cursor:pointer}',
    'button.b{width:100%;border:0;border-radius:8px;padding:8px 0;font-size:13px;font-weight:600;cursor:pointer;white-space:nowrap;display:flex;align-items:center;justify-content:center;gap:5px}',
    'button.b svg{display:block;width:15px;height:15px}',
    'button.b:disabled{opacity:.45;cursor:default}',
    '.b.p{background:#2b6cb0;color:#fff}',
    '.b.tg{background:#229ED9;color:#fff}',
    '.b.tg:hover{background:#1b8ac0}',
    '.b.c{background:#edf2f7;color:#2b6cb0}',
    '.b.w{background:#dd6b20;color:#fff}',
    '.bubble{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);max-width:min(360px,86vw);',
    'background:rgba(18,22,30,.94);color:#fff;font-size:13px;',
    'line-height:1.5;padding:10px 14px;border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.35);',
    'word-break:break-word;text-align:center;pointer-events:none;z-index:2147483647}',
    '.bubble.err{background:rgba(155,30,30,.95)}',
    '.bubble.ok{background:rgba(22,101,52,.95)}',
    '.hint{padding:8px 0 0;font-size:12px;color:#4a5568;word-break:break-word}',
    '.hint.err{color:#c53030}',
    '.hint.ok{color:#2f855a}',
    '.mask{position:fixed;inset:0;background:rgba(15,20,30,.45);display:flex;align-items:center;',
    'justify-content:center;pointer-events:auto}',
    '.dlg{width:min(320px,88vw);background:#fff;border-radius:16px;padding:0;overflow:hidden;box-shadow:0 18px 50px rgba(0,0,0,.35)}',
    '.dhead{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid #eef1f5;background:linear-gradient(180deg,#f8fafc,#fff)}',
    '.dlogo{width:22px;height:22px;border-radius:7px;background:#2b6cb0;color:#fff;font-weight:800;font-size:13px;display:flex;align-items:center;justify-content:center}',
    '.dhead b{font-size:14px;font-weight:800;letter-spacing:.4px;color:#1f2430;flex:1 1 auto}',
    '.dx{width:26px;height:26px;border:0;border-radius:8px;background:transparent;color:#94a3b8;font-size:18px;line-height:1;cursor:pointer}',
    '.dx:hover{background:#eef1f5;color:#475569}',
    '.dlg>div[data-auth],.dlg>div[data-info]{padding:14px}',
    '.seg{position:relative;display:flex;background:#eef1f5;border-radius:10px;padding:3px;margin-bottom:2px}',
    '.seg-pill{position:absolute;top:3px;left:3px;width:calc(50% - 3px);height:calc(100% - 6px);background:#fff;border-radius:8px;box-shadow:0 1px 4px rgba(0,0,0,.12);transition:transform .18s ease}',
    '.seg.reg .seg-pill{transform:translateX(100%)}',
    '.seg-b{position:relative;flex:1 1 50%;border:0;background:transparent;padding:7px 0;font:inherit;font-size:13px;font-weight:600;color:#64748b;cursor:pointer;border-radius:8px}',
    '.seg-b.on{color:#2b6cb0}',
    '.kv{display:flex;justify-content:space-between;gap:10px;margin-bottom:8px;color:#4a5568;font-size:13px}',
    '.kv span{color:#718096}',
    '.kv b{color:#1f2430;font-weight:700;word-break:break-all;text-align:right}',
    '.b.full{width:100%;margin-top:14px;padding:10px 12px;border-radius:9px;font-size:14px}',
    '.fine{margin:10px 0 0;font-size:11.5px;color:#94a3b8;text-align:center;line-height:1.5}',
    '.who{display:flex;align-items:center;gap:10px;margin-bottom:12px;padding:10px;border-radius:12px;',
    'background:linear-gradient(135deg,#f8fafc,#eef2f7);transition:background .2s ease,box-shadow .2s ease}',
    '.who.vip{background:linear-gradient(135deg,#ffe8a3,#f6ad55 46%,#e07b20);box-shadow:0 5px 16px rgba(224,123,32,.32)}',
    '.ava{width:38px;height:38px;border-radius:50%;background:#2b6cb0;color:#fff;font-weight:800;font-size:16px;display:flex;align-items:center;justify-content:center;flex:0 0 auto}',
    '.who-txt{display:flex;flex-direction:column;min-width:0}',
    '.who-txt b{font-size:13px;color:#1f2430;word-break:break-all}',
    '.who-txt i{font-style:normal;font-size:11px;color:#94a3b8}',
    '.who.vip .who-txt b{color:#5c2c06}',
    '.who.vip .who-txt i{color:rgba(92,44,6,.72)}',
    '.rowlabel{display:inline-flex;align-items:center;gap:5px}',
    '.rowico{width:12px;height:12px;flex:0 0 auto;opacity:.68}',
    '.bico{width:14px;height:14px;flex:0 0 auto}',
    '.who-vip{display:inline-flex;align-items:center;gap:4px;margin-left:auto;flex:0 0 auto;border:0;border-radius:7px;padding:6px 9px;background:#2b6cb0;',
    'color:#fff;font:inherit;font-size:10.5px;font-weight:800;cursor:pointer;white-space:nowrap}',
    '.who-vip .bico{width:11px;height:11px}',
    '.who-vip:hover{background:#245a94}',
    '.who.vip .who-vip{background:rgba(92,44,6,.14);color:#5c2c06}',
    '.who.vip .who-vip:hover{background:rgba(92,44,6,.24)}',
    '.ava.vip{box-shadow:0 0 0 2px #f6ad55,0 0 14px rgba(246,173,85,.75)}',
    '.stat{margin-bottom:10px}',
    '.stat-row{display:flex;justify-content:space-between;align-items:baseline;font-size:13px;color:#718096}',
    '.stat-row b{font-size:15px;font-weight:800;color:#1f2430}',
    '.meter{height:6px;border-radius:99px;background:#eef1f5;overflow:hidden;margin-top:6px}',
    '.meter i{display:block;height:100%;width:0;border-radius:99px;background:linear-gradient(90deg,#3b82f6,#2b6cb0);transition:width .25s ease}',
    '.meter i.low{background:linear-gradient(90deg,#f59e0b,#dc2626)}',
    '.dlg .hint{padding:10px 0 0;max-width:none}',
    '.foot{margin-top:12px;display:flex;justify-content:center;align-items:center;font-size:12px}',
    '.foot button{display:inline-flex;align-items:center;gap:4px;background:transparent;border:0;color:#94a3b8;cursor:pointer;font-size:12px;padding:4px 8px;border-radius:8px}',
    '.foot .bico{width:12px;height:12px}',
    '.foot button:hover{background:#f1f5f9;color:#475569}',
    '.dlg label{display:block;font-size:12px;color:#64748b;margin:12px 0 5px;font-weight:600}',
    '.dlg input{width:100%;box-sizing:border-box;padding:9px 11px;border:1px solid #dfe5ec;border-radius:9px;font:inherit;font-size:14px;background:#f8fafc;color:#1f2430}',
    '.dlg input:focus{outline:0;border-color:#2b6cb0;background:#fff}',
    '.pass-wrap{position:relative}',
    '.pass-wrap input{padding-right:38px}',
    '.code-wrap{display:flex;gap:8px;align-items:stretch}',
    '.code-wrap input{flex:1;min-width:0;height:38px;box-sizing:border-box;letter-spacing:1px;font-variant-numeric:tabular-nums}',
    '.code-wrap .b{flex:0 0 auto;width:auto;white-space:nowrap;padding:0 12px;height:38px;border-radius:9px;font-size:13px}',
    '.eye{position:absolute;right:6px;top:50%;transform:translateY(-50%);width:28px;height:28px;border:0;background:transparent;color:#94a3b8;cursor:pointer;display:flex;align-items:center;justify-content:center;border-radius:6px;padding:0}',
    '.eye:hover{background:#eef1f5;color:#475569}',
    '.eye svg{width:16px;height:16px;display:block}',
    '.eye .eye-off{display:none}',
    '.eye.shown .eye-on{display:none}',
    '.eye.shown .eye-off{display:block}',
    '@keyframes ppfade{from{opacity:0}to{opacity:1}}',
    '@keyframes pppop{from{opacity:0;transform:translateY(10px) scale(.98)}to{opacity:1;transform:none}}',
    '.mask{animation:ppfade .16s ease both}',
    '.dlg{animation:pppop .18s ease both}',
    '.shop-dlg{width:min(360px,92vw)}',
    '.shop-body{padding:14px}',
    '.shop-redeem-entry{margin-top:12px}',
    '.shop-redeem{padding:2px 0}',
    '.shop-pending{border:1px solid #fde3c8;background:#fff8ef;border-radius:12px;padding:12px;margin-top:12px}',
    '.shop-pending b{font-size:12px;color:#b45309;display:block;margin-bottom:8px}',
    '.sp-row{display:flex;justify-content:space-between;gap:8px;font-size:13px;color:#1f2430;margin-bottom:4px}',
    '.sp-row em{font-style:normal;font-weight:800;color:#dd6b20;white-space:nowrap}',
    '.shop-pending i{font-style:normal;font-size:11px;color:#94a3b8;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-all}',
    '.sp-actions{display:flex;gap:8px;margin-top:10px}',
    '.sp-actions button{flex:1;padding:8px 0}',
    '.shop-item{display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid #eef2f7}',
    '.shop-item:last-child{border-bottom:0}',
    '.shop-item .si{display:flex;flex-direction:column;min-width:0;flex:1 1 auto}',
    '.shop-item .si b{font-size:13px;color:#1f2430;word-break:break-word;line-height:1.4}',
    '.shop-item .si i{font-style:normal;font-size:11px;color:#94a3b8}',
    '.shop-item .price{font-size:16px;font-weight:800;color:#dd6b20;white-space:nowrap;margin-left:auto;letter-spacing:-.3px}',
    '.shop-item .price em{font-style:normal;font-size:11px;font-weight:700;margin-right:1px}',
    '.shop-item button{width:auto;flex:0 0 auto;padding:7px 14px}',
    '.shop-pay{text-align:center;padding:6px 0 2px}',
    '.shop-pay p{font-size:12px;color:#475569;margin:0 0 12px;word-break:break-all}',
    '.pay-info{display:flex;flex-direction:column;gap:5px;padding:4px 0 16px;text-align:left}',
    '.pay-info b{font-size:14px;color:#1f2430;line-height:1.4;word-break:break-word}',
    '.pay-info em{font-style:normal;font-size:22px;font-weight:800;color:#dd6b20;letter-spacing:-.4px}',
    '.pay-info i{font-style:normal;font-size:11px;color:#94a3b8;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-all}',
    '.shop-done{text-align:center;padding:8px 0 2px}',
    '.shop-done .ok{display:inline-flex;width:42px;height:42px;border-radius:50%;background:#e7f7ee;color:#16a34a;font-size:22px;font-weight:800;align-items:center;justify-content:center;margin-bottom:10px}',
    '.shop-done b{display:block;font-size:15px;color:#1f2430;margin-bottom:5px}',
    '.shop-done i{display:block;font-style:normal;font-size:12px;color:#64748b;margin-bottom:14px}',
    '.shop-done button{width:auto;padding:8px 22px;margin:0 auto}',
    '.pp{position:fixed;z-index:2147483647;inset:0;background:#000;display:flex;align-items:center;',
    'justify-content:center;pointer-events:auto;overflow:hidden}',
    '.pp video{width:100%;height:100%;max-width:none;max-height:none;object-fit:contain;background:#000}',
    '.pp .top{position:absolute;top:0;left:0;right:0;display:flex;gap:10px;align-items:center;',
    'padding:10px 12px;color:#fff;font-size:14px;background:linear-gradient(rgba(0,0,0,.7),rgba(0,0,0,0));',
    'transition:opacity .25s ease;z-index:2}',
    '.pp .top.hide{opacity:0;pointer-events:none}',
    '.pp .top span{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.pp button{background:rgba(255,255,255,.18);color:#fff;border:0;border-radius:8px;padding:6px 12px;cursor:pointer}',
  ].join('');

  let root = null;
  let hostEl = null;
  let pos = store.get(KEY_POS, null);
  let latestVer = '';
  let ppEls = null;

  function buildPanel() {
    hostEl = document.createElement('div');
    hostEl.className = 'host';
    root = hostEl.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = CSS;
    root.append(style);

    const wrap = document.createElement('div');
    wrap.innerHTML = [
      '<div class="card" data-card>',
      '  <div class="bar" data-bar>',
      '    <span class="t">momoso</span>',
      '    <button class="b c" data-acct title="账号" aria-label="账号">',
      '      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 8.2a3.1 3.1 0 1 0 0-6.2 3.1 3.1 0 0 0 0 6.2Zm0 1.4c-3.1 0-5.6 1.7-5.6 3.8V14h11.2v-.6c0-2.1-2.5-3.8-5.6-3.8Z" fill="currentColor"/></svg>',
      '    </button>',
      '    <button class="b p" data-play disabled title="播放" aria-label="播放">',
      '      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.6 2.6v10.8L13.2 8 4.6 2.6Z" fill="currentColor"/></svg>',
      '    </button>',
      '    <button class="b c" data-download disabled title="下载" aria-label="下载">',
      '      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.2v8.1M4.7 7.2 8 10.5l3.3-3.3M3 13.2h10" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      '    </button>',
      `    <span class="ver" data-ver title="当前版本 v${VERSION}">v${VERSION}</span>`,
      '  </div>',
      '  <p class="bubble" data-hint hidden></p>',
      '</div>',
      '<div class="mask" data-mask hidden>',
      '  <div class="dlg">',
      '    <div class="dhead">',
      '      <span class="dlogo">m</span>',
      '      <b>momoso</b>',
      '      <button class="dx" data-acct-close type="button" title="关闭" aria-label="关闭">×</button>',
      '    </div>',
      '    <div data-auth hidden>',
      '      <div class="seg">',
      '        <span class="seg-pill" data-seg-pill></span>',
      '        <button class="seg-b on" data-seg="login" type="button">登录</button>',
      '        <button class="seg-b" data-seg="register" type="button">注册</button>',
      '      </div>',
      '      <label for="liteEmail">邮箱</label>',
      '      <input data-email id="liteEmail" type="email" placeholder="you@example.com" autocomplete="email" spellcheck="false">',
      '      <div data-code-row hidden>',
      '        <label for="liteCode">邮箱验证码</label>',
      '        <div class="code-wrap">',
      '          <input data-code id="liteCode" inputmode="numeric" maxlength="6" placeholder="6 位数字" autocomplete="one-time-code">',
      '          <button class="b c" type="button" data-send-code>发送验证码</button>',
      '        </div>',
      '        <p class="hint" data-code-msg hidden></p>',
      '      </div>',
      '      <label for="litePass">密码</label>',
      '      <div class="pass-wrap">',
      '        <input data-pass id="litePass" type="password" placeholder="至少 8 位" autocomplete="current-password">',
      '        <button class="eye" type="button" data-eye aria-label="显示密码">',
      '          <svg class="eye-on" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.2c-3 0-5.5 1.9-6.7 4.8C2.5 10.9 5 12.8 8 12.8s5.5-1.9 6.7-4.8C13.5 5.1 11 3.2 8 3.2Zm0 8.1A3.3 3.3 0 1 1 8 4.7a3.3 3.3 0 0 1 0 6.6Zm0-1.5a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6Z" fill="currentColor"/></svg>',
      '          <svg class="eye-off" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 2l12 12-1.1 1.1-2.2-2.2A6.9 6.9 0 0 1 8 13.3c-3 0-5.5-1.9-6.7-4.8a7.7 7.7 0 0 1 2.2-3.1L1 3.1 2 2Zm3.6 4.7A3.3 3.3 0 0 0 9.9 11L5.6 6.7ZM8 3.2c3 0 5.5 1.9 6.7 4.8a7.7 7.7 0 0 1-1.7 2.6l-1.1-1.1a5.9 5.9 0 0 0 1.3-1.5A5.7 5.7 0 0 0 8 4.7c-.4 0-.8 0-1.2.1L5.6 3.6c.8-.3 1.6-.4 2.4-.4Z" fill="currentColor"/></svg>',
      '        </button>',
      '      </div>',
      '      <p class="hint" data-authmsg hidden></p>',
      '      <button class="b p full" data-auth-submit type="button">登录</button>',
      '      <p class="fine" data-auth-fine>还没有账号？点上面的「注册」，注册即登录。</p>',
      '    </div>',
      '    <div data-info hidden>',
      '      <div class="who" data-who>',
      '        <span class="ava" data-ava>?</span>',
      '        <span class="who-txt"><b data-username>—</b><i data-user-sub>普通会员</i></span>',
      '        <button class="who-vip" type="button" data-vip-action>',
      '          <svg class="bico" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.2 12.4h11.6l1.1-7.6-3.8 2.4L8 2.6 4.9 7.2.9 4.8z" fill="currentColor"/></svg>',
      '          <span data-vip-label>开通 VIP</span>',
      '        </button>',
      '      </div>',
      '      <div class="stat">',
      '        <div class="stat-row"><span class="rowlabel"><svg class="rowico" viewBox="0 0 16 16" aria-hidden="true"><path d="M9.3 1.2 3.8 8.4h3.1L6.7 14.8l5.5-7.4H9L9.3 1.2Z" fill="currentColor"/></svg><span>剩余次数</span></span><b data-left>—</b></div>',
      '        <div class="meter"><i data-fill></i></div>',
      '      </div>',
      '      <div class="kv"><span class="rowlabel"><svg class="rowico" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 5.8h12v2.1H2V5.8Zm1 3.1h10v4.6H3V8.9ZM7.2 2.2c-1.6 0-2.7.8-2.7 1.9 0 .6.4 1.1 1 1.2h1.7V2.2Zm1.6 0v3.1h1.7c.6-.1 1-.6 1-1.2 0-1.1-1.1-1.9-2.7-1.9Z" fill="currentColor"/></svg><span>免费次数</span></span><b data-claim>—</b></div>',
      '      <button class="b w full" data-get>',
      '        <svg class="bico" data-get-ico viewBox="0 0 16 16" aria-hidden="true"><path d="M2 5.8h12v2.1H2V5.8Zm1 3.1h10v4.6H3V8.9ZM7.2 2.2c-1.6 0-2.7.8-2.7 1.9 0 .6.4 1.1 1 1.2h1.7V2.2Zm1.6 0v3.1h1.7c.6-.1 1-.6 1-1.2 0-1.1-1.1-1.9-2.7-1.9Z" fill="currentColor"/></svg>',
      '        <span data-get-text>免费领取 10 次播放</span>',
      '      </button>',
      '      <p class="hint" data-hint2 hidden></p>',
      '      <div class="foot"><button data-logout type="button"><svg class="bico" viewBox="0 0 16 16" aria-hidden="true"><path d="M6.2 2H3.5A1.5 1.5 0 0 0 2 3.5v9A1.5 1.5 0 0 0 3.5 14h2.7v-1.5H3.5v-9h2.7V2Zm3.3 2.7L11.9 8l-2.4 3.3-1.2-.9 1.2-1.6H5.6V7.2h3.9L8.3 5.6l1.2-.9Z" fill="currentColor"/></svg><span>退出登录</span></button></div>',
      '    </div>',
      '  </div>',
      '</div>',
      '<div class="mask" data-shop-mask hidden>',
      '  <div class="dlg shop-dlg">',
      '    <div class="dhead">',
      '      <span class="dlogo">m</span>',
      '      <b>开通 VIP</b>',
      '      <button class="dx" data-shop-close type="button" title="关闭" aria-label="关闭">×</button>',
      '    </div>',
      '    <div class="shop-body" data-shop>',
      '      <div data-shop-list></div>',
      '      <div class="shop-pending" data-shop-pending hidden>',
      '        <b>待支付订单</b>',
      '        <div class="sp-row"><span data-pending-title></span><em data-pending-amount></em></div>',
      '        <i data-pending-order></i>',
      '        <div class="sp-actions">',
      '          <button class="b p" type="button" data-pending-pay>继续支付</button>',
      '          <button class="b" type="button" data-pending-cancel>取消</button>',
      '        </div>',
      '      </div>',
      '      <div class="shop-redeem-entry" data-shop-redeem-entry>',
      '        <button class="b" type="button" data-shop-redeem>我有兑换码</button>',
      '        <button class="b tg" type="button" data-shop-telegram style="margin-top:8px">Telegram 商城购买</button>',
      '      </div>',
      '      <div class="shop-redeem" data-shop-redeem-view hidden>',
      '        <p class="fine" style="margin:0 0 8px">输入兑换码，立即开通 VIP</p>',
      '        <input data-redeem-code placeholder="兑换码" autocomplete="off" style="width:100%;box-sizing:border-box;padding:9px 11px;border:1px solid #dfe5ec;border-radius:9px;font:inherit;font-size:14px;text-transform:uppercase">',
      '        <div class="sp-actions" style="margin-top:8px">',
      '          <button class="b p" type="button" data-redeem-submit>兑换</button>',
      '          <button class="b" type="button" data-redeem-back>返回</button>',
      '        </div>',
      '      </div>',
      '      <div class="shop-pay" data-shop-pay hidden>',
      '        <div class="pay-info">',
      '          <b data-shop-title></b>',
      '          <em data-shop-amount></em>',
      '          <i data-shop-order></i>',
      '        </div>',
      '        <button class="b p full" type="button" data-shop-openpay>打开支付页</button>',
      '        <p class="fine">扫码付款后，VIP 会自动开通，无需回来操作。</p>',
      '      </div>',
      '      <div class="shop-done" data-shop-done hidden>',
      '        <span class="ok">✓</span>',
      '        <b data-shop-done-title>开通成功</b>',
      '        <i data-shop-done-until></i>',
      '        <button class="b" type="button" data-shop-done-close>完成</button>',
      '      </div>',
      '      <p class="hint" data-shop-msg hidden></p>',
      '    </div>',
      '  </div>',
      '</div>',
    ].join('\n');
    root.append(...wrap.children);

    applyPos();

    const bar = root.querySelector('[data-bar]');
    const card = root.querySelector('[data-card]');

    dragify(bar, card, () => card.getBoundingClientRect());

    root.querySelector('[data-acct]').addEventListener('click', openAcct);
    root.querySelector('[data-acct-close]').addEventListener('click', closeAcct);
    root.querySelector('[data-mask]').addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeAcct();
    });
    root.querySelector('[data-get]').addEventListener('click', onGetClick);
    root.querySelectorAll('[data-seg]').forEach((b) => {
      b.addEventListener('click', () => setAcctMode(b.getAttribute('data-seg')));
    });
    root.querySelector('[data-auth-submit]').addEventListener('click', () => onAuthClick());
    const sendCodeBtn = root.querySelector('[data-send-code]');
    if (sendCodeBtn) sendCodeBtn.addEventListener('click', () => onSendCode());
    root.querySelector('[data-eye]').addEventListener('click', () => {
      const p = root.querySelector('[data-pass]');
      const eye = root.querySelector('[data-eye]');
      const show = p.type === 'password';
      p.type = show ? 'text' : 'password';
      eye.classList.toggle('shown', show);
      eye.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
    });
    root.querySelector('[data-logout]').addEventListener('click', onLogoutClick);
    root.querySelector('[data-vip-action]').addEventListener('click', openShop);
    root.querySelector('[data-shop-close]').addEventListener('click', closeShop);
    root.querySelector('[data-shop-redeem]').addEventListener('click', () => showRedeemView(true));
    root.querySelector('[data-shop-telegram]').addEventListener('click', () => {
      openUrl(shopStoreUrl || 'https://t.me/momosopay_bot');
    });
    root.querySelector('[data-redeem-back]').addEventListener('click', () => showRedeemView(false));
    root.querySelector('[data-redeem-submit]').addEventListener('click', submitRedeemCode);
    root.querySelector('[data-redeem-code]').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submitRedeemCode();
    });
    root.querySelector('[data-shop-done-close]').addEventListener('click', () => {
      const e = shopEls();
      e.done.hidden = true;
      e.list.hidden = false;
      loadShop();
    });
    root.querySelector('[data-shop-mask]').addEventListener('click', (e) => {
      if (e.target !== e.currentTarget) return;
      const pay = root.querySelector('[data-shop-pay]');
      if (pay && !pay.hidden) return;
      closeShop();
    });
    root.querySelector('[data-play]').addEventListener('click', withBusy(unlockAndPlay));

    const dlBtn = root.querySelector('[data-download]');
    if (dlBtn) {
      dlBtn.addEventListener('click', async () => {
        if (dlBtn.disabled) return;
        dlBtn.disabled = true;
        try {
          await downloadFromPanel(null);
        } catch (e) {
          setHint((e && e.message) || '下载失败', true);
        } finally {
          dlBtn.disabled = false;
        }
      });
    }

    document.documentElement.appendChild(hostEl);
    return hostEl;
  }

  function openAcct() {
    const m = root && root.querySelector('[data-mask]');
    if (m) m.hidden = false;
    const shopMask = root && root.querySelector('[data-shop-mask]');
    if (shopMask) shopMask.hidden = true;
    setAcctMode(acctMode);
    render();
    if (account && account.token) refreshMe({ quiet: true }).then(render);
  }

  function closeAcct() {
    const m = root && root.querySelector('[data-mask]');
    if (m) m.hidden = true;
    const shopMask = root && root.querySelector('[data-shop-mask]');
    if (shopMask) shopMask.hidden = true;
  }

  let shopTimer = null;
  let shopPending = null;
  let shopStoreUrl = '';

  function shopEls() {
    return {
      mask: root.querySelector('[data-shop-mask]'),
      acctMask: root.querySelector('[data-mask]'),
      shop: root.querySelector('[data-shop]'),
      list: root.querySelector('[data-shop-list]'),
      pay: root.querySelector('[data-shop-pay]'),
      payTitle: root.querySelector('[data-shop-title]'),
      payAmount: root.querySelector('[data-shop-amount]'),
      payOrder: root.querySelector('[data-shop-order]'),
      openPay: root.querySelector('[data-shop-openpay]'),
      done: root.querySelector('[data-shop-done]'),
      doneTitle: root.querySelector('[data-shop-done-title]'),
      doneUntil: root.querySelector('[data-shop-done-until]'),
      doneClose: root.querySelector('[data-shop-done-close]'),
      redeemEntry: root.querySelector('[data-shop-redeem-entry]'),
      redeemView: root.querySelector('[data-shop-redeem-view]'),
      redeemCode: root.querySelector('[data-redeem-code]'),
      pending: root.querySelector('[data-shop-pending]'),
      pendingTitle: root.querySelector('[data-pending-title]'),
      pendingAmount: root.querySelector('[data-pending-amount]'),
      pendingOrder: root.querySelector('[data-pending-order]'),
      pendingPay: root.querySelector('[data-pending-pay]'),
      pendingCancel: root.querySelector('[data-pending-cancel]'),
      msg: root.querySelector('[data-shop-msg]'),
    };
  }

  function setShopMsg(text, bad) {
    const m = shopEls().msg;
    if (!m) return;
    m.hidden = !text;
    m.textContent = text || '';
    m.style.color = bad ? '#dc2626' : '';
  }

  function openShop() {
    if (!account || !account.token) {
      openAcct();
      return;
    }
    const e = shopEls();
    if (e.acctMask) e.acctMask.hidden = true;
    e.mask.hidden = false;
    e.list.hidden = false;
    e.pay.hidden = true;
    e.done.hidden = true;
    e.redeemEntry.hidden = false;
    e.redeemView.hidden = true;
    setShopMsg('');
    loadShop();
  }

  function closeShop() {
    const e = shopEls();
    e.mask.hidden = true;
    e.list.hidden = false;
    e.pay.hidden = true;
    if (account && account.token) render();
  }

  async function loadShop() {
    const e = shopEls();
    e.list.innerHTML = '<p class="fine">正在加载商品…</p>';
    void loadPending();
    const r = await apiFetch('GET', '/api/shop/products');
    shopStoreUrl = (r.data && r.data.storeUrl) || '';
    if (r.status !== 200) {
      e.list.innerHTML = '';
      setShopMsg(errText(r, '商品加载失败，稍后再试。'), true);
      return;
    }
    const products = (r.data && r.data.products) || [];
    if (!products.length) {
      e.list.innerHTML = '<p class="fine">暂时没有可购买的商品。</p>';
      return;
    }
    e.list.innerHTML = products
      .map(
        (p) =>
          '<div class="shop-item">' +
          '<span class="si"><b>' +
          escapeHtml(p.title) +
          '</b><i>' +
          Number(p.days) +
          ' 天会员</i></span>' +
          '<span class="price"><em>¥</em>' +
          money(p.price) +
          '</span>' +
          '<button class="b p" type="button" data-buy="' +
          escapeHtml(p.id) +
          '">购买</button>' +
          '</div>'
      )
      .join('');
    e.list.querySelectorAll('[data-buy]').forEach((b) => {
      b.addEventListener('click', () => buyProduct(b.getAttribute('data-buy')));
    });
  }

  async function loadPending() {
    const e = shopEls();
    if (!account || !account.token) {
      e.pending.hidden = true;
      return;
    }
    const r = await apiFetch('GET', '/api/shop/pending');
    const order = r.status === 200 && r.data ? r.data.order : null;
    shopPending = order || null;
    if (!order) {
      e.pending.hidden = true;
      return;
    }
    e.pending.hidden = false;
    e.pendingTitle.textContent = order.title;
    e.pendingAmount.textContent = '¥' + money(order.amount);
    e.pendingOrder.textContent = '订单号 ' + order.id;
    e.pendingPay.onclick = () => {
      e.pending.hidden = true;
      e.list.hidden = true;
      showPay(order);
      pollOrder(order.id);
    };
    e.pendingCancel.onclick = async () => {
      e.pendingCancel.disabled = true;
      const c = await apiFetch('POST', '/api/shop/order/' + encodeURIComponent(order.id) + '/cancel');
      e.pendingCancel.disabled = false;
      if (c.status !== 200) return setShopMsg(errText(c, '取消失败，稍后再试。'), true);
      setShopMsg('已取消未支付订单。');
      loadShop();
    };
  }

  async function buyProduct(productId) {
    if (shopPending) {
      showPay(shopPending);
      pollOrder(shopPending.id);
      setShopMsg('你有一笔待支付订单，已为你打开');
      return;
    }
    setShopMsg('正在创建订单…');
    const r = await apiFetch('POST', '/api/shop/order', { productId });
    if (r.status !== 200) {
      return setShopMsg(
        errText(r, '下单失败，稍后再试。') + ' 也可以点下方「Telegram 商城购买」，买完回来兑换。',
        true
      );
    }
    const order = r.data && r.data.order;
    if (!order) {
      return setShopMsg('下单失败，稍后再试。也可以点下方「Telegram 商城购买」，买完回来兑换。', true);
    }
    showPay(order);
    pollOrder(order.id);
  }

  function showPay(order) {
    const e = shopEls();
    e.list.hidden = true;
    e.pending.hidden = true;
    e.redeemEntry.hidden = true;
    e.redeemView.hidden = true;
    e.pay.hidden = false;
    e.payTitle.textContent = order.title;
    e.payAmount.textContent = '¥' + money(order.amount);
    e.payOrder.textContent = '订单号 ' + order.id;
    if (order.payUrl) {
      e.openPay.hidden = false;
      e.openPay.onclick = () => openUrl(order.payUrl);
      setShopMsg('');
    } else {
      e.openPay.hidden = true;
      setShopMsg('正在创建支付单，请稍候…');
    }
  }

  function showSuccess(order) {
    const e = shopEls();
    e.list.hidden = true;
    e.pay.hidden = true;
    e.redeemEntry.hidden = true;
    e.redeemView.hidden = true;
    e.done.hidden = false;
    setShopMsg('');
    if (e.doneTitle) e.doneTitle.textContent = '开通成功';
    const until = me && me.vip && me.vip.until ? String(me.vip.until).slice(0, 10) : '';
    e.doneUntil.textContent = until ? 'VIP 有效期至 ' + until : 'VIP 已生效';
  }

  function showRedeemSuccess() {
    const e = shopEls();
    e.list.hidden = true;
    e.pending.hidden = true;
    e.pay.hidden = true;
    e.redeemEntry.hidden = true;
    e.redeemView.hidden = true;
    e.done.hidden = false;
    setShopMsg('');
    if (e.doneTitle) e.doneTitle.textContent = '兑换成功';
    const until = me && me.vip && me.vip.until ? String(me.vip.until).slice(0, 10) : '';
    e.doneUntil.textContent = until ? 'VIP 有效期至 ' + until : 'VIP 已生效';
  }

  function showRedeemView(show) {
    const e = shopEls();
    e.redeemEntry.hidden = show;
    e.redeemView.hidden = !show;
    if (show) {
      e.list.hidden = true;
      e.pending.hidden = true;
      e.pay.hidden = true;
      e.done.hidden = true;
      setShopMsg('');
      if (e.redeemCode) e.redeemCode.focus();
    } else {
      e.list.hidden = false;
      loadShop();
    }
  }

  async function submitRedeemCode() {
    const e = shopEls();
    const code = String((e.redeemCode && e.redeemCode.value) || '')
      .trim()
      .toUpperCase();
    if (!code) return setShopMsg('请输入兑换码', true);
    const r = await apiFetch('POST', '/api/redeem', { code });
    if (!r || r.status !== 200) return setShopMsg(errText(r, '兑换失败，稍后再试。'), true);
    if (e.redeemCode) e.redeemCode.value = '';
    setShopMsg('');
    refreshMe({ quiet: true }).then(() => {
      render();
      showRedeemSuccess();
    });
  }

  function pollOrder(id) {
    if (shopTimer) clearInterval(shopTimer);
    shopTimer = setInterval(async () => {
      const r = await apiFetch('GET', '/api/shop/order/' + encodeURIComponent(id));
      if (r.status !== 200) return;
      const o = r.data && r.data.order;
      if (!o) return;
      if (o.status === 'created' && o.payUrl) showPay(o);
      if (o.status === 'fulfilled') {
        clearInterval(shopTimer);
        shopTimer = null;
        const e = shopEls();
        e.pay.hidden = true;
        e.list.hidden = true;
        refreshMe({ quiet: true }).then(() => {
          render();
          showSuccess(o);
        });
      }
      if (o.status === 'failed' || o.status === 'expired') {
        clearInterval(shopTimer);
        shopTimer = null;
        const e = shopEls();
        e.pay.hidden = true;
        e.list.hidden = false;
        e.redeemEntry.hidden = false;
        setShopMsg(
          (o.error || '订单已失效，请重新购买。') + ' 也可以点下方「Telegram 商城购买」，买完回来兑换。',
          true
        );
        loadShop();
      }
    }, 3000);
  }

  let acctMode = 'login';

  function setAcctMode(m) {
    acctMode = m === 'register' ? 'register' : 'login';
    if (!root) return;
    const seg = root.querySelector('.seg');
    if (seg) seg.classList.toggle('reg', acctMode === 'register');
    root.querySelectorAll('[data-seg]').forEach((b) => {
      b.classList.toggle('on', b.getAttribute('data-seg') === acctMode);
    });
    const submit = root.querySelector('[data-auth-submit]');
    if (submit) submit.textContent = acctMode === 'register' ? '注册并登录' : '登录';
    const pass = root.querySelector('[data-pass]');
    if (pass) pass.placeholder = acctMode === 'register' ? '至少 8 位，建议字母+数字' : '至少 8 位';
    const fine = root.querySelector('[data-auth-fine]');
    if (fine) {
      fine.textContent = acctMode === 'register'
        ? '注册成功会直接登录。已有账号？点上面的「登录」。'
        : '还没有账号？点上面的「注册」，注册即登录。';
    }
    const codeRow = root.querySelector('[data-code-row]');
    if (codeRow) codeRow.hidden = acctMode !== 'register';
  }

  let codeCountdown = 0;
  let codeTimer = null;

  async function onSendCode() {
    if (!root) return;
    const btn = root.querySelector('[data-send-code]');
    const msg = root.querySelector('[data-code-msg]');
    const emailEl = root.querySelector('[data-email]');
    const email = String((emailEl && emailEl.value) || '').trim();
    const say = (t, bad) => {
      if (!msg) return;
      msg.hidden = !t;
      msg.className = 'hint' + (bad ? ' err' : ' ok');
      msg.textContent = t || '';
    };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return say('先填一个正确的邮箱', true);
    if (codeCountdown > 0) return;

    if (btn) btn.disabled = true;
    say('正在发送…');
    try {
      const r = await apiFetch('POST', '/api/register/code', { email }, { token: '' });
      if (!r || r.status !== 200) {
        if (btn) btn.disabled = false;
        return say(errText(r, '发送失败，稍后再试'), true);
      }
      say('验证码已发送，10 分钟内有效。没收到请看下垃圾箱；如果 5 分钟后仍没有，可能这个邮箱已经注册过，请直接登录。');
      codeCountdown = 60;
      if (btn) btn.textContent = codeCountdown + ' 秒后重发';
      if (codeTimer) clearInterval(codeTimer);
      codeTimer = setInterval(() => {
        codeCountdown -= 1;
        if (codeCountdown <= 0) {
          clearInterval(codeTimer);
          codeTimer = null;
          if (btn) {
            btn.disabled = false;
            btn.textContent = '发送验证码';
          }
        } else if (btn) {
          btn.textContent = codeCountdown + ' 秒后重发';
        }
      }, 1000);
    } catch (e) {
      if (btn) btn.disabled = false;
      say('发送失败：' + ((e && e.message) || e), true);
    }
  }

  async function onAuthClick() {
    if (!root) return;
    const mode = acctMode;
    const emailEl = root.querySelector('[data-email]');
    const passEl = root.querySelector('[data-pass]');
    const msgEl = root.querySelector('[data-authmsg]');
    const say = (t, bad) => {
      if (!msgEl) return;
      msgEl.hidden = !t;
      msgEl.className = 'hint' + (bad ? ' err' : ' ok');
      msgEl.textContent = t || '';
    };
    const email = String((emailEl && emailEl.value) || '').trim();
    const password = String((passEl && passEl.value) || '');
    const codeEl = root.querySelector('[data-code]');
    const code = String((codeEl && codeEl.value) || '').trim();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return say('邮箱格式不对（例：you@example.com）', true);
    if (password.length < 8) return say('密码至少 8 位', true);
    if (mode === 'register' && !code) return say('请填写邮箱验证码', true);

    say(mode === 'register' ? '正在注册…' : '正在登录…');
    const r = await doAuth(mode, email, password, code);
    if (!r.ok) return say(r.message, true);
    if (passEl) passEl.value = '';
    say('');
    render();
    refreshMe({ quiet: true }).then(render).catch(() => {});
  }

  function onLogoutClick() {
    doLogout();
    render();
  }

  function applyPos() {
    const el = root.querySelector('[data-card]');
    if (!el) return;

    const r = el.getBoundingClientRect();
    const w = r.width || 74;
    const h = r.height || 44;
    const maxX = Math.max(8, window.innerWidth - w - 8);
    const maxY = Math.max(8, window.innerHeight - h - 8);
    const p = pos || { x: maxX, y: 70 };
    const x = Math.min(Math.max(8, Number(p.x) || maxX), maxX);
    const y = Math.min(Math.max(8, Number(p.y) || 70), maxY);
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    pos = { x, y };
  }

  function dragify(handle, target, rectOf) {
    let dragging = false;
    let moved = false;
    let sx = 0;
    let sy = 0;
    let ox = 0;
    let oy = 0;

    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      dragging = true;
      moved = false;
      sx = e.clientX;
      sy = e.clientY;
      const r = rectOf();
      ox = r.left;
      oy = r.top;
    });

    handle.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - sx;
      const dy = e.clientY - sy;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 5) return;
      if (!moved) {
        moved = true;
        try {
          handle.setPointerCapture(e.pointerId);
        } catch {
        }
      }
      target.style.left = `${Math.max(0, ox + dx)}px`;
      target.style.top = `${Math.max(0, oy + dy)}px`;
      target.style.position = 'fixed';
    });

    const end = (e) => {
      if (!dragging) return;
      dragging = false;
      if (!moved) return;
      try {
        handle.releasePointerCapture(e.pointerId);
      } catch {
      }
      const r = rectOf();
      const mid = r.left + r.width / 2;
      const x = mid < window.innerWidth / 2 ? 8 : Math.max(8, window.innerWidth - r.width - 8);
      pos = { x, y: r.top };
      store.set(KEY_POS, pos);
      applyPos();
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  /*
   *
   *
   */
  let hintTimer = 0;

  function setHint(text, isErr = false) {
    writeHint('[data-hint]', text, isErr ? 'err' : '');
    writeHint('[data-hint2]', text, isErr ? 'err' : '');
    clearTimeout(hintTimer);
    if (!text) return;
    hintTimer = setTimeout(() => setHint(''), 5000);
  }

  function setHintOk(text) {
    writeHint('[data-hint]', text, 'ok');
    writeHint('[data-hint2]', text, 'ok');
    clearTimeout(hintTimer);
    if (!text) return;
    hintTimer = setTimeout(() => setHint(''), 5000);
  }

  function writeHint(sel, text, kind) {
    const el = root && root.querySelector(sel);
    if (!el) return;
    const base = sel === '[data-hint]' ? 'bubble' : 'hint';
    el.textContent = text || '';
    el.hidden = !text;
    el.className = `${base}${kind ? ` ${kind}` : ''}`;
  }

  function withBusy(fn) {
    return async () => {
      if (busy) return;
      busy = true;
      try {
        render();
        await fn();
      } finally {
        busy = false;
        render();
      }
    };
  }

  async function onGetClick() {
    if (busy) return;
    if (account && account.token) {
      await refreshMe({ quiet: true });
      render();
    }
    const q = me && me.quota;
    if (q && q.unlimited) {
      setHintOk('VIP 不限次数，不需要签到。');
      return;
    }
    if (me && me.checkin && me.checkin.done) {
      setHintOk('今天已经签到过了，明天再来。');
      return;
    }
    if ((me && me.tg && me.tg.bound) || (q && Number(q.total) > 0)) {
      openUrl(CHECKIN_GROUP);
      setHintOk('已打开签到群。在群里发送「签到」即可随机加次数，每天一次。');
      startCheckinPoll();
      return;
    }
    if (!account) {
      openAcct();
      setHint('先登录或注册一个账号。', true);
      return;
    }
    busy = true;
    render();
    try {
      setHint('正在准备领取…');
      const c = await requestClaim();
      if (c.done) {
        setHintOk(c.message);
        await refreshMe();
        return;
      }
      if (c.url) {
        openUrl(c.url);
        setHint('已打开 Telegram：点「开始」→ 订阅频道 → 回机器人点「我已订阅」。领到后这里会自动变绿。');
        startClaimPoll((why) => {
          if (why === 'bound') setHintOk('领取成功，现在可以解锁播放了。');
          else setHint('还没检测到领取成功。如果已经订阅过，回机器人点一下「我已订阅」。');
        });
        return;
      }
      setHint(c.message, true);
    } catch (e) {
      setHint(e.message || '领取失败，稍后再试。', true);
    } finally {
      busy = false;
      render();
    }
  }

  function openPlayer(title) {
    if (!ppEls) {
      const wrap = document.createElement('div');
      wrap.className = 'pp';
      wrap.setAttribute('data-pp', '');
      wrap.innerHTML = [
        '<div class="top" data-pp-bar>',
        '  <span data-pp-title></span>',
        '  <button data-pp-rate>1×</button>',
        '  <button data-pp-full>全屏</button>',
        '  <button data-pp-close>关闭</button>',
        '</div>',
        '<video data-pp-v controls playsinline webkit-playsinline></video>',
      ].join('\n');
      root.append(wrap);
      wrap.querySelector('[data-pp-close]').addEventListener('click', closePlayer);
      wrap.querySelector('[data-pp-rate]').addEventListener('click', cycleRate);
      wrap.querySelector('[data-pp-full]').addEventListener('click', toggleFull);
      wrap.addEventListener('pointerdown', showControls);
      wrap.addEventListener('pointermove', showControls);
      document.addEventListener('fullscreenchange', syncFullBtn);
      document.addEventListener('webkitfullscreenchange', syncFullBtn);
      ppEls = wrap;
    }
    const t = ppEls.querySelector('[data-pp-title]');
    if (t) t.textContent = title || '正在播放';
    ppEls.hidden = false;
    showControls();
  }

  let ppTimer = null;

  function showControls() {
    const bar = ppEls && ppEls.querySelector('[data-pp-bar]');
    if (!bar) return;
    bar.classList.remove('hide');
    if (ppTimer) clearTimeout(ppTimer);
    ppTimer = setTimeout(() => bar.classList.add('hide'), 1500);
  }

  function playerVideo() {
    return ppEls && ppEls.querySelector('video');
  }

  const RATES = [1, 1.25, 1.5, 2, 0.75, 0.5];
  let rateIdx = 0;

  function cycleRate(e) {
    const v = playerVideo();
    rateIdx = (rateIdx + 1) % RATES.length;
    const rate = RATES[rateIdx];
    if (v) {
      try {
        v.playbackRate = rate;
      } catch {
      }
    }
    if (e && e.currentTarget) e.currentTarget.textContent = rate + '×';
  }

  function toggleFull() {
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    try {
      if (fsEl) {
        const p = typeof document.exitFullscreen === 'function'
          ? document.exitFullscreen()
          : document.webkitExitFullscreen && document.webkitExitFullscreen();
        if (p && typeof p.catch === 'function') p.catch(() => {});
        return;
      }
      if (ppEls && typeof ppEls.requestFullscreen === 'function') {
        const p = ppEls.requestFullscreen({ navigationUI: 'hide' });
        if (p && typeof p.catch === 'function') p.catch(() => {});
        return;
      }
      const v = playerVideo();
      if (v && typeof v.webkitEnterFullscreen === 'function') v.webkitEnterFullscreen();
    } catch {
    }
  }

  function syncFullBtn() {
    const btn = ppEls && ppEls.querySelector('[data-pp-full]');
    if (!btn) return;
    const on = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    btn.textContent = on ? '退出' : '全屏';
  }

  function closePlayer() {
    if (ppTimer) {
      clearTimeout(ppTimer);
      ppTimer = null;
    }
    if (pl.hls) {
      try {
        pl.hls.destroy();
      } catch {
      }
      pl.hls = null;
    }
    const v = playerVideo();
    if (v) {
      try {
        v.pause();
        v.removeAttribute('src');
        v.load();
      } catch {
      }
    }
    revokeBlobs();
    if (ppEls) ppEls.hidden = true;
  }

  function render() {
    if (!root) return;
    const userEl = root.querySelector('[data-username]');
    const leftEl = root.querySelector('[data-left]');
    const claimEl = root.querySelector('[data-claim]');
    const getBtn = root.querySelector('[data-get]');
    const playBtn = root.querySelector('[data-play]');
    const acctBtn = root.querySelector('[data-acct]');
    if (!playBtn || !acctBtn) return;

    const q = me && me.quota;
    const tg = me && me.tg;
    const hasQuota = Boolean(q && (q.unlimited || Number(q.total) > 0));
    const claimed = Boolean(tg && tg.bound);
    const logged = Boolean(account && account.token);

    const authEl = root.querySelector('[data-auth]');
    const infoEl = root.querySelector('[data-info]');
    if (authEl) authEl.hidden = logged;
    if (infoEl) infoEl.hidden = !logged;

    const avaEl = root.querySelector('[data-ava]');
    if (avaEl) {
      avaEl.textContent = account && account.username ? String(account.username).slice(0, 1).toUpperCase() : '?';
    }

    if (userEl) userEl.textContent = account ? account.username : '未登录';
    if (leftEl) {
      leftEl.textContent = q ? (q.unlimited ? '不限' : `${q.left} 次`) : '—';
      leftEl.title = q && q.expiring > 0 ? `其中签到 ${q.expiring} 次会过期` : '';
    }
    if (claimEl) {
      claimEl.textContent = !account ? '未登录' : hasQuota ? '已领取' : '未领取';
      const claimRow = claimEl.closest('.kv');
      if (claimRow) claimRow.style.display = hasQuota ? 'none' : '';
    }

    const vip = me && me.vip;
    const vipActive = Boolean(vip && vip.active);
    const avaBox = root.querySelector('[data-ava]');
    if (avaBox) avaBox.classList.toggle('vip', vipActive);
    const whoEl = root.querySelector('[data-who]');
    if (whoEl) whoEl.classList.toggle('vip', vipActive);
    const subEl = root.querySelector('[data-user-sub]');
    if (subEl) {
      subEl.textContent = vipActive
        ? (vip.until ? 'VIP 会员 · 至 ' + String(vip.until).slice(0, 10) : 'VIP 会员 · 永久有效')
        : '普通会员';
    }
    const vipAction = root.querySelector('[data-vip-action]');
    if (vipAction) {
      const label = vipAction.querySelector('[data-vip-label]');
      if (label) label.textContent = vipActive ? '续费' : '开通 VIP';
    }

    const fillEl = root.querySelector('[data-fill]');
    if (fillEl) {
      if (q && q.unlimited) {
        fillEl.style.width = '100%';
        fillEl.className = '';
      } else {
        const pct = q && q.total ? Math.max(0, Math.min(100, Math.round((q.left / q.total) * 100))) : 0;
        fillEl.style.width = pct + '%';
        fillEl.className = pct <= 20 ? 'low' : '';
      }
    }

    const canPlay = Boolean(q && (q.unlimited || Number(q.left) > 0));
    acctBtn.className = claimed ? 'b c' : 'b w';
    playBtn.className = canPlay ? 'b p' : 'b c';
    playBtn.disabled = busy;
    playBtn.title = canPlay ? '播放' : '先领取 10 次';
    playBtn.setAttribute('aria-label', playBtn.title);

    const dlBtn = root.querySelector('[data-download]');
    if (dlBtn) {
      dlBtn.disabled = busy || !canPlay;
      dlBtn.title = canPlay ? '下载' : '先领取 10 次';
      dlBtn.setAttribute('aria-label', dlBtn.title);
    }

    if (getBtn) {
      getBtn.title = '';
      const getText = root.querySelector('[data-get-text]');
      const getIco = root.querySelector('[data-get-ico]');
      let icon = 'gift';
      if (q && q.unlimited) {
        if (getText) getText.textContent = 'VIP · 不限次数';
        getBtn.disabled = true;
        icon = 'crown';
      } else if (me && me.checkin && me.checkin.done) {
        if (getText) getText.textContent = '今日已签到';
        getBtn.disabled = true;
        getBtn.title = '明天再来；每天可在签到群发送「签到」一次';
        icon = 'calendar';
      } else {
        if (getText) getText.textContent = claimed || hasQuota ? '签到' : '免费领取 10 次播放';
        getBtn.disabled = busy;
        icon = claimed || hasQuota ? 'calendar' : 'gift';
      }
      if (getIco) {
        const d = {
          crown: 'M2.2 12.4h11.6l1.1-7.6-3.8 2.4L8 2.6 4.9 7.2.9 4.8z',
          calendar: 'M5 1.3c.4 0 .7.3.7.7v.5h4.6V2c0-.4.3-.7.7-.7s.7.3.7.7v.5h.6A1.7 1.7 0 0 1 14 4.2v8.1a1.7 1.7 0 0 1-1.7 1.7H3.7A1.7 1.7 0 0 1 2 12.3V4.2a1.7 1.7 0 0 1 1.7-1.7h.6V2c0-.4.3-.7.7-.7ZM3.4 6v6.3c0 .2.1.3.3.3h8.6c.2 0 .3-.1.3-.3V6H3.4Z',
          gift: 'M2 5.8h12v2.1H2V5.8Zm1 3.1h10v4.6H3V8.9ZM7.2 2.2c-1.6 0-2.7.8-2.7 1.9 0 .6.4 1.1 1 1.2h1.7V2.2Zm1.6 0v3.1h1.7c.6-.1 1-.6 1-1.2 0-1.1-1.1-1.9-2.7-1.9Z',
        }[icon];
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', d);
        path.setAttribute('fill', 'currentColor');
        getIco.replaceChildren(path);
      }
    }

    const verEl = root.querySelector('[data-ver]');
    if (verEl) {
      if (latestVer) {
        verEl.textContent = '新版 ' + latestVer;
        verEl.className = 'ver up';
        verEl.title = '有新版本 v' + latestVer + '，点这里更新';
      } else {
        verEl.textContent = 'v' + VERSION;
        verEl.className = 'ver';
        verEl.title = '当前版本 v' + VERSION;
      }
    }
  }

  function cmpVer(a, b) {
    const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
      const d = (pa[i] || 0) - (pb[i] || 0);
      if (d) return d > 0 ? 1 : -1;
    }
    return 0;
  }

  /*
   *
   *
   */
  async function checkUpdate() {
    try {
      const r = await apiFetch('GET', '/momoso.meta.js', null, { token: '' });
      if (r.status !== 200 || !r.text) return;
      const m = /@version\s+([0-9]+(?:\.[0-9]+)*)/.exec(r.text);
      if (!m) return;
      if (cmpVer(m[1], VERSION) > 0 && m[1] !== latestVer) {
        latestVer = m[1];
        render();
      }
    } catch {
    }
  }

  function boot() {
    buildPanel();
    render();

    setInterval(() => {
      const pid = postPid();
      if (pid !== pl.pid) {
        pl.pid = pid;
        setHint('');
      }
      void ensurePostBadge();
      void ensureListBadges();
      void ensureAttButtons();
    }, POLL_MS);

    if (account && account.token) {
      refreshMe({ quiet: true })
        .then(render)
        .then(() => {
          if (me && !(me.tg && me.tg.bound) && !store.get(KEY_TIP, false)) {
            store.set(KEY_TIP, true);
            setHint('点「用户」可以免费领取 10 次播放');
          }
        });
    }

    const verEl = root.querySelector('[data-ver]');
    if (verEl) verEl.addEventListener('click', () => { if (latestVer) openUrl(SERVER + '/momoso.user.js'); });
    void checkUpdate();
    setInterval(() => void checkUpdate(), 6 * 60 * 60 * 1000);

    window.addEventListener('resize', applyPos);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && ppEls && !ppEls.hidden) closePlayer();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }

  window.__lite = { version: VERSION, doAuth, doLogout, refreshMe, postPid };
})();
