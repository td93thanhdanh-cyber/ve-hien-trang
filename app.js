'use strict';
/*
 * Vẽ hiện trạng
 *   Mục 1: lưới ô, phóng to / thu nhỏ, kéo.
 *   Mục 2: vẽ tường bằng chạm điểm đầu, điểm cuối; bắt ngang, dọc, bắt đầu tường.
 * Toạ độ bản vẽ tính bằng mm. Trục y hướng xuống (như màn hình).
 * Màn hình:  sx = x * view.scale + view.ox ;  sy = y * view.scale + view.oy
 */
(function () {
  const VERSION = '0.2.0';

  // ---------- Thông số ----------
  const GRID_MINOR = 100;      // mm, ô nhỏ
  const GRID_MAJOR = 1000;     // mm, ô lớn
  const MIN_LINE_GAP = 6;      // px: ô nhỏ hơn mức này thì không vẽ
  const MIN_SCALE = 0.005;     // px / mm
  const MAX_SCALE = 2;         // px / mm
  const DEFAULT_SPAN = 20000;  // mm: khung mặc định thấy khoảng 20 m
  const SNAP_PX = 22;          // px: Pencil cách đầu tường dưới mức này thì bắt vào
  const ORTHO_DEG = 8;         // độ: lệch ngang/dọc dưới mức này thì bắt thẳng
  const DRAG_PX = 20;          // px: Pencil kéo xa hơn mức này = vẽ bằng cách kéo
  const DEFAULT_THICKNESS = 200;

  const stage = document.getElementById('stage');
  const cv = document.getElementById('cv');
  const ctx = cv.getContext('2d');
  const zoomBtn = document.getElementById('zoom');
  const hintEl = document.getElementById('hint');
  const endChainBtn = document.getElementById('endChain');

  const view = { scale: 0.05, ox: 0, oy: 0, defaultScale: 0.05 };
  let cssW = 0, cssH = 0, dpr = 1;

  // ---------- Dữ liệu bản vẽ ----------
  const doc = { app: 've-hien-trang', format: 1, unit: 'mm', objects: [] };
  const walls = () => doc.objects.filter((o) => o.type === 'wall');

  // ---------- Đổi toạ độ ----------
  const toWorld = (sx, sy) => ({ x: (sx - view.ox) / view.scale, y: (sy - view.oy) / view.scale });
  const toScreen = (p) => ({ x: p.x * view.scale + view.ox, y: p.y * view.scale + view.oy });
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function fitDefault() {
    view.defaultScale = cssW > 0 ? cssW / DEFAULT_SPAN : 0.05;
    view.scale = view.defaultScale;
    view.ox = cssW / 2;
    view.oy = cssH / 2;
    requestDraw();
  }

  function zoomAt(sx, sy, newScale) {
    const w = toWorld(sx, sy);
    view.scale = clamp(newScale, MIN_SCALE, MAX_SCALE);
    view.ox = sx - w.x * view.scale;
    view.oy = sy - w.y * view.scale;
    requestDraw();
  }

  // ---------- Công cụ Tường ----------
  let tool = 'wall';
  const chain = { start: null, first: null };  // điểm đang vẽ dở và điểm đầu của chuỗi
  let hover = null;                            // {p, snap}: vị trí Pencil để vẽ thử
  let penDown = null;                          // {sx, sy, startedChain}

  // Bắt điểm: ưu tiên đầu tường có sẵn, sau đó bắt thẳng ngang / dọc so với điểm đầu
  function snapPoint(sx, sy, from) {
    let best = null, bestD = SNAP_PX;
    const cands = Walls.endpoints(walls());
    if (chain.first) cands.push(chain.first);
    for (const e of cands) {
      const s = toScreen(e);
      const d = Math.hypot(s.x - sx, s.y - sy);
      if (d < bestD) { bestD = d; best = e; }
    }
    if (best) return { p: { x: best.x, y: best.y }, snap: 'end' };

    const p = toWorld(sx, sy);
    if (from) {
      const dx = p.x - from.x, dy = p.y - from.y;
      const t = Math.tan(ORTHO_DEG * Math.PI / 180);
      if (Math.abs(dy) <= t * Math.abs(dx)) return alignTo({ p: { x: p.x, y: from.y }, snap: 'h' }, cands, 'x');
      if (Math.abs(dx) <= t * Math.abs(dy)) return alignTo({ p: { x: from.x, y: p.y }, snap: 'v' }, cands, 'y');
    }
    return { p, snap: null };
  }

  // Đang bắt ngang (hoặc dọc) mà gần thẳng hàng với một đầu tường có sẵn thì bắt luôn vào hàng đó,
  // để góc cuối của phòng vuông với góc đầu
  function alignTo(res, cands, axis) {
    let best = null, bestD = SNAP_PX;
    for (const e of cands) {
      const d = Math.abs((e[axis] - res.p[axis]) * view.scale);
      if (d < bestD) { bestD = d; best = e; }
    }
    if (best) { res.p[axis] = best[axis]; res.guide = best; }
    return res;
  }

  function endChain() {
    chain.start = null;
    chain.first = null;
    hover = null;
    updateHint();
    requestDraw();
  }

  function addWall(a, b) {
    const sa = toScreen(a), sb = toScreen(b);
    if (Math.hypot(sa.x - sb.x, sa.y - sb.y) < 4) return null;   // quá ngắn, bỏ qua
    const w = Walls.create(a, b, DEFAULT_THICKNESS, 'xay');
    doc.objects.push(w);
    return w;
  }

  // Điểm cuối rơi vào điểm đầu chuỗi hoặc đầu một tường khác thì khép chuỗi lại
  function closesChain(p, newWall) {
    if (chain.first && Walls.same(p, chain.first)) return true;
    return walls().some((w) => w !== newWall && (Walls.same(w.a, p) || Walls.same(w.b, p)));
  }

  function wallPenDown(sx, sy) {
    const s = snapPoint(sx, sy, chain.start);
    if (!chain.start) {
      chain.start = s.p;
      chain.first = s.p;
      penDown = { sx, sy, startedChain: true };
    } else {
      penDown = { sx, sy, startedChain: false };
    }
    hover = chain.start === s.p ? null : s;
    updateHint();
    requestDraw();
  }

  function wallPenMove(sx, sy) {
    hover = snapPoint(sx, sy, chain.start);
    requestDraw();
  }

  function wallPenUp(sx, sy) {
    if (!penDown) return;
    const dragged = Math.hypot(sx - penDown.sx, sy - penDown.sy) > DRAG_PX;
    const finish = !penDown.startedChain || dragged;
    penDown = null;
    if (!finish) { updateHint(); return; }      // mới chạm điểm đầu, chờ điểm cuối
    const s = snapPoint(sx, sy, chain.start);
    const w = addWall(chain.start, s.p);
    if (!w) { requestDraw(); return; }
    if (s.snap === 'end' && closesChain(s.p, w)) { endChain(); return; }
    chain.start = s.p;                          // vẽ tiếp từ điểm cuối
    hover = null;
    updateHint();
    requestDraw();
  }

  function updateHint() {
    if (tool !== 'wall') return;
    hintEl.textContent = chain.start
      ? 'Chạm Pencil vào điểm cuối của tường.'
      : 'Chạm Pencil vào điểm đầu của tường.';
    endChainBtn.style.visibility = chain.start ? 'visible' : 'hidden';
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

  function drawGridLines(step, color) {
    const px = step * view.scale;
    if (px < MIN_LINE_GAP) return;
    const tl = toWorld(0, 0), br = toWorld(cssW, cssH);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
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

  function drawMarker(p, color, size) {
    const s = toScreen(p);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.strokeRect(s.x - size, s.y - size, size * 2, size * 2);
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, cssW, cssH);

    drawGridLines(GRID_MINOR, '#ececec');
    drawGridLines(GRID_MAJOR, '#c8c8c8');
    if (GRID_MAJOR * view.scale < MIN_LINE_GAP) drawGridLines(GRID_MAJOR * 10, '#c8c8c8');

    const ws = walls();
    Walls.drawAll(ctx, view, ws);
    Walls.drawLabels(ctx, view, ws);

    // Tường đang vẽ thử (chưa chốt)
    if (tool === 'wall' && chain.start) {
      drawMarker(chain.start, '#1259b8', 5);
      if (hover) {
        const temp = Walls.create(chain.start, hover.p, DEFAULT_THICKNESS, 'xay');
        if (Walls.len(temp) > 0.5) {
          const ctxWalls = ws.concat([temp]);
          Walls.drawAll(ctx, view, [temp], { alpha: 0.45, color: '#1259b8', context: ctxWalls });
          Walls.drawLabels(ctx, view, [temp], { color: '#1259b8', context: ctxWalls });
        }
      }
    }
    // Ô vuông xanh: Pencil đang bắt vào đầu tường
    if (tool === 'wall' && hover && hover.snap === 'end') drawMarker(hover.p, '#1259b8', 9);
    // Nét đứt xanh: đang thẳng hàng với một đầu tường có sẵn
    if (tool === 'wall' && hover && hover.guide) {
      const a = toScreen(hover.guide), b = toScreen(hover.p);
      ctx.save();
      ctx.strokeStyle = '#1259b8';
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 5]);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.restore();
    }

    zoomBtn.textContent = Math.round(view.scale / view.defaultScale * 100) + '%';
  }

  // ---------- Cảm ứng: ngón tay di chuyển, Pencil vẽ ----------
  const touches = new Map();
  let gesture = null;
  let penId = null;
  let mousePan = null;

  const localPt = (e) => {
    const r = cv.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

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
      view.ox = mid.x - gesture.world.x * view.scale;
      view.oy = mid.y - gesture.world.y * view.scale;
    }
    requestDraw();
  }

  const capture = (e) => { try { cv.setPointerCapture(e.pointerId); } catch (_) { /* bỏ qua */ } };
  const isPenLike = (e) => e.pointerType === 'pen' || e.pointerType === 'mouse';

  cv.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (e.pointerType === 'touch') {
      if (penId !== null) return;          // đang dùng Pencil thì bỏ qua lòng bàn tay
      touches.set(e.pointerId, localPt(e));
      restartGesture();
      capture(e);
    } else if (e.pointerType === 'pen' || (e.pointerType === 'mouse' && e.button === 0)) {
      penId = e.pointerId;                 // chuột trái trên máy tính = Pencil
      const p = localPt(e);
      if (tool === 'wall') wallPenDown(p.x, p.y);
      capture(e);
    } else if (e.pointerType === 'mouse') {
      mousePan = localPt(e);               // chuột phải / nút giữa: kéo (thử trên máy tính)
      capture(e);
    }
  });

  cv.addEventListener('pointermove', (e) => {
    if (touches.has(e.pointerId)) {
      touches.set(e.pointerId, localPt(e));
      moveGesture();
    } else if (mousePan) {
      const p = localPt(e);
      view.ox += p.x - mousePan.x;
      view.oy += p.y - mousePan.y;
      mousePan = p;
      requestDraw();
    } else if (isPenLike(e) && tool === 'wall' && chain.start) {
      // Pencil đang chạm, hoặc đang lơ lửng trên màn hình (iPad có hỗ trợ)
      const p = localPt(e);
      wallPenMove(p.x, p.y);
    }
  });

  function endPointer(e) {
    if (touches.delete(e.pointerId)) restartGesture();
    if (e.pointerId === penId) {
      penId = null;
      if (e.type === 'pointerup' && tool === 'wall') {
        const p = localPt(e);
        wallPenUp(p.x, p.y);
      } else {
        penDown = null;
      }
    }
    if (e.pointerType === 'mouse') mousePan = null;
  }
  cv.addEventListener('pointerup', endPointer);
  cv.addEventListener('pointercancel', endPointer);
  cv.addEventListener('pointerleave', (e) => {
    if (isPenLike(e) && penId === null && hover) { hover = null; requestDraw(); }
  });
  cv.addEventListener('contextmenu', (e) => e.preventDefault());

  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = localPt(e);
    zoomAt(p.x, p.y, view.scale * Math.exp(-e.deltaY * 0.0015));
  }, { passive: false });

  ['gesturestart', 'gesturechange', 'gestureend'].forEach((t) =>
    document.addEventListener(t, (e) => e.preventDefault()));
  document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('dblclick', (e) => e.preventDefault());
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') endChain(); });

  zoomBtn.addEventListener('click', fitDefault);
  endChainBtn.addEventListener('click', endChain);

  // ---------- Thanh công cụ ----------
  document.querySelectorAll('.tool[data-tool]').forEach((b) =>
    b.addEventListener('click', () => {
      tool = b.dataset.tool;
      document.querySelectorAll('.tool').forEach((x) => x.classList.toggle('on', x === b));
      endChain();
    }));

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

  // Để kiểm tra trên máy tính
  window.__app = { doc, view, chain };

  // ---------- Khởi động ----------
  new ResizeObserver(resize).observe(stage);
  resize();
  updateHint();

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
    let hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) toast('Đã có bản mới. Đóng hẳn app rồi mở lại.');
      hadController = true;
    });
  }
})();
