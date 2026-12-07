'use strict';
/*
 * Vẽ hiện trạng — mục 1: lưới ô, phóng to / thu nhỏ, kéo.
 * Toạ độ bản vẽ tính bằng mm. Trục y hướng xuống (như màn hình).
 * Màn hình:  sx = x * view.scale + view.ox ;  sy = y * view.scale + view.oy
 */
(function () {
  const VERSION = '0.1.0';

  // ---------- Thông số lưới và giới hạn phóng ----------
  const GRID_MINOR = 100;      // mm, ô nhỏ
  const GRID_MAJOR = 1000;     // mm, ô lớn
  const MIN_LINE_GAP = 6;      // px: ô nhỏ hơn mức này thì không vẽ, tránh rối
  const MIN_SCALE = 0.005;     // px / mm (thu nhỏ nhất)
  const MAX_SCALE = 2;         // px / mm (phóng to nhất: 1 mm = 2 px)
  const DEFAULT_SPAN = 20000;  // mm: khung mặc định thấy khoảng 20 m theo chiều ngang

  const stage = document.getElementById('stage');
  const cv = document.getElementById('cv');
  const ctx = cv.getContext('2d');
  const zoomBtn = document.getElementById('zoom');
  const penInfo = document.getElementById('penInfo');

  const view = { scale: 0.05, ox: 0, oy: 0, defaultScale: 0.05 };
  let cssW = 0, cssH = 0, dpr = 1;
  let penMark = null; // {x, y} theo mm: điểm Pencil vừa chạm (chỉ để thử ở mục 1)

  // ---------- Đổi toạ độ ----------
  const toWorld = (sx, sy) => ({ x: (sx - view.ox) / view.scale, y: (sy - view.oy) / view.scale });
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function fitDefault() {
    view.defaultScale = cssW > 0 ? cssW / DEFAULT_SPAN : 0.05;
    view.scale = view.defaultScale;
    // Gốc (0,0) đặt ở giữa màn hình
    view.ox = cssW / 2;
    view.oy = cssH / 2;
    requestDraw();
  }

  // Phóng quanh một điểm màn hình (điểm đó đứng yên dưới ngón tay)
  function zoomAt(sx, sy, newScale) {
    const w = toWorld(sx, sy);
    view.scale = clamp(newScale, MIN_SCALE, MAX_SCALE);
    view.ox = sx - w.x * view.scale;
    view.oy = sy - w.y * view.scale;
    requestDraw();
  }

  // ---------- Vẽ ----------
  let drawQueued = false;
  function requestDraw() {
    if (drawQueued) return;
    drawQueued = true;
    requestAnimationFrame(() => { drawQueued = false; draw(); });
  }

  function resize() {
    const r = stage.getBoundingClientRect();
    const first = cssW === 0;
    cssW = r.width; cssH = r.height;
    dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(cssW * dpr);
    cv.height = Math.round(cssH * dpr);
    if (first) fitDefault(); else requestDraw();
  }

  function drawGridLines(step, color, width) {
    const px = step * view.scale;
    if (px < MIN_LINE_GAP) return;
    const tl = toWorld(0, 0), br = toWorld(cssW, cssH);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (let x = Math.floor(tl.x / step) * step; x <= br.x; x += step) {
      const sx = Math.round(x * view.scale + view.ox) + 0.5;
      ctx.moveTo(sx, 0); ctx.lineTo(sx, cssH);
    }
    for (let y = Math.floor(tl.y / step) * step; y <= br.y; y += step) {
      const sy = Math.round(y * view.scale + view.oy) + 0.5;
      ctx.moveTo(0, sy); ctx.lineTo(cssW, sy);
    }
    ctx.stroke();
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, cssW, cssH);

    drawGridLines(GRID_MINOR, '#ececec', 1);
    drawGridLines(GRID_MAJOR, '#c8c8c8', 1);
    // Khi thu rất nhỏ, ô 1 m cũng quá dày: vẽ thêm ô 10 m để vẫn có mốc
    if (GRID_MAJOR * view.scale < MIN_LINE_GAP) drawGridLines(GRID_MAJOR * 10, '#c8c8c8', 1);

    if (penMark) {
      const sx = penMark.x * view.scale + view.ox, sy = penMark.y * view.scale + view.oy;
      ctx.strokeStyle = '#1259b8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx - 12, sy); ctx.lineTo(sx + 12, sy);
      ctx.moveTo(sx, sy - 12); ctx.lineTo(sx, sy + 12);
      ctx.stroke();
    }

    zoomBtn.textContent = Math.round(view.scale / view.defaultScale * 100) + '%';
  }

  // ---------- Cảm ứng: ngón tay di chuyển, Pencil vẽ ----------
  const touches = new Map();   // pointerId -> {x, y}
  let gesture = null;
  let penId = null;
  let mousePan = null;

  const localPt = (e) => {
    const r = cv.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  // Bắt đầu lại cử chỉ mỗi khi số ngón tay thay đổi, để không bị giật
  function restartGesture() {
    const pts = [...touches.values()];
    if (pts.length === 1) {
      gesture = { mode: 'pan', last: { ...pts[0] } };
    } else if (pts.length >= 2) {
      const [a, b] = pts;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      gesture = {
        mode: 'pinch',
        startDist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        startScale: view.scale,
        world: toWorld(mid.x, mid.y),
      };
    } else {
      gesture = null;
    }
  }

  function moveGesture() {
    const pts = [...touches.values()];
    if (!gesture) return;
    if (gesture.mode === 'pan' && pts.length === 1) {
      view.ox += pts[0].x - gesture.last.x;
      view.oy += pts[0].y - gesture.last.y;
      gesture.last = { ...pts[0] };
    } else if (gesture.mode === 'pinch' && pts.length >= 2) {
      const [a, b] = pts;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      view.scale = clamp(gesture.startScale * dist / gesture.startDist, MIN_SCALE, MAX_SCALE);
      // Điểm bản vẽ nằm giữa 2 ngón luôn ở giữa 2 ngón: vừa phóng vừa kéo được
      view.ox = mid.x - gesture.world.x * view.scale;
      view.oy = mid.y - gesture.world.y * view.scale;
    }
    requestDraw();
  }

  function penAt(e) {
    const p = localPt(e);
    penMark = toWorld(p.x, p.y);
    penInfo.textContent = 'Pencil (thử): X ' + Math.round(penMark.x) + ' · Y ' + Math.round(penMark.y) + ' mm';
    requestDraw();
  }

  // Giữ ngón tay / bút gắn với vùng vẽ kể cả khi trượt ra ngoài
  const capture = (e) => { try { cv.setPointerCapture(e.pointerId); } catch (_) { /* bỏ qua */ } };

  cv.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (e.pointerType === 'touch') {
      if (penId !== null) return;          // đang dùng Pencil thì bỏ qua lòng bàn tay
      touches.set(e.pointerId, localPt(e));
      restartGesture();
      capture(e);
    } else if (e.pointerType === 'pen' || (e.pointerType === 'mouse' && e.button === 0)) {
      // Chuột trái trên máy tính được coi như Pencil, để thử
      penId = e.pointerId;
      penAt(e);
      capture(e);
    } else if (e.pointerType === 'mouse') {
      // Chuột phải hoặc nút giữa: kéo bản vẽ (chỉ dùng khi thử trên máy tính)
      mousePan = localPt(e);
      capture(e);
    }
  });

  cv.addEventListener('pointermove', (e) => {
    if (touches.has(e.pointerId)) {
      touches.set(e.pointerId, localPt(e));
      moveGesture();
    } else if (e.pointerId === penId) {
      penAt(e);
    } else if (mousePan) {
      const p = localPt(e);
      view.ox += p.x - mousePan.x;
      view.oy += p.y - mousePan.y;
      mousePan = p;
      requestDraw();
    }
  });

  function endPointer(e) {
    if (touches.delete(e.pointerId)) restartGesture();
    if (e.pointerId === penId) penId = null;
    if (e.pointerType === 'mouse') mousePan = null;
  }
  cv.addEventListener('pointerup', endPointer);
  cv.addEventListener('pointercancel', endPointer);
  cv.addEventListener('contextmenu', (e) => e.preventDefault());

  // Con lăn chuột / chụm trên bàn di chuột máy tính
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = localPt(e);
    zoomAt(p.x, p.y, view.scale * Math.exp(-e.deltaY * 0.0015));
  }, { passive: false });

  // Chặn Safari tự phóng to cả trang hoặc kéo nảy trang
  ['gesturestart', 'gesturechange', 'gestureend'].forEach((t) =>
    document.addEventListener(t, (e) => e.preventDefault()));
  document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('dblclick', (e) => e.preventDefault());

  zoomBtn.addEventListener('click', fitDefault);

  // ---------- Nút chưa làm ----------
  const toastEl = document.getElementById('toast');
  let toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1800);
  }
  document.querySelectorAll('[data-later]').forEach((b) =>
    b.addEventListener('click', () => toast('"' + b.dataset.later + '" sẽ làm ở mục sau')));

  document.getElementById('allowPortrait').addEventListener('click', () =>
    document.body.classList.add('allow-portrait'));

  document.getElementById('ver').textContent = 'Bản ' + VERSION;

  // ---------- Khởi động ----------
  new ResizeObserver(resize).observe(stage);
  resize();

  // Chạy offline: chỉ đăng ký khi app mở qua https (GitHub Pages) hoặc localhost
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
    let hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) toast('Đã có bản mới. Đóng hẳn app rồi mở lại.');
      hadController = true;
    });
  }
})();
