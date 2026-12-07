(() => {
  'use strict';

  const W = 400;
  const H = 640;
  const GRAVITY = 2000;
  const JUMP_V = -780;
  const SPRING_V = -1250;
  const MOVE_SPEED = 320;
  const PLAT_W = 68;
  const PLAT_H = 14;
  const PLAYER_H = 86;
  const STEP = 1 / 120;

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const wrap = document.getElementById('wrap');
  const scoreEl = document.getElementById('score');
  const bestEl = document.getElementById('best');
  const menuEl = document.getElementById('menu');
  const overEl = document.getElementById('gameover');
  const finalScoreEl = document.getElementById('finalScore');
  const finalBestEl = document.getElementById('finalBest');

  let sprite = null; // { canvas, w, h } — обработанный Artem.png
  let playerW = 30;

  let state = 'menu'; // menu | playing | over
  let player, platforms, cameraY, topY, best, meters;
  let lastScoreShown = -1;

  const keys = new Set();
  const pointers = new Map(); // pointerId -> 'left' | 'right'

  best = loadBest();
  bestEl.textContent = 'Рекорд: ' + best;

  function loadBest() {
    try {
      return Number(localStorage.getItem('artemjump.best')) || 0;
    } catch (e) {
      return 0;
    }
  }

  function saveBest(value) {
    try {
      localStorage.setItem('artemjump.best', String(value));
    } catch (e) { /* приватный режим — рекорд живёт до перезагрузки */ }
  }

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  // --- Спрайт: убираем белый фон заливкой от краёв (белые детали одежды целы) ---

  function processSprite(img) {
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const data = g.getImageData(0, 0, w, h);
    const px = data.data;
    const removed = new Uint8Array(w * h);
    const stack = [];

    const isBg = (i) => {
      const o = i * 4;
      return px[o] > 235 && px[o + 1] > 235 && px[o + 2] > 235;
    };
    const push = (i) => {
      if (!removed[i] && isBg(i)) {
        removed[i] = 1;
        stack.push(i);
      }
    };

    for (let x = 0; x < w; x++) {
      push(x);
      push((h - 1) * w + x);
    }
    for (let y = 0; y < h; y++) {
      push(y * w);
      push(y * w + w - 1);
    }
    while (stack.length) {
      const i = stack.pop();
      const x = i % w;
      const y = (i - x) / w;
      if (x > 0) push(i - 1);
      if (x < w - 1) push(i + 1);
      if (y > 0) push(i - w);
      if (y < h - 1) push(i + w);
    }

    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let i = 0; i < w * h; i++) {
      if (removed[i]) {
        px[i * 4 + 3] = 0;
      } else if (px[i * 4 + 3] > 10) {
        const x = i % w;
        const y = (i - x) / w;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < 0) return null;
    g.putImageData(data, 0, 0);

    const cw = maxX - minX + 1;
    const ch = maxY - minY + 1;
    const out = document.createElement('canvas');
    out.width = cw;
    out.height = ch;
    out.getContext('2d').drawImage(c, minX, minY, cw, ch, 0, 0, cw, ch);
    return { canvas: out, w: cw, h: ch };
  }

  const img = new Image();
  img.onload = () => {
    try {
      sprite = processSprite(img);
    } catch (e) {
      sprite = null;
    }
    if (sprite) playerW = PLAYER_H * (sprite.w / sprite.h);
  };
  img.src = 'Artem.png';

  // --- Мир ---

  function makePlatform(x, y, type) {
    return {
      x, y, type,
      vx: type === 'moving' ? (Math.random() < 0.5 ? -1 : 1) * rand(60, 120) : 0,
      spring: false,
      springX: 0,
      breaking: false,
      fallV: 0,
      alpha: 1,
    };
  }

  function difficulty() {
    return Math.min(1, meters / 1500);
  }

  function generate(untilY) {
    while (topY > untilY) {
      const d = difficulty();
      topY -= rand(45 + 35 * d, 100 + 30 * d);
      const moving = Math.random() < 0.12 + 0.25 * d;
      const p = makePlatform(rand(6, W - PLAT_W - 6), topY, moving ? 'moving' : 'normal');
      if (!moving && Math.random() < 0.08) {
        p.spring = true;
        p.springX = rand(6, PLAT_W - 22);
      }
      platforms.push(p);
      if (Math.random() < 0.1 + 0.15 * d) {
        platforms.push(makePlatform(rand(6, W - PLAT_W - 6), topY - rand(15, 35), 'breakable'));
      }
    }
  }

  function reset() {
    platforms = [];
    meters = 0;
    lastScoreShown = -1;
    cameraY = 0;
    const base = makePlatform(W / 2 - 60, H - 30, 'normal');
    platforms.push(base);
    topY = H - 30;
    player = {
      x: W / 2,
      y: H - 30, // y — позиция ног
      vx: 0,
      vy: JUMP_V,
      dir: 1,
      startY: H - 30,
      minY: H - 30,
    };
    generate(-200);
  }

  function start() {
    reset();
    state = 'playing';
    menuEl.classList.add('hidden');
    overEl.classList.add('hidden');
  }

  function gameOver() {
    state = 'over';
    if (meters > best) {
      best = meters;
      saveBest(best);
      bestEl.textContent = 'Рекорд: ' + best;
    }
    finalScoreEl.textContent = 'Счёт: ' + meters;
    finalBestEl.textContent = 'Рекорд: ' + best;
    overEl.classList.remove('hidden');
  }

  // --- Управление ---

  function inputDir() {
    let dir = 0;
    if (keys.has('ArrowLeft') || keys.has('KeyA')) dir -= 1;
    if (keys.has('ArrowRight') || keys.has('KeyD')) dir += 1;
    for (const side of pointers.values()) {
      dir += side === 'left' ? -1 : 1;
    }
    return Math.max(-1, Math.min(1, dir));
  }

  window.addEventListener('keydown', (e) => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    keys.add(e.code);
    if ((e.code === 'Space' || e.code === 'Enter') && state !== 'playing') start();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => {
    keys.clear();
    pointers.clear();
  });

  function pointerSide(e) {
    const rect = canvas.getBoundingClientRect();
    return e.clientX < rect.left + rect.width / 2 ? 'left' : 'right';
  }
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    pointers.set(e.pointerId, pointerSide(e));
  });
  canvas.addEventListener('pointermove', (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, pointerSide(e));
  });
  const clearPointer = (e) => pointers.delete(e.pointerId);
  canvas.addEventListener('pointerup', clearPointer);
  canvas.addEventListener('pointercancel', clearPointer);

  document.getElementById('startBtn').addEventListener('click', start);
  document.getElementById('restartBtn').addEventListener('click', start);

  // --- Физика ---

  function update(dt) {
    const dir = inputDir();
    player.vx += (dir * MOVE_SPEED - player.vx) * Math.min(1, dt * 12);
    if (dir !== 0) player.dir = dir;

    const prevFeet = player.y;
    player.vy += GRAVITY * dt;
    player.x += player.vx * dt;
    player.y += player.vy * dt;

    if (player.x < -playerW / 2) player.x = W + playerW / 2;
    if (player.x > W + playerW / 2) player.x = -playerW / 2;

    for (const p of platforms) {
      if (p.type === 'moving') {
        p.x += p.vx * dt;
        if (p.x < 4) { p.x = 4; p.vx = Math.abs(p.vx); }
        if (p.x > W - PLAT_W - 4) { p.x = W - PLAT_W - 4; p.vx = -Math.abs(p.vx); }
      }
      if (p.breaking) {
        p.fallV += GRAVITY * 0.5 * dt;
        p.y += p.fallV * dt;
        p.alpha -= dt * 2;
      }
    }

    if (player.vy > 0) {
      const half = playerW * 0.35;
      for (const p of platforms) {
        if (p.breaking || p.alpha < 1) continue;
        if (prevFeet <= p.y + 1 && player.y >= p.y &&
            player.x + half > p.x && player.x - half < p.x + PLAT_W) {
          if (p.type === 'breakable') {
            p.breaking = true;
            continue;
          }
          player.y = p.y;
          const onSpring = p.spring &&
            player.x > p.x + p.springX - 8 && player.x < p.x + p.springX + 24;
          player.vy = onSpring ? SPRING_V : JUMP_V;
          break;
        }
      }
    }

    platforms = platforms.filter((p) => p.alpha > 0 && p.y < cameraY + H + 60);

    if (player.y < player.minY) {
      player.minY = player.y;
      meters = Math.floor((player.startY - player.minY) / 10);
    }

    const target = player.y - H * 0.45;
    if (target < cameraY) cameraY = target;
    generate(cameraY - 200);

    if (player.y > cameraY + H + 80) gameOver();
  }

  // --- Отрисовка ---

  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawPlatform(p) {
    const y = p.y - cameraY;
    ctx.globalAlpha = Math.max(0, p.alpha);
    let fill, stroke;
    if (p.type === 'moving') { fill = '#5aa7e8'; stroke = '#2f6ea8'; }
    else if (p.type === 'breakable') { fill = '#b07a45'; stroke = '#7c5228'; }
    else { fill = '#7ec850'; stroke = '#4c8b2b'; }
    rr(p.x, y, PLAT_W, PLAT_H, 7);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = stroke;
    ctx.stroke();
    if (p.type === 'breakable') {
      ctx.beginPath();
      ctx.moveTo(p.x + PLAT_W * 0.4, y + 2);
      ctx.lineTo(p.x + PLAT_W * 0.55, y + PLAT_H - 2);
      ctx.strokeStyle = '#5d3d1c';
      ctx.stroke();
    }
    if (p.spring) {
      const sx = p.x + p.springX;
      ctx.fillStyle = '#8a8a8a';
      ctx.fillRect(sx + 3, y - 8, 10, 8);
      ctx.fillStyle = '#d94f3d';
      rr(sx, y - 12, 16, 5, 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawPlayer() {
    const x = player.x;
    const y = player.y - cameraY;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(player.dir, 1);
    if (sprite) {
      ctx.drawImage(sprite.canvas, -playerW / 2, -PLAYER_H, playerW, PLAYER_H);
    } else {
      ctx.fillStyle = '#6fbf44';
      rr(-playerW / 2, -PLAYER_H, playerW, PLAYER_H, 12);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillRect(2, -PLAYER_H + 14, 8, 8);
      ctx.fillStyle = '#222';
      ctx.fillRect(6, -PLAYER_H + 16, 4, 4);
    }
    ctx.restore();
  }

  function render() {
    ctx.fillStyle = '#f6f1e3';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(120, 105, 80, 0.12)';
    ctx.lineWidth = 1;
    const off = ((cameraY % 40) + 40) % 40;
    ctx.beginPath();
    for (let x = 0.5; x < W; x += 40) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
    }
    for (let y = -off + 0.5; y < H; y += 40) {
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
    }
    ctx.stroke();

    for (const p of platforms) drawPlatform(p);
    drawPlayer();

    if (meters !== lastScoreShown) {
      lastScoreShown = meters;
      scoreEl.textContent = String(meters);
    }
  }

  // --- Цикл с фиксированным шагом: одинаковая физика при любом FPS ---

  let last = performance.now();
  let acc = 0;

  function frame(now) {
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.1) dt = 0.1;
    if (state === 'playing') {
      acc += dt;
      while (acc >= STEP) {
        update(STEP);
        acc -= STEP;
        if (state !== 'playing') { acc = 0; break; }
      }
    }
    render();
    requestAnimationFrame(frame);
  }

  // --- Масштабирование под окно ---

  function fit() {
    const scale = Math.min((window.innerWidth - 8) / W, (window.innerHeight - 8) / H);
    const cw = Math.max(1, Math.floor(W * scale));
    const ch = Math.max(1, Math.floor(H * scale));
    wrap.style.width = cw + 'px';
    wrap.style.height = ch + 'px';
    canvas.style.width = cw + 'px';
    canvas.style.height = ch + 'px';
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  window.addEventListener('resize', fit);

  reset();
  fit();
  requestAnimationFrame(frame);
})();