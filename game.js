/* Orbit Hop — original game; all code, art and sound are generated procedurally. */
(() => {
  'use strict';

  // ---------- Platform adapter (CrazyGames SDK v3 only on crazygames domains) ----------
  const Platform = {
    sdk: null, ready: false, adPlaying: false, loaded: false, sdkMute: false,
    init() {
      if (!/crazygames/.test(location.hostname)) return;
      const s = document.createElement('script');
      s.src = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
      s.onload = async () => {
        try {
          await window.CrazyGames.SDK.init(); this.sdk = window.CrazyGames.SDK; this.ready = true;
          if (this.loaded) { try { this.sdk.game.loadingStop(); } catch (e) {} }
          try {
            const st = this.sdk.game.settings; this.sdkMute = !!(st && st.muteAudio); Sound.apply();
            this.sdk.game.addSettingsChangeListener((ns) => { this.sdkMute = !!(ns && ns.muteAudio); Sound.apply(); });
          } catch (e) {}
        } catch (e) { /* stay offline */ }
      };
      document.head.appendChild(s);
    },
    loadingStop() { this.loaded = true; try { this.ready && this.sdk.game.loadingStop(); } catch (e) {} },
    gameplayStart() { try { this.ready && this.sdk.game.gameplayStart(); } catch (e) {} },
    gameplayStop() { try { this.ready && this.sdk.game.gameplayStop(); } catch (e) {} },
    happytime() { try { this.ready && this.sdk.game.happytime(); } catch (e) {} },
    midgameAd(done) {
      if (!this.ready) return done();
      let fin = false, started = false;
      const end = () => { if (fin) return; fin = true; this.adPlaying = false; Sound.setAdMute(false); done(); };
      setTimeout(() => { if (!started) end(); }, 4000);   // never block the restart if no ad comes
      try {
        this.sdk.ad.requestAd('midgame', {
          adStarted: () => { started = true; this.adPlaying = true; Sound.setAdMute(true); },
          adFinished: end, adError: end
        });
      } catch (e) { end(); }
    }
  };
  Platform.init();

  const store = {
    get(k, d) { try { const v = localStorage.getItem('orbithop_' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('orbithop_' + k, JSON.stringify(v)); } catch (e) {} }
  };

  // ---------- Sound ----------
  const Sound = {
    ctx: null, master: null, muted: store.get('muted', false), adMuted: false,
    ensure() {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      this.ctx = new AC(); this.master = this.ctx.createGain(); this.master.connect(this.ctx.destination); this.apply();
    },
    apply() { if (this.master) this.master.gain.value = (this.muted || this.adMuted || Platform.sdkMute) ? 0 : 0.5; },
    setAdMute(m) { this.adMuted = m; this.apply(); },
    toggle() { this.muted = !this.muted; store.set('muted', this.muted); this.apply(); },
    tone(f, d, type = 'sine', v = 0.3, slide = 0, delay = 0) {
      if (!this.ctx) return;
      const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), gn = this.ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), t + d);
      gn.gain.setValueAtTime(v, t); gn.gain.exponentialRampToValueAtTime(0.001, t + d);
      o.connect(gn); gn.connect(this.master); o.start(t); o.stop(t + d + 0.02);
    },
    launch() { this.tone(300, 0.18, 'triangle', 0.25, 500); },
    land(n) { const f = 330 * Math.pow(2, (n % 8) / 12); this.tone(f, 0.15, 'sine', 0.3); this.tone(f * 2, 0.1, 'sine', 0.1, 0, 0.05); },
    coin() { this.tone(988, 0.08, 'square', 0.1); this.tone(1319, 0.14, 'square', 0.1, 0, 0.07); },
    crack() { this.tone(140, 0.25, 'sawtooth', 0.15, -60); },
    lost() { this.tone(500, 0.9, 'sine', 0.25, -440); }
  };

  // ---------- Canvas ----------
  const cv = document.getElementById('c'), g = cv.getContext('2d');
  const W = 400; let H = 700, scale = 1, dpr = 1, offX = 0;
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = window.innerWidth, ch = window.innerHeight;
    cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
    const viewW = Math.min(cw, ch * 0.75);
    scale = viewW / W; H = ch / scale; offX = (cw - viewW) / 2 / scale;
  }
  window.addEventListener('resize', resize); resize();

  // ---------- World ----------
  const SHIP_SPEED = 560, FIELD = 3.2, G = 900000;
  let state = 'title', planets, coins, parts, floaters, ship, camY, t, score, best = store.get('best', 0), wallet = store.get('coins', 0);
  let gamesPlayed = 0, newBest = false, overTimer = 0, shake = 0, nextY, trail;
  const stars = Array.from({ length: 140 }, () => ({ x: Math.random() * W, y: Math.random() * 2000, z: Math.random() * 0.8 + 0.2, p: Math.random() * 6 }));
  const PALETTE = [[255, 120, 90], [120, 200, 255], [170, 130, 255], [110, 230, 160], [255, 200, 90], [255, 120, 200]];

  function rand(a, b) { return a + Math.random() * (b - a); }

  function makePlanet(x, y, r, i) {
    const lvl = planets ? planets.length : 0;
    const spd = Math.min(0.9 + lvl * 0.05, 2.6) * (Math.random() < 0.5 ? -1 : 1);
    const crumbly = lvl > 8 && Math.random() < Math.min(0.35, 0.1 + lvl * 0.01);
    const col = PALETTE[(i === undefined ? lvl : i) % PALETTE.length];
    return { x, y, r, rot: Math.random() * 6.28, spd, col, crumbly, timer: 0, dead: false, rings: Math.random() < 0.3, craters: Array.from({ length: 4 }, () => [rand(-0.6, 0.6), rand(-0.6, 0.6), rand(0.12, 0.25)]) };
  }

  function addPlanet() {
    const last = planets[planets.length - 1];
    const lvl = planets.length;
    const gap = Math.min(170 + lvl * 3, 250) + rand(-15, 25);
    const r = Math.max(24, rand(34, 56) - lvl * 0.4);
    let x;
    do { x = rand(60, W - 60); } while (Math.abs(x - last.x) < 70);
    nextY = last.y + gap;
    planets.push(makePlanet(x, nextY, r));
    if (Math.random() < 0.6) coins.push({ x: (x + last.x) / 2 + rand(-40, 40), y: last.y + gap / 2 + rand(-20, 20), got: false, p: Math.random() * 6 });
  }

  function reset() {
    planets = [makePlanet(W / 2, 140, 56, 0)];
    planets[0].spd = 0.9; planets[0].crumbly = false;
    coins = []; parts = []; floaters = []; trail = [];
    for (let i = 0; i < 6; i++) addPlanet();
    ship = { on: planets[0], ang: -Math.PI / 2 + 0.0001, x: 0, y: 0, vx: 0, vy: 0, flying: false, flyT: 0, from: null };
    // ship angle is stored relative to the planet's rotation; start pointing up (world +y is up)
    ship.ang = Math.PI / 2 - planets[0].rot;
    camY = 0; t = 0; score = 0; newBest = false;
    placeShip();
  }

  function placeShip() {
    const p = ship.on, a = p.rot + ship.ang;
    ship.x = p.x + Math.cos(a) * (p.r + 7); ship.y = p.y + Math.sin(a) * (p.r + 7);
    ship.dir = a;
  }

  function launch() {
    if (state !== 'play' || ship.flying) return;
    const a = ship.on.rot + ship.ang;
    ship.vx = Math.cos(a) * SHIP_SPEED; ship.vy = Math.sin(a) * SHIP_SPEED;
    ship.from = ship.on; ship.on = null; ship.flying = true; ship.flyT = 0;
    Sound.launch();
  }

  function landOn(p) {
    ship.flying = false; ship.on = p;
    const a = Math.atan2(ship.y - p.y, ship.x - p.x);
    ship.ang = a - p.rot;
    placeShip();
    if (p !== ship.from && !p.visited) {
      p.visited = true; score++;
      Sound.land(score);
      burst(ship.x, ship.y, p.col, 12);
      if (score > best) { if (!newBest && best > 0) Platform.happytime(); best = score; newBest = true; store.set('best', best); }
      while (planets[planets.length - 1].y < p.y + H * 1.4) addPlanet();
    } else Sound.land(0);
    if (p.crumbly) p.timer = 1.6;
  }

  function lose(reason) {
    if (state !== 'play') return;
    state = 'over'; overTimer = 0; shake = 8; gamesPlayed++; window.__lastLose = reason;
    Sound.lost(); Platform.gameplayStop();
    store.set('coins', wallet);
    floaters.push({ text: reason, x: W / 2, y: camY + H * 0.55, life: 1.6 });
  }

  function start() { reset(); planets[0].visited = true; state = 'play'; Platform.gameplayStart(); }

  function burst(x, y, col, n) {
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, s = rand(60, 220); parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.4, 0.9), col }); }
  }

  // ---------- Input ----------
  const muteBtn = { x: W - 34, y: 32, r: 18 };
  function toLogical(e) { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / scale - offX, y: (e.clientY - r.top) / scale }; }
  function press(px, py) {
    Sound.ensure();
    if (Platform.adPlaying) return;
    if (px !== undefined && Math.hypot(px - muteBtn.x, py - muteBtn.y) < muteBtn.r + 8) { Sound.toggle(); return; }
    if (state === 'title') start();
    else if (state === 'play') launch();
    else if (state === 'over' && overTimer > 0.7) { if (gamesPlayed % 3 === 0) Platform.midgameAd(start); else start(); }
  }
  cv.addEventListener('pointerdown', e => { e.preventDefault(); const p = toLogical(e); press(p.x, p.y); }, { passive: false });
  window.addEventListener('keydown', e => {
    if (['Space', 'Enter', 'ArrowUp'].includes(e.code)) { e.preventDefault(); if (!e.repeat) press(); }
    if (e.code === 'KeyM') Sound.toggle();
  });
  let paused = false, last = performance.now();
  document.addEventListener('visibilitychange', () => { paused = document.hidden; last = performance.now(); });

  // ---------- Update ----------
  function update(dt) {
    t += dt; shake = Math.max(0, shake - dt * 25);
    if (state === 'over') overTimer += dt;
    for (const p of planets) {
      p.rot += p.spd * dt;
      if (p.crumbly && p.timer > 0 && ship.on === p && state === 'play') {
        p.timer -= dt;
        if (p.timer <= 0) { p.dead = true; burst(p.x, p.y, p.col, 30); Sound.crack(); lose('PLANET CRUMBLED'); }
      }
    }
    if (state !== 'over' && ship.on) placeShip();
    if (state === 'play' && ship.flying) {
      const steps = 4, h = dt / steps;
      for (let s = 0; s < steps && ship.flying; s++) {
        // gravity bends the path near planets (not the one we just left during the first moment)
        for (const p of planets) {
          if (p.dead) continue;
          if (p === ship.from && ship.flyT < 0.12) continue;
          const dx = p.x - ship.x, dy = p.y - ship.y, d2 = dx * dx + dy * dy, d = Math.sqrt(d2);
          if (d < p.r * FIELD) { const acc = G * (p.r / 50) / Math.max(d2, 900); ship.vx += dx / d * acc * h; ship.vy += dy / d * acc * h; }
          if (d < p.r + 7 && !(p === ship.from && ship.flyT < 0.15)) { landOn(p); break; }
        }
        // keep constant speed (arcade feel)
        const sp = Math.hypot(ship.vx, ship.vy) || 1; ship.vx *= SHIP_SPEED / sp; ship.vy *= SHIP_SPEED / sp;
        ship.x += ship.vx * h; ship.y += ship.vy * h; ship.flyT += h;
        ship.dir = Math.atan2(ship.vy, ship.vx);
      }
      if (ship.flying) {
        trail.push({ x: ship.x, y: ship.y, life: 0.5 });
        if (ship.x < -30 || ship.x > W + 30 || ship.y < camY - 40 || ship.flyT > 2.2) lose('LOST IN SPACE');
      }
    }
    for (const c of coins) if (!c.got && Math.hypot(c.x - ship.x, c.y - ship.y) < 22 && state === 'play') {
      c.got = true; wallet++; Sound.coin(); burst(c.x, c.y, [255, 215, 80], 8);
      floaters.push({ text: '+1', x: c.x, y: c.y + 10, life: 1 });
    }
    for (const tr of trail) tr.life -= dt; trail = trail.filter(x => x.life > 0);
    for (const p of parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.96; p.vy *= 0.96; p.life -= dt; }
    parts = parts.filter(p => p.life > 0);
    for (const f of floaters) { f.y += 30 * dt; f.life -= dt; } floaters = floaters.filter(f => f.life > 0);
    // camera follows the ship upward
    const target = Math.max(0, (ship.on ? ship.on.y : ship.y) - H * 0.3);
    if (state !== 'over') camY += (target - camY) * Math.min(1, dt * 3);
    // cull
    planets = planets.filter(p => p.y > camY - 300 || p === ship.on);
    coins = coins.filter(c => c.y > camY - 100);
  }

  // ---------- Render ----------
  const sy = y => H - (y - camY);
  const rgb = (c, a = 1, m = 1) => `rgba(${c[0] * m | 0},${c[1] * m | 0},${c[2] * m | 0},${a})`;

  function drawPlanet(p) {
    const x = p.x, y = sy(p.y);
    if (y < -p.r * 4 || y > H + p.r * 4) return;
    // gravity field
    g.strokeStyle = rgb(p.col, 0.10); g.lineWidth = 1; g.setLineDash([4, 8]);
    g.beginPath(); g.arc(x, y, p.r * FIELD, 0, 6.283); g.stroke(); g.setLineDash([]);
    const shakeX = p.crumbly && p.timer > 0 && ship.on === p ? (Math.random() - 0.5) * 4 * (1.6 - p.timer) : 0;
    g.save(); g.translate(x + shakeX, y);
    const grd = g.createRadialGradient(-p.r * 0.35, -p.r * 0.35, p.r * 0.1, 0, 0, p.r);
    grd.addColorStop(0, rgb(p.col, 1, 1.15)); grd.addColorStop(1, rgb(p.col, 1, 0.45));
    g.fillStyle = grd; g.beginPath(); g.arc(0, 0, p.r, 0, 6.283); g.fill();
    g.rotate(-p.rot);
    g.fillStyle = 'rgba(0,0,0,0.18)';
    for (const c of p.craters) { g.beginPath(); g.arc(c[0] * p.r, c[1] * p.r, c[2] * p.r, 0, 6.283); g.fill(); }
    if (p.crumbly) {
      g.strokeStyle = 'rgba(30,10,10,0.7)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(-p.r * 0.6, -p.r * 0.2); g.lineTo(-p.r * 0.1, 0); g.lineTo(-p.r * 0.2, p.r * 0.5); g.moveTo(-p.r * 0.1, 0); g.lineTo(p.r * 0.5, -p.r * 0.3); g.stroke();
    }
    g.restore();
    if (p.rings) { g.strokeStyle = rgb(p.col, 0.5, 1.3); g.lineWidth = 3; g.beginPath(); g.ellipse(x, y, p.r * 1.5, p.r * 0.35, -0.35, 0.2, Math.PI - 0.2, true); g.stroke(); }
    if (p.crumbly && p.timer > 0 && ship.on === p) {
      g.strokeStyle = '#ff6a5a'; g.lineWidth = 4;
      g.beginPath(); g.arc(x, y, p.r + 16, -Math.PI / 2, -Math.PI / 2 + 6.283 * (p.timer / 1.6)); g.stroke();
    }
  }

  function drawShip() {
    const x = ship.x, y = sy(ship.y), a = -ship.dir;   // screen y is flipped
    g.save(); g.translate(x, y); g.rotate(a);
    if (ship.flying) { g.fillStyle = `rgba(255,${150 + Math.random() * 80 | 0},60,0.9)`; g.beginPath(); g.moveTo(-8, -4); g.lineTo(-18 - Math.random() * 8, 0); g.lineTo(-8, 4); g.fill(); }
    g.fillStyle = '#f4f6ff'; g.beginPath(); g.moveTo(13, 0); g.lineTo(-8, -8); g.lineTo(-4, 0); g.lineTo(-8, 8); g.closePath(); g.fill();
    g.fillStyle = '#5ad1ff'; g.beginPath(); g.arc(3, 0, 3, 0, 6.283); g.fill();
    g.restore();
  }

  function text(str, x, y, size, color = '#fff') {
    g.font = `800 ${size}px system-ui, -apple-system, Segoe UI, sans-serif`; g.textAlign = 'center';
    g.lineWidth = Math.max(3, size / 7); g.strokeStyle = 'rgba(5,5,25,0.6)'; g.strokeText(str, x, y); g.fillStyle = color; g.fillText(str, x, y);
  }

  function render() {
    g.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * scale * offX, 0);
    if (shake > 0) g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    const k = Math.min(1, camY / 8000);
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, `hsl(${250 - k * 60},60%,${8 + k * 4}%)`); gr.addColorStop(1, `hsl(${230 + k * 80},55%,${14}%)`);
    g.fillStyle = gr; g.fillRect(-offX - 10, -10, W + offX * 2 + 20, H + 20);
    for (const s of stars) {
      const yy = ((s.y - camY * s.z * 0.3) % 2000 + 2000) % 2000;
      if (yy > H) continue;
      g.globalAlpha = s.z * (0.6 + 0.4 * Math.sin(t * 2 + s.p)); g.fillStyle = '#fff'; g.fillRect(s.x, yy, s.z * 2, s.z * 2);
    }
    g.globalAlpha = 1;

    if (planets) {
      // aim line
      if (state === 'play' && ship.on) {
        const a = ship.on.rot + ship.ang;
        g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 2; g.setLineDash([3, 7]);
        g.beginPath(); g.moveTo(ship.x, sy(ship.y)); g.lineTo(ship.x + Math.cos(a) * 90, sy(ship.y + Math.sin(a) * 90)); g.stroke(); g.setLineDash([]);
      }
      for (const p of planets) if (!p.dead) drawPlanet(p);
      for (const c of coins) if (!c.got) {
        const y = sy(c.y), s = Math.abs(Math.cos(t * 3 + c.p));
        g.fillStyle = '#ffd24a'; g.beginPath(); g.ellipse(c.x, y, 8 * s + 1, 8, 0, 0, 6.283); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.6)'; g.fillRect(c.x - 1, y - 4, 2, 4);
      }
      for (const tr of trail) { g.globalAlpha = tr.life * 1.4; g.fillStyle = '#ffb34a'; g.fillRect(tr.x - 2, sy(tr.y) - 2, 4, 4); }
      g.globalAlpha = 1;
      for (const p of parts) { g.globalAlpha = Math.max(0, p.life); g.fillStyle = rgb(p.col); g.fillRect(p.x - 2, sy(p.y) - 2, 4, 4); }
      g.globalAlpha = 1;
      if (!(state === 'over' && !ship.flying && ship.on && ship.on.dead)) drawShip();
      for (const f of floaters) { g.globalAlpha = Math.min(1, f.life); text(f.text, f.x, sy(f.y), 22); }
      g.globalAlpha = 1;
    }
    hud();
  }

  function hud() {
    if (window.__cover) { text('ORBIT HOP', W / 2, H * 0.15, 60, '#ffd24a'); return; }
    // mute
    g.fillStyle = 'rgba(255,255,255,0.12)'; g.beginPath(); g.arc(muteBtn.x, muteBtn.y, muteBtn.r, 0, 6.283); g.fill();
    const mx = muteBtn.x - 8, my = muteBtn.y; g.fillStyle = '#fff';
    g.beginPath(); g.moveTo(mx, my - 4); g.lineTo(mx + 5, my - 4); g.lineTo(mx + 11, my - 9); g.lineTo(mx + 11, my + 9); g.lineTo(mx + 5, my + 4); g.lineTo(mx, my + 4); g.closePath(); g.fill();
    if (Sound.muted) { g.strokeStyle = '#ff5a5a'; g.lineWidth = 3; g.beginPath(); g.moveTo(mx - 3, my - 11); g.lineTo(mx + 17, my + 11); g.stroke(); }
    // coins
    g.fillStyle = '#ffd24a'; g.beginPath(); g.arc(24, 32, 8, 0, 6.283); g.fill();
    g.font = '700 18px system-ui, sans-serif'; g.textAlign = 'left'; g.fillStyle = '#fff'; g.fillText(String(wallet), 38, 38);

    if (state === 'play') {
      text(String(score), W / 2, 90, 60);
      if (score === 0 && !ship.flying) text('TAP TO LAUNCH', W / 2, H * 0.5, 24, 'rgba(255,255,255,0.9)');
    } else if (state === 'title') {
      text('ORBIT', W / 2, H * 0.2, 70, '#ffd24a'); text('HOP', W / 2, H * 0.2 + 64, 70);
      g.globalAlpha = 0.6 + 0.4 * Math.sin(t * 4); text('TAP TO START', W / 2, H * 0.5, 28); g.globalAlpha = 1;
      text('Launch to the next planet.', W / 2, H * 0.5 + 38, 16, 'rgba(255,255,255,0.85)');
      text('Gravity bends your path!', W / 2, H * 0.5 + 60, 16, 'rgba(255,255,255,0.85)');
      if (best > 0) text('BEST ' + best, W / 2, H * 0.5 + 100, 20, '#ffd24a');
    } else if (state === 'over') {
      g.fillStyle = 'rgba(5,5,20,0.5)'; g.fillRect(-offX - 10, -10, W + offX * 2 + 20, H + 20);
      text(String(score), W / 2, H * 0.3, 96);
      text(newBest ? 'NEW BEST!' : 'BEST ' + best, W / 2, H * 0.3 + 48, 26, '#ffd24a');
      if (overTimer > 0.7) { g.globalAlpha = 0.6 + 0.4 * Math.sin(t * 4); text('TAP TO RETRY', W / 2, H * 0.62, 28); g.globalAlpha = 1; }
    }
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!paused && !Platform.adPlaying && !window.__cover) update(dt);
    render();
    requestAnimationFrame(frame);
  }
  reset();
  if (/[?&]cover/.test(location.search)) { window.__cover = true; ship.flying = true; ship.on = null; ship.x = W / 2 + 30; ship.y = planets[0].y + 120; ship.dir = 1.2; for (let i = 0; i < 14; i++) trail.push({ x: W / 2 + 30 - Math.cos(1.2) * i * 6 - i * i * 0.15, y: planets[0].y + 120 - Math.sin(1.2) * i * 6, life: 0.5 - i * 0.03 }); }
  requestAnimationFrame(frame);

  Platform.loadingStop();
  window.__orbit = { get state() { return state; }, get score() { return score; }, tap: () => press(),
    // test helper: angle from ship to the next unvisited planet vs current launch angle
    aimError() { if (!ship.on) return null; const n = planets.find(p => !p.visited && p !== ship.on); if (!n) return null; const a = ship.on.rot + ship.ang; const b = Math.atan2(n.y - ship.y, n.x - ship.x); let d = a - b; d = Math.atan2(Math.sin(d), Math.cos(d)); return d; } };
})();
