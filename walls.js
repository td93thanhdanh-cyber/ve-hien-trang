'use strict';
/*
 * Tường: dữ liệu, hình học, cách vẽ.
 *
 * Một đoạn tường lưu theo ĐƯỜNG TIM (a -> b), đơn vị mm:
 *   { id, type: 'wall', kind: 'xay' | 'nhe', a: {x,y}, b: {x,y},
 *     thickness: 200,          // dày tường
 *     length: null,            // số đo bạn gõ (mục 3). null = chưa gõ
 *     uncertain: false,        // số có dấu "?"
 *     measure: 'LL' | 'PB',    // lọt lòng / phủ bì
 *     layer: 'TUONG' }         // layer khi xuất DXF sau này
 *
 * Lọt lòng của một đoạn = dài đường tim trừ nửa bề dày các tường
 * cắt ngang ở 2 đầu (tường nối thẳng hàng thì không trừ).
 */
window.Walls = (function () {
  let nextId = 1;

  function create(a, b, thickness, kind) {
    return {
      id: 'w' + (nextId++),
      type: 'wall',
      kind: kind || 'xay',
      a: { x: a.x, y: a.y },
      b: { x: b.x, y: b.y },
      thickness: thickness || 200,
      length: null,
      uncertain: false,
      measure: 'LL',
      layer: 'TUONG',
    };
  }

  const same = (p, q) => Math.abs(p.x - q.x) < 0.01 && Math.abs(p.y - q.y) < 0.01;
  const len = (w) => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
  const dir = (w) => { const L = len(w) || 1; return { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L }; };

  // Nửa bề dày lớn nhất của các tường KHÔNG thẳng hàng nối vào điểm p
  function jointExt(walls, w, p) {
    const d = dir(w);
    let ext = 0;
    for (const o of walls) {
      if (o === w) continue;
      if (!same(o.a, p) && !same(o.b, p)) continue;
      const e = dir(o);
      if (Math.abs(d.x * e.y - d.y * e.x) < 0.02) continue; // thẳng hàng
      ext = Math.max(ext, o.thickness / 2);
    }
    return ext;
  }

  function clearLength(walls, w) {
    return len(w) - jointExt(walls, w, w.a) - jointExt(walls, w, w.b);
  }

  // 4 góc của tường (đã kéo dài ở chỗ nối để góc được kín)
  function outline(walls, w) {
    const d = dir(w), n = { x: -d.y, y: d.x }, h = w.thickness / 2;
    const ea = jointExt(walls, w, w.a), eb = jointExt(walls, w, w.b);
    const A = { x: w.a.x - d.x * ea, y: w.a.y - d.y * ea };
    const B = { x: w.b.x + d.x * eb, y: w.b.y + d.y * eb };
    return [
      { x: A.x + n.x * h, y: A.y + n.y * h },
      { x: B.x + n.x * h, y: B.y + n.y * h },
      { x: B.x - n.x * h, y: B.y - n.y * h },
      { x: A.x - n.x * h, y: A.y - n.y * h },
    ];
  }

  function endpoints(walls) {
    const pts = [];
    for (const w of walls) pts.push(w.a, w.b);
    return pts;
  }

  // ---------- Vẽ ----------
  let hatchTile = null;
  function hatchPattern(ctx, view) {
    if (!hatchTile) {
      hatchTile = document.createElement('canvas');
      hatchTile.width = hatchTile.height = 8;
      const c = hatchTile.getContext('2d');
      c.strokeStyle = '#111';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(0, 8); c.lineTo(8, 0);
      c.moveTo(-1, 1); c.lineTo(1, -1);
      c.moveTo(7, 9); c.lineTo(9, 7);
      c.stroke();
    }
    const pat = ctx.createPattern(hatchTile, 'repeat');
    // Gạch chéo bám theo bản vẽ khi kéo, không trượt
    if (pat.setTransform) pat.setTransform(new DOMMatrix().translate(view.ox % 8, view.oy % 8));
    return pat;
  }

  function polyPath(ctx, view, pts) {
    ctx.beginPath();
    pts.forEach((p, i) => {
      const sx = p.x * view.scale + view.ox, sy = p.y * view.scale + view.oy;
      if (i) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy);
    });
    ctx.closePath();
  }

  // Vẽ viền tất cả trước, rồi tô tất cả: chỗ 2 tường chồng nhau sẽ không còn nét viền ở giữa
  function drawAll(ctx, view, walls, opts) {
    opts = opts || {};
    const alpha = opts.alpha == null ? 1 : opts.alpha;
    const all = opts.context || walls;
    const shapes = walls.map((w) => ({ w, pts: outline(all, w) }));
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = opts.color || '#111';
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'miter';
    for (const s of shapes) { polyPath(ctx, view, s.pts); ctx.stroke(); }
    const pat = hatchPattern(ctx, view);
    for (const s of shapes) {
      polyPath(ctx, view, s.pts);
      ctx.fillStyle = '#fff';
      ctx.fill();
      if (s.w.kind === 'xay') { ctx.fillStyle = pat; ctx.fill(); }
    }
    ctx.restore();
  }

  // Tia từ giữa tường theo hướng n có cắt tường nào khác không (để biết phía nào là trong phòng)
  function rayHits(walls, w, n) {
    const m = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 };
    for (const o of walls) {
      if (o === w) continue;
      const ex = o.b.x - o.a.x, ey = o.b.y - o.a.y;
      const den = n.x * ey - n.y * ex;
      if (Math.abs(den) < 1e-9) continue;
      const qx = o.a.x - m.x, qy = o.a.y - m.y;
      const t = (qx * ey - qy * ex) / den;     // khoảng cách dọc tia
      const u = (qx * n.y - qy * n.x) / den;   // vị trí trên tường kia (0..1)
      if (t > 1 && u >= 0 && u <= 1) return true;
    }
    return false;
  }

  // Số lọt lòng do app tính: mờ, trong ngoặc ( ). Đặt phía trong phòng nếu nhận ra được
  function drawLabels(ctx, view, walls, opts) {
    opts = opts || {};
    const all = opts.context || walls;
    ctx.save();
    ctx.font = '15px -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const w of walls) {
      const L = len(w) * view.scale;
      if (L < 50) continue;
      const d = dir(w);
      let ang = Math.atan2(d.y, d.x);
      if (ang > Math.PI / 2 || ang <= -Math.PI / 2) ang += Math.PI; // chữ không bị lộn ngược
      let n = { x: -Math.sin(ang), y: Math.cos(ang) };
      // Chữ đặt ở phía -n. Nếu phía +n mới là trong phòng thì đổi bên
      const inPlus = rayHits(all, w, n), inMinus = rayHits(all, w, { x: -n.x, y: -n.y });
      if (inPlus && !inMinus) n = { x: -n.x, y: -n.y };
      const off = w.thickness / 2 * view.scale + 13;
      const mx = (w.a.x + w.b.x) / 2 * view.scale + view.ox - n.x * off;
      const my = (w.a.y + w.b.y) / 2 * view.scale + view.oy - n.y * off;
      const text = w.length != null
        ? String(w.length) + (w.uncertain ? '?' : '')
        : '(' + Math.round(clearLength(all, w)) + ')';
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(ang);
      ctx.fillStyle = w.length != null ? '#D3302F' : (opts.color || '#8a8a8a');
      ctx.fillText(text, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  return { create, same, len, clearLength, endpoints, drawAll, drawLabels };
})();
