'use strict';
/*
 * Vẽ hiện trạng
 *   Mục 1: lưới ô, phóng to / thu nhỏ, kéo.
 *   Mục 2: vẽ tường bằng chạm điểm đầu, điểm cuối; bắt ngang, dọc, bắt đầu tường.
 * Toạ độ bản vẽ tính bằng mm. Trục y hướng xuống (như màn hình).
 * Màn hình:  sx = x * view.scale + view.ox ;  sy = y * view.scale + view.oy
 */
(function () {
  const VERSION = '0.3.1';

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
  const TAP_PX = 10;           // px: ngón tay chạm mà xê dịch dưới mức này = chạm (không phải kéo)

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

  // ---------- Cài đặt cho tường mới ----------
  const settings = { kind: 'xay', thickness: 200, keep: 'a' };

  // ---------- Tường đang chọn và bàn phím số ----------
  let selected = null;                 // tường đang gõ số
  let labelHits = [];                  // vị trí các chữ số trên tường (để chạm chọn)
  const kp = { mode: 'length', digits: '', uncertain: false, pb: false };
  const kpEls = {
    title: document.getElementById('kpTitle'),
    value: document.getElementById('kpValue'),
    q: document.getElementById('kpQ'),
    pb: document.getElementById('kpPB'),
    keep: document.getElementById('kpKeep'),
    flags: document.getElementById('kpFlags'),
  };

  // explicit = bạn chạm vào số để chọn (lúc đó nút loại tường / độ dày đổi luôn tường này).
  // Tường vừa vẽ xong cũng được chọn để gõ số, nhưng nút loại / độ dày chỉ dùng cho tường vẽ sau.
  let selectedExplicit = false;
  function select(w, explicit) {
    commitKeypad();
    selected = w;
    selectedExplicit = !!(w && explicit);
    kp.mode = 'length';
    kp.digits = w && w.length != null ? String(w.length) : '';
    kp.uncertain = !!(w && w.uncertain);
    kp.pb = !!(w && w.measure === 'PB');
    renderKeypad();
    requestDraw();
  }

  function renderKeypad() {
    const isLen = kp.mode === 'length';
    kpEls.flags.style.visibility = isLen && selected ? 'visible' : 'hidden';
    kpEls.keep.style.visibility = isLen && selected ? 'visible' : 'hidden';
    if (!isLen) {
      kpEls.title.textContent = 'Độ dày tường (mm)';
      kpEls.value.textContent = kp.digits || String(settings.thickness);
      kpEls.value.classList.toggle('placeholder', !kp.digits);
    } else if (!selected) {
      kpEls.title.textContent = 'Chưa chọn tường';
      kpEls.value.textContent = '';
    } else {
      kpEls.title.textContent = (kp.pb ? 'Phủ bì' : 'Lọt lòng') + (selected.kind === 'nhe' ? ' · vách nhẹ' : '') + ' · dày ' + selected.thickness;
      if (kp.digits) {
        kpEls.value.textContent = kp.digits + (kp.uncertain ? '?' : '');
        kpEls.value.classList.remove('placeholder');
      } else {
        const tmp = Object.assign({}, selected, { measure: kp.pb ? 'PB' : 'LL' });
        kpEls.value.textContent = '(' + Math.round(Walls.measured(walls().map((x) => x === selected ? tmp : x), tmp)) + ')';
        kpEls.value.classList.add('placeholder');
      }
    }
    kpEls.q.classList.toggle('on', kp.uncertain);
    kpEls.pb.classList.toggle('on', kp.pb);
    document.querySelectorAll('[data-keep]').forEach((b) => b.classList.toggle('on', b.dataset.keep === settings.keep));
  }

  // Bấm Xong (hoặc vẽ tiếp / chọn tường khác): ghi số vào tường rồi cho tường dài đúng số đó
  function commitKeypad(force) {
    if (kp.mode === 'thickness') {
      const t = parseInt(kp.digits, 10);
      kp.mode = 'length';
      kp.digits = selected && selected.length != null ? String(selected.length) : '';
      if (t > 0) setThickness(t);
      renderKeypad();
      return;
    }
    if (!selected) return;
    const w = selected;
    const val = kp.digits ? parseInt(kp.digits, 10) : null;
    const newLen = val > 0 ? val : null;
    const changed = newLen !== w.length || kp.uncertain !== w.uncertain || (kp.pb ? 'PB' : 'LL') !== w.measure;
    // Bấm Xong lại trên tường đang lệch (cam) = bạn muốn cho tường dài đúng lại số đã gõ
    if (!changed && !(force && Walls.mismatch(walls(), w))) return;
    const backup = JSON.stringify(doc.objects);
    w.length = newLen;
    w.uncertain = newLen != null && kp.uncertain;
    w.measure = kp.pb ? 'PB' : 'LL';
    const r = Walls.applyLength(walls(), w, settings.keep);
    if (!r.ok) {
      restore(backup);
      toast('Số này làm tường ngắn hơn 0. Kiểm tra lại số đo.');
      return;
    }
    movePoints(r.moves);
    requestDraw();
    return r.moves;
  }

  // Nếu không dời được thì trả lại như cũ
  function restore(json) {
    const old = JSON.parse(json);
    doc.objects.length = 0;
    old.forEach((o) => doc.objects.push(o));
    if (selected) selected = doc.objects.find((o) => o.id === selected.id) || null;
    renderKeypad();
    requestDraw();
  }

  // Các điểm đang vẽ dở đi theo tường đã dời
  function movePoints(moves) {
    for (const m of moves) {
      for (const k of ['start', 'first']) {
        if (chain[k] && Walls.same(chain[k], m.from)) chain[k] = { x: m.to.x, y: m.to.y };
      }
    }
  }

  function keypadPress(k) {
    if (k === 'back') kp.digits = kp.digits.slice(0, -1);
    else if (k === 'ok') commitKeypad(true);
    else if (k === 'q') kp.uncertain = !kp.uncertain;
    else if (k === 'pb') kp.pb = !kp.pb;
    else if (/^[0-9]$/.test(k)) {
      if (!selected && kp.mode === 'length') { toast('Vẽ một tường, hoặc chạm vào số của tường để chọn'); return; }
      if (kp.digits.length < 6 && !(kp.digits === '' && k === '0')) kp.digits += k;
    }
    renderKeypad();
  }

  // ---------- Loại tường và độ dày ----------
  function setThickness(t) {
    settings.thickness = t;
    if (selected && selectedExplicit) {
      selected.thickness = t;
      const r = Walls.applyLength(walls(), selected, settings.keep);   // giữ đúng số đã gõ của tường này
      movePoints(r.moves);
    }
    renderOptions();
    renderKeypad();
    requestDraw();
  }

  function setKind(kind) {
    settings.kind = kind;
    if (selected && selectedExplicit) selected.kind = kind;
    renderOptions();
    renderKeypad();
    requestDraw();
  }

  function renderOptions() {
    document.querySelectorAll('[data-kind]').forEach((b) => b.classList.toggle('on', b.dataset.kind === settings.kind));
    let preset = false;
    document.querySelectorAll('[data-thick]').forEach((b) => {
      const on = Number(b.dataset.thick) === settings.thickness;
      preset = preset || on;
      b.classList.toggle('on', on);
    });
    const other = document.getElementById('thickOther');
    other.classList.toggle('on', !preset);
    other.textContent = preset ? 'Khác…' : settings.thickness + '…';
  }

  function hitLabel(sx, sy) {
    for (let i = labelHits.length - 1; i >= 0; i--) {
      const h = labelHits[i];
      const dx = sx - h.cx, dy = sy - h.cy;
      const u = dx * Math.cos(h.ang) + dy * Math.sin(h.ang);
      const v = -dx * Math.sin(h.ang) + dy * Math.cos(h.ang);
      if (Math.abs(u) <= h.hw && Math.abs(v) <= h.hh) return h.w;
    }
    return null;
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
    const w = Walls.create(a, b, settings.thickness, settings.kind);
    doc.objects.push(w);
    select(w);                       // mở bàn phím cho tường vừa vẽ
    return w;
  }

  // Tường mới nối vào đầu một tường đã gõ số làm lọt lòng của tường đó ngắn đi nửa bề dày.
  // Giữ đúng số bạn đã gõ: dời đầu chỗ nối, giữ đầu kia (tường mới đi theo).
  function keepTypedAt(newWall, end) {
    const P = { x: newWall[end].x, y: newWall[end].y };
    for (const o of walls()) {
      if (o === newWall || o.length == null) continue;
      const atA = Walls.same(o.a, P), atB = Walls.same(o.b, P);
      if (!atA && !atB) continue;
      if (!Walls.mismatch(walls(), o)) continue;
      const r = Walls.applyLength(walls(), o, atA ? 'b' : 'a');
      movePoints(r.moves);
    }
  }

  // Điểm cuối rơi vào điểm đầu chuỗi hoặc đầu một tường khác thì khép chuỗi lại
  function closesChain(p, newWall) {
    if (chain.first && Walls.same(p, chain.first)) return true;
    return walls().some((w) => w !== newWall && (Walls.same(w.a, p) || Walls.same(w.b, p)));
  }

  function wallPenDown(sx, sy) {
    // Chưa vẽ dở mà chạm vào số của một tường: chọn tường đó để gõ số
    if (!chain.start) {
      const w = hitLabel(sx, sy);
      if (w) { select(w, true); penDown = { label: true }; return; }
    }
    // Số đang gõ dở được ghi trước khi vẽ tiếp. Ghi số làm điểm cuối dời đi,
    // nên chỗ bạn vừa chạm cũng dời theo đúng chừng đó (bạn nhắm theo điểm cuối cũ)
    // Nhưng nếu bạn chạm đúng vào một đầu tường có sẵn thì bắt vào chính đầu đó (dù nó có bị dời)
    const raw = snapPoint(sx, sy, chain.start);
    const before = chain.start ? toScreen(chain.start) : null;
    const moves = commitKeypad() || [];
    let ox = 0, oy = 0;
    if (raw.snap === 'end') {
      let p = { x: raw.p.x, y: raw.p.y };
      for (const m of moves) if (Walls.same(p, m.from)) p = { x: m.to.x, y: m.to.y };
      const t = toScreen(p);
      ox = t.x - sx;
      oy = t.y - sy;
    } else if (before && chain.start) {
      const after = toScreen(chain.start);
      ox = after.x - before.x;
      oy = after.y - before.y;
    }
    sx += ox; sy += oy;
    const s = snapPoint(sx, sy, chain.start);
    if (!chain.start) {
      chain.start = s.p;
      chain.first = s.p;
      penDown = { sx, sy, ox, oy, startedChain: true };
    } else {
      penDown = { sx, sy, ox, oy, startedChain: false };
    }
    hover = chain.start === s.p ? null : s;
    updateHint();
    requestDraw();
  }

  function wallPenMove(sx, sy) {
    if (penDown && !penDown.label) { sx += penDown.ox; sy += penDown.oy; }
    hover = snapPoint(sx, sy, chain.start);
    requestDraw();
  }

  function wallPenUp(sx, sy) {
    if (!penDown) return;
    if (penDown.label) { penDown = null; return; }
    sx += penDown.ox; sy += penDown.oy;
    const dragged = Math.hypot(sx - penDown.sx, sy - penDown.sy) > DRAG_PX;
    const finish = !penDown.startedChain || dragged;
    penDown = null;
    if (!finish) { updateHint(); return; }      // mới chạm điểm đầu, chờ điểm cuối
    const s = snapPoint(sx, sy, chain.start);
    const closing = s.snap === 'end' && closesChain(s.p, null);
    const w = addWall(chain.start, s.p);
    if (!w) { requestDraw(); return; }
    chain.start = { x: s.p.x, y: s.p.y };
    keepTypedAt(w, 'a');
    keepTypedAt(w, 'b');
    if (closing) { endChain(); return; }
    chain.start = { x: w.b.x, y: w.b.y };       // vẽ tiếp từ điểm cuối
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
    if (selected && ws.includes(selected)) Walls.drawSelected(ctx, view, ws, selected);
    labelHits = Walls.drawLabels(ctx, view, ws, { selected });

    // Tường đang vẽ thử (chưa chốt)
    if (tool === 'wall' && chain.start) {
      drawMarker(chain.start, '#1259b8', 5);
      if (hover) {
        const temp = Walls.create(chain.start, hover.p, settings.thickness, settings.kind);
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
  let fingerTap = null;                // 1 ngón chạm nhẹ (không kéo) có thể là chạm vào số của tường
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
      const p = localPt(e);
      touches.set(e.pointerId, p);
      fingerTap = touches.size === 1 ? { id: e.pointerId, x: p.x, y: p.y, t: Date.now() } : null;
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
      const p = localPt(e);
      touches.set(e.pointerId, p);
      if (fingerTap && Math.hypot(p.x - fingerTap.x, p.y - fingerTap.y) > TAP_PX) fingerTap = null;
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
    if (touches.delete(e.pointerId)) {
      restartGesture();
      // Ngón tay chạm nhẹ vào số của tường: chọn tường đó
      if (e.type === 'pointerup' && fingerTap && fingerTap.id === e.pointerId && Date.now() - fingerTap.t < 400) {
        const w = hitLabel(fingerTap.x, fingerTap.y);
        if (w) select(w, true);
      }
      fingerTap = null;
    }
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
  // Bàn phím máy tính (khi thử trên máy tính): số, xoá lùi, Enter = Xong, Esc = kết thúc chuỗi
  document.addEventListener('keydown', (e) => {
    if (e.target && e.target.tagName === 'BUTTON') e.preventDefault();   // tránh bấm trùng 2 lần
    if (e.key === 'Escape') endChain();
    else if (/^[0-9]$/.test(e.key)) keypadPress(e.key);
    else if (e.key === 'Backspace') keypadPress('back');
    else if (e.key === 'Enter') keypadPress('ok');
  });

  zoomBtn.addEventListener('click', fitDefault);
  endChainBtn.addEventListener('click', () => { commitKeypad(); endChain(); });

  // Bàn phím số trên màn hình
  document.querySelectorAll('[data-key]').forEach((b) =>
    b.addEventListener('click', () => keypadPress(b.dataset.key)));
  document.querySelectorAll('[data-keep]').forEach((b) =>
    b.addEventListener('click', () => { settings.keep = b.dataset.keep; renderKeypad(); }));

  // Thanh dưới: loại tường, độ dày
  document.querySelectorAll('[data-kind]').forEach((b) =>
    b.addEventListener('click', () => setKind(b.dataset.kind)));
  document.querySelectorAll('[data-thick]').forEach((b) =>
    b.addEventListener('click', () => { commitKeypad(); setThickness(Number(b.dataset.thick)); }));
  document.getElementById('thickOther').addEventListener('click', () => {
    commitKeypad();
    kp.mode = 'thickness';
    kp.digits = '';
    renderKeypad();
  });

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
  window.__app = { doc, view, chain, settings, get selected() { return selected; } };

  // ---------- Khởi động ----------
  new ResizeObserver(resize).observe(stage);
  resize();
  updateHint();
  renderOptions();
  renderKeypad();

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
    let hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) toast('Đã có bản mới. Đóng hẳn app rồi mở lại.');
      hadController = true;
    });
  }
})();
