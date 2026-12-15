'use strict';
/*
 * Vẽ hiện trạng
 *   Mục 1: lưới ô, phóng to / thu nhỏ, kéo.
 *   Mục 2: vẽ tường bằng chạm điểm đầu, điểm cuối; bắt ngang, dọc, bắt đầu tường.
 *   Mục 3: gõ số đo, độ dày, vách nhẹ.
 *   Mục 4: cột, cửa, cửa sổ: chọn trong thư viện, chạm tường để đặt, gõ rộng / cao / bệ / cách góc, đổi hướng mở.
 * Toạ độ bản vẽ tính bằng mm. Trục y hướng xuống (như màn hình).
 * Màn hình:  sx = x * view.scale + view.ox ;  sy = y * view.scale + view.oy
 */
(function () {
  const VERSION = '0.4.1';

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
  const WALL_HIT_PX = 24;      // px: chạm cách tường dưới mức này thì đặt cửa lên tường đó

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
  const openings = () => doc.objects.filter((o) => o.type === 'opening');
  const columns = () => doc.objects.filter((o) => o.type === 'column');
  const byId = (id) => doc.objects.find((o) => o.id === id) || null;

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

  // ---------- Cài đặt ----------
  const settings = { kind: 'xay', thickness: 200, keep: 'a', doorKind: 'cua1' };
  let tool = 'wall';

  // =====================================================================
  //  BÀN PHÍM SỐ — dùng chung cho tường, cửa, cột, độ dày
  // =====================================================================
  /*
   * kp.target: đối tượng đang gõ số. kp.fields: các ô số (Dài / Rộng, Cao, Bệ, Cách góc / Ngang, Dài).
   * Gõ số vào ô đang chọn; bấm Xong (hoặc chọn ô khác, vẽ tiếp, chọn đối tượng khác) thì ghi số vào bản vẽ.
   */
  const kp = { target: null, mode: null, fields: [], active: 0, pb: false, explicit: false };
  const kpEls = {
    title: document.getElementById('kpTitle'),
    fields: document.getElementById('kpFields'),
    q: document.getElementById('kpQ'),
    pb: document.getElementById('kpPB'),
    keepBox: document.getElementById('kpKeep'),
    keepLbl: document.getElementById('kpKeepLbl'),
    swing: document.getElementById('kpSwing'),
    side: document.getElementById('kpSide'),
    hinge: document.getElementById('kpHinge'),
    code: document.getElementById('kpCode'),
  };

  const numStr = (v) => (v != null ? String(v) : '');

  function fieldsFor(obj) {
    if (!obj) return [];
    if (obj.type === 'wall') {
      return [{ key: 'length', label: 'Dài', digits: numStr(obj.length), unc: !!obj.uncertain }];
    }
    if (obj.type === 'opening') {
      const f = [
        { key: 'width', label: 'Rộng', digits: numStr(obj.width), unc: !!obj.unc.width },
        { key: 'height', label: 'Cao', digits: numStr(obj.height), unc: !!obj.unc.height },
      ];
      if (obj.kind === 'so') f.push({ key: 'sill', label: 'Bệ', digits: numStr(obj.sill), unc: !!obj.unc.sill });
      f.push({ key: 'offset', label: 'Cách góc', digits: numStr(obj.offset), unc: !!obj.unc.offset });
      return f;
    }
    if (obj.type === 'column') {
      return [
        { key: 'w', label: 'Ngang', digits: numStr(obj.w), unc: !!obj.unc.w },
        { key: 'h', label: 'Dài', digits: numStr(obj.h), unc: !!obj.unc.h },
      ];
    }
    return [];
  }

  // explicit = bạn chạm vào số / ký hiệu để chọn (lúc đó nút loại tường / độ dày đổi luôn tường này).
  // Tường vừa vẽ xong cũng được chọn để gõ số, nhưng nút loại / độ dày chỉ dùng cho tường vẽ sau.
  function select(obj, explicit) {
    commitKeypad();
    kp.target = obj || null;
    kp.mode = obj ? obj.type : null;
    kp.fields = fieldsFor(obj);
    kp.active = 0;
    kp.pb = !!(obj && obj.type === 'wall' && obj.measure === 'PB');
    kp.explicit = !!(obj && explicit);
    renderKeypad();
    requestDraw();
  }

  function placeholderFor(f) {
    const t = kp.target;
    if (!t) return '';
    if (t.type === 'wall') {
      const tmp = Object.assign({}, t, { measure: kp.pb ? 'PB' : 'LL' });
      return '(' + Math.round(Walls.measured(walls().map((x) => (x === t ? tmp : x)), tmp)) + ')';
    }
    if (t.type === 'opening') {
      if (f.key === 'width') return '(' + Openings.W(t) + ')';
      if (f.key === 'height') return '(' + Openings.H(t) + ')';
      if (f.key === 'sill') return '(' + Openings.SILL(t) + ')';
      return '–';
    }
    if (t.type === 'column') return '(' + Openings.COLUMN[f.key] + ')';
    return '';
  }

  function renderKeypad() {
    const t = kp.target;
    // Tiêu đề
    if (kp.mode === 'thickness') kpEls.title.textContent = 'Độ dày tường (mm)';
    else if (!t) kpEls.title.textContent = tool === 'door' ? 'Chạm vào tường để đặt cửa' : tool === 'column' ? 'Chạm để đặt cột' : 'Chưa chọn';
    else if (t.type === 'wall') kpEls.title.textContent = (kp.pb ? 'Phủ bì' : 'Lọt lòng') + (t.kind === 'nhe' ? ' · vách nhẹ' : '') + ' · dày ' + t.thickness;
    else if (t.type === 'opening') kpEls.title.textContent = Openings.KINDS[t.kind].name;
    else if (t.type === 'column') kpEls.title.textContent = 'Cột';

    // Các ô số
    kpEls.fields.innerHTML = '';
    const list = kp.mode === 'thickness'
      ? [{ key: 'thickness', label: 'Dày', digits: kp.fields[0] ? kp.fields[0].digits : '' }]
      : kp.fields;
    kpEls.fields.classList.toggle('single', list.length <= 1);
    list.forEach((f, i) => {
      const b = document.createElement('button');
      b.className = 'fld' + (i === kp.active ? ' on' : '');
      const lbl = document.createElement('span');
      lbl.className = 'lbl';
      lbl.textContent = f.label;
      const val = document.createElement('span');
      val.className = 'val';
      if (f.digits) val.textContent = f.digits + (f.unc ? '?' : '');
      else {
        val.textContent = kp.mode === 'thickness' ? String(settings.thickness) : placeholderFor(f);
        val.classList.add('placeholder');
      }
      b.append(lbl, val);
      b.addEventListener('click', () => {
        if (i === kp.active) return;
        commitKeypad();
        kp.active = i;
        renderKeypad();
      });
      kpEls.fields.appendChild(b);
    });
    if (!list.length) {
      const empty = document.createElement('div');
      empty.className = 'fld-empty';
      empty.textContent = 'Vẽ hoặc chạm vào số của một đối tượng để gõ số';
      kpEls.fields.appendChild(empty);
    }

    const f = kp.fields[kp.active];
    const hasField = !!(t && f && kp.mode !== 'thickness');
    kpEls.q.style.visibility = hasField ? 'visible' : 'hidden';
    kpEls.q.classList.toggle('on', !!(f && f.unc));
    kpEls.pb.style.display = t && t.type === 'wall' && kp.mode !== 'thickness' ? '' : 'none';
    kpEls.pb.classList.toggle('on', kp.pb);

    // Giữ cố định (tường) / Cách góc tính từ (cửa)
    if (t && t.type === 'wall' && kp.mode !== 'thickness') {
      kpEls.keepBox.style.display = '';
      kpEls.keepLbl.textContent = 'Giữ cố định:';
      document.querySelectorAll('[data-keep]').forEach((b) => b.classList.toggle('on', b.dataset.keep === settings.keep));
    } else if (t && t.type === 'opening' && kp.mode !== 'thickness') {
      kpEls.keepBox.style.display = '';
      kpEls.keepLbl.textContent = 'Cách góc tính từ:';
      document.querySelectorAll('[data-keep]').forEach((b) => b.classList.toggle('on', b.dataset.keep === t.offsetFrom));
    } else {
      kpEls.keepBox.style.display = 'none';
    }

    // Hướng mở, mã cửa
    if (t && t.type === 'opening' && kp.mode !== 'thickness') {
      const sw = Openings.KINDS[t.kind].swing;
      kpEls.swing.style.display = '';
      kpEls.side.style.display = sw === 'both' || sw === 'side' || sw === 'hinge' ? '' : 'none';
      kpEls.side.textContent = t.kind === 'lua' ? 'Đổi phía mũi tên' : 'Đổi phía mở';
      kpEls.hinge.style.display = sw === 'both' || sw === 'hinge' ? '' : 'none';
      kpEls.hinge.textContent = t.kind === 'lua' ? 'Đổi chiều lùa' : 'Đổi bản lề';
      kpEls.code.textContent = 'Mã: ' + (t.code || '');
    } else {
      kpEls.swing.style.display = 'none';
    }
  }

  // Ghi số đang gõ vào bản vẽ. force = bấm Xong (lúc đó cũng cho tường cam dài lại đúng số đã gõ)
  function commitKeypad(force) {
    if (kp.mode === 'thickness') {
      const f = kp.fields[0];
      const v = f ? parseInt(f.digits, 10) : NaN;
      kp.mode = kp.target ? kp.target.type : null;
      kp.fields = fieldsFor(kp.target);
      kp.active = 0;
      if (v > 0) setThickness(v);
      renderKeypad();
      return [];
    }
    const t = kp.target, f = kp.fields[kp.active];
    if (!t || !f) return [];
    const val = f.digits ? parseInt(f.digits, 10) : null;
    const v = val > 0 ? val : null;

    if (t.type === 'wall') {
      const changed = v !== t.length || (v != null && f.unc) !== !!t.uncertain || (kp.pb ? 'PB' : 'LL') !== t.measure;
      if (!changed && !(force && Walls.mismatch(walls(), t))) return [];
      const backup = JSON.stringify(doc.objects);
      t.length = v;
      t.uncertain = v != null && f.unc;
      t.measure = kp.pb ? 'PB' : 'LL';
      const r = Walls.applyLength(walls(), t, settings.keep);
      if (!r.ok) {
        restore(backup);
        toast('Số này làm tường ngắn hơn 0. Kiểm tra lại số đo.');
        return [];
      }
      movePoints(r.moves);
      requestDraw();
      return r.moves;
    }
    if (t.type === 'opening' || t.type === 'column') {
      t[f.key] = v;
      t.unc[f.key] = v != null && !!f.unc;
      // Đặt "cách góc" lần đầu: tính từ đầu tường gần cửa hơn
      if (t.type === 'opening' && f.key === 'offset' && v != null && !t._offsetChosen) {
        const w = byId(t.wall);
        if (w) t.offsetFrom = t.pos <= Walls.len(w) / 2 ? 'a' : 'b';
        t._offsetChosen = true;
      }
      requestDraw();
    }
    return [];
  }

  function restore(json) {
    const old = JSON.parse(json);
    doc.objects.length = 0;
    old.forEach((o) => doc.objects.push(o));
    if (kp.target) {
      kp.target = byId(kp.target.id);
      kp.fields = fieldsFor(kp.target);
    }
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
    const f = kp.mode === 'thickness' ? kp.fields[0] : kp.fields[kp.active];
    if (k === 'ok') {
      commitKeypad(true);
      // Cửa, cột: Xong thì sang ô kế tiếp cho nhanh
      if (kp.target && kp.target.type !== 'wall' && kp.active < kp.fields.length - 1) kp.active++;
    } else if (k === 'pb') {
      kp.pb = !kp.pb;
    } else if (!f) {
      toast('Vẽ hoặc chạm vào số của một đối tượng để gõ số');
      return;
    } else if (k === 'back') {
      f.digits = f.digits.slice(0, -1);
    } else if (k === 'q') {
      f.unc = !f.unc;
    } else if (/^[0-9]$/.test(k)) {
      if (f.digits.length < 6 && !(f.digits === '' && k === '0')) f.digits += k;
    }
    renderKeypad();
  }

  // ---------- Loại tường và độ dày ----------
  function setThickness(t) {
    settings.thickness = t;
    const s = kp.target;
    if (s && s.type === 'wall' && kp.explicit) {
      s.thickness = t;
      const r = Walls.applyLength(walls(), s, settings.keep);   // giữ đúng số đã gõ của tường này
      movePoints(r.moves);
    }
    renderOptions();
    renderKeypad();
    requestDraw();
  }

  function setKind(kind) {
    settings.kind = kind;
    const s = kp.target;
    if (s && s.type === 'wall' && kp.explicit) s.kind = kind;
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
    document.querySelectorAll('[data-door]').forEach((b) => b.classList.toggle('on', b.dataset.door === settings.doorKind));
    // Thanh dưới chỉ hiện nút của công cụ đang dùng
    document.querySelectorAll('#bottombar [data-for]').forEach((el) => {
      el.style.display = el.dataset.for.split(' ').includes(tool) ? '' : 'none';
    });
  }

  // ---------- Chạm chọn ----------
  let labelHits = [];
  function hitLabel(sx, sy) {
    for (let i = labelHits.length - 1; i >= 0; i--) {
      const h = labelHits[i];
      const dx = sx - h.cx, dy = sy - h.cy;
      const u = dx * Math.cos(h.ang) + dy * Math.sin(h.ang);
      const v = -dx * Math.sin(h.ang) + dy * Math.cos(h.ang);
      if (Math.abs(u) <= h.hw && Math.abs(v) <= h.hh) return h.obj;
    }
    return null;
  }

  // Chạm vào chữ số, ký hiệu cửa hoặc cột thì chọn nó
  function hitObject(sx, sy) {
    const byLabel = hitLabel(sx, sy);
    if (byLabel) return byLabel;
    const p = toWorld(sx, sy);
    const col = Openings.columnAt(columns(), p, 8 / view.scale);
    if (col) return col;
    const near = Openings.nearestWall(walls(), p, WALL_HIT_PX / view.scale);
    if (near) {
      const o = Openings.openingAt(walls(), openings(), near.wall, near.pos);
      if (o) return o;
    }
    return null;
  }

  // =====================================================================
  //  CÔNG CỤ TƯỜNG
  // =====================================================================
  const chain = { start: null, first: null };  // điểm đang vẽ dở và điểm đầu của chuỗi
  let hover = null;                            // {p, snap, guide}: vị trí Pencil để vẽ thử
  let penDown = null;                          // {sx, sy, ox, oy, startedChain} hoặc {label: true}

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

  // Đang bắt ngang (hoặc dọc) mà gần thẳng hàng với một đầu tường có sẵn thì bắt luôn vào hàng đó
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
  function closesChain(p) {
    if (chain.first && Walls.same(p, chain.first)) return true;
    return walls().some((w) => Walls.same(w.a, p) || Walls.same(w.b, p));
  }

  function wallPenDown(sx, sy) {
    // Chưa vẽ dở mà chạm vào chữ số (của tường, cửa, cột): chọn nó để gõ số.
    // Chỉ xét chữ số, không xét thân cột, để vẫn bắt đầu vẽ được tường từ góc có cột.
    if (!chain.start) {
      const obj = hitLabel(sx, sy);
      if (obj) { select(obj, true); penDown = { label: true }; return; }
    }
    // Số đang gõ dở được ghi trước khi vẽ tiếp. Ghi số làm điểm cuối dời đi,
    // nên chỗ bạn vừa chạm cũng dời theo đúng chừng đó (bạn nhắm theo điểm cuối cũ).
    // Nhưng nếu bạn chạm đúng vào một đầu tường có sẵn thì bắt vào chính đầu đó.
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
    const closing = s.snap === 'end' && closesChain(s.p);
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

  // =====================================================================
  //  CÔNG CỤ CỬA VÀ CỘT
  // =====================================================================
  function doorPenDown(sx, sy) {
    const obj = hitObject(sx, sy);
    if (obj) { select(obj, true); return; }
    const p = toWorld(sx, sy);
    const near = Openings.nearestWall(walls(), p, WALL_HIT_PX / view.scale);
    if (!near) { toast('Chạm Pencil lên một bức tường để đặt cửa'); return; }
    commitKeypad();
    // Mặc định cửa mở vào trong phòng
    const w = near.wall, n = Walls.left(Walls.dir(w)), nIn = Walls.insideNormal(walls(), w);
    const side = n.x * nIn.x + n.y * nIn.y > 0 ? 1 : -1;
    const o = Openings.create(doc.objects, settings.doorKind, w, near.pos, side);
    doc.objects.push(o);
    select(o, true);
  }

  function columnPenDown(sx, sy) {
    const obj = hitObject(sx, sy);
    if (obj) { select(obj, true); return; }
    commitKeypad();
    const s = snapPoint(sx, sy, null);        // chạm gần góc tường thì cột vào đúng góc
    const c = Openings.createColumn(s.p.x, s.p.y);
    doc.objects.push(c);
    select(c, true);
  }

  function updateHint() {
    const hints = {
      wall: chain.start ? 'Chạm Pencil vào điểm cuối.' : 'Chạm Pencil vào điểm đầu.',
      door: 'Chọn loại, chạm Pencil lên tường.',
      column: 'Chạm Pencil để đặt cột.',
    };
    hintEl.textContent = hints[tool] || '';
    endChainBtn.style.visibility = tool === 'wall' && chain.start ? 'visible' : 'hidden';
  }

  // =====================================================================
  //  VẼ
  // =====================================================================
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

    const ws = walls(), os = openings(), cs = columns();
    const sel = kp.target;
    Walls.drawAll(ctx, view, ws);
    if (sel && sel.type === 'wall' && ws.includes(sel)) Walls.drawSelected(ctx, view, ws, sel);
    Openings.drawOpenings(ctx, view, ws, os, byId, { selected: sel });
    Openings.drawColumns(ctx, view, cs, { selected: sel });
    labelHits = Walls.drawLabels(ctx, view, ws, { selected: sel })
      .concat(Openings.drawLabels(ctx, view, ws, os, cs, byId, { selected: sel }));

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
    if (tool === 'wall' && hover && hover.snap === 'end') drawMarker(hover.p, '#1259b8', 9);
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

  // =====================================================================
  //  CẢM ỨNG: ngón tay di chuyển, Pencil vẽ
  // =====================================================================
  const touches = new Map();
  let gesture = null;
  let fingerTap = null;                // 1 ngón chạm nhẹ (không kéo) có thể là chạm chọn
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
      else if (tool === 'door') doorPenDown(p.x, p.y);
      else if (tool === 'column') columnPenDown(p.x, p.y);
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
      // Ngón tay chạm nhẹ vào số / cửa / cột: chọn nó
      if (e.type === 'pointerup' && fingerTap && fingerTap.id === e.pointerId && Date.now() - fingerTap.t < 400) {
        const obj = hitObject(fingerTap.x, fingerTap.y);
        if (obj) select(obj, true);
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

  // ---------- Nút bàn phím số ----------
  document.querySelectorAll('[data-key]').forEach((b) =>
    b.addEventListener('click', () => keypadPress(b.dataset.key)));
  document.querySelectorAll('[data-keep]').forEach((b) =>
    b.addEventListener('click', () => {
      const t = kp.target;
      if (t && t.type === 'opening') { t.offsetFrom = b.dataset.keep; t._offsetChosen = true; requestDraw(); }
      else settings.keep = b.dataset.keep;
      renderKeypad();
    }));
  kpEls.side.addEventListener('click', () => {
    const t = kp.target;
    if (t && t.type === 'opening') { t.side = -(t.side || 1); requestDraw(); }
  });
  kpEls.hinge.addEventListener('click', () => {
    const t = kp.target;
    if (t && t.type === 'opening') { t.hinge = t.hinge === 'b' ? 'a' : 'b'; requestDraw(); }
  });
  kpEls.code.addEventListener('click', () => {
    const t = kp.target;
    if (!t || t.type !== 'opening') return;
    const v = window.prompt('Mã cửa (ví dụ D1, S2):', t.code || '');
    if (v != null && v.trim()) { t.code = v.trim().toUpperCase(); renderKeypad(); requestDraw(); }
  });

  // ---------- Thanh dưới ----------
  document.querySelectorAll('[data-kind]').forEach((b) =>
    b.addEventListener('click', () => setKind(b.dataset.kind)));
  document.querySelectorAll('[data-thick]').forEach((b) =>
    b.addEventListener('click', () => { commitKeypad(); setThickness(Number(b.dataset.thick)); }));
  document.getElementById('thickOther').addEventListener('click', () => {
    commitKeypad();
    kp.mode = 'thickness';
    kp.fields = [{ key: 'thickness', label: 'Dày', digits: '', unc: false }];
    kp.active = 0;
    renderKeypad();
  });
  document.querySelectorAll('[data-door]').forEach((b) =>
    b.addEventListener('click', () => { settings.doorKind = b.dataset.door; renderOptions(); }));

  // ---------- Thanh công cụ ----------
  document.querySelectorAll('.tool[data-tool]').forEach((b) =>
    b.addEventListener('click', () => {
      commitKeypad();
      tool = b.dataset.tool;
      document.querySelectorAll('.tool').forEach((x) => x.classList.toggle('on', x === b));
      endChain();
      renderOptions();
      renderKeypad();
    }));

  const toastEl = document.getElementById('toast');
  let toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
  }
  document.querySelectorAll('[data-later]').forEach((b) =>
    b.addEventListener('click', () => toast('"' + b.dataset.later + '" sẽ làm ở mục sau')));

  document.getElementById('allowPortrait').addEventListener('click', () =>
    document.body.classList.add('allow-portrait'));

  document.getElementById('ver').textContent = 'Bản ' + VERSION;

  // Để kiểm tra trên máy tính
  window.__app = { doc, view, chain, settings, kp, get tool() { return tool; } };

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
