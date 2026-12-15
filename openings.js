'use strict';
/*
 * Cửa, cửa sổ, ô thông (gắn trên tường) và cột.
 *
 * Cửa / cửa sổ lưu theo tường nó nằm trên, đơn vị mm:
 *   { id, type: 'opening', kind, wall: id tường,
 *     pos,                    // tâm cửa cách đầu a của tường (đường tim) — chỗ bạn chạm
 *     width, height, sill,    // rộng, cao, bệ (cửa sổ). null = chưa gõ, vẽ cỡ tạm
 *     offset, offsetFrom,     // cách góc (mm, từ mặt trong góc tường tới mép cửa), tính từ đầu 'a' / 'b'
 *     unc: {width, height, sill, offset},   // số nào có dấu "?"
 *     code,                   // D1, S1, CC1, KC1, OT1
 *     side, hinge,            // phía mở (+1 / -1 theo pháp tuyến trái của tường), bản lề ở phía đầu 'a' / 'b'
 *     layer }                 // 'CUA' hoặc 'KINH' khi xuất DXF
 *
 * Cột: { id, type: 'column', x, y (tâm), w (ngang), h (dài), unc: {w, h}, layer: 'COT' }
 */
window.Openings = (function () {
  const KINDS = {
    cua1: { name: 'Cửa 1 cánh', prefix: 'D', w: 900, h: 2200, swing: 'both' },
    cua2: { name: 'Cửa 2 cánh', prefix: 'D', w: 1400, h: 2200, swing: 'side' },
    lua: { name: 'Cửa lùa', prefix: 'D', w: 1600, h: 2200, swing: 'hinge' },
    cuon: { name: 'Cửa cuốn', prefix: 'C', w: 3000, h: 2500, swing: null },
    kinh: { name: 'Cửa kính mở', prefix: 'K', w: 900, h: 2200, swing: 'both' },
    kc: { name: 'Vách kính cố định', prefix: 'KC', w: 1500, h: 2200, swing: null },
    so: { name: 'Cửa sổ', prefix: 'S', w: 1200, h: 1200, sill: 900, swing: null },
    ot: { name: 'Ô thông', prefix: 'OT', w: 900, h: 2200, swing: null },
  };
  const COLUMN = { w: 200, h: 200 };

  let nextId = 1;
  const BLUE = '#2F6FD3', GREY = '#8a8a8a', BLACK = '#111';
  const FONT = '15px -apple-system, "Segoe UI", Roboto, Arial, sans-serif';

  function nextCode(objects, prefix) {
    let max = 0;
    const re = new RegExp('^' + prefix + '(\\d+)$');
    for (const o of objects) {
      const m = o.type === 'opening' && re.exec(o.code || '');
      if (m) max = Math.max(max, Number(m[1]));
    }
    return prefix + (max + 1);
  }

  function create(objects, kind, wall, pos, side) {
    const k = KINDS[kind];
    return {
      id: 'o' + Date.now().toString(36) + (nextId++),
      type: 'opening',
      kind,
      wall: wall.id,
      pos,
      width: null, height: null, sill: null,
      offset: null, offsetFrom: 'a',
      unc: {},
      code: nextCode(objects, k.prefix),
      side: side || 1,
      hinge: 'a',
      layer: kind === 'kinh' || kind === 'kc' || kind === 'so' ? 'KINH' : 'CUA',
    };
  }

  function createColumn(x, y) {
    return { id: 'c' + Date.now().toString(36) + (nextId++), type: 'column', x, y, w: null, h: null, unc: {}, layer: 'COT' };
  }

  // Số dùng để vẽ: số đã gõ, hoặc cỡ tạm
  const W = (o) => o.width != null ? o.width : KINDS[o.kind].w;
  const H = (o) => o.height != null ? o.height : KINDS[o.kind].h;
  const SILL = (o) => o.sill != null ? o.sill : KINDS[o.kind].sill;
  const CW = (c) => c.w != null ? c.w : COLUMN.w;
  const CH = (c) => c.h != null ? c.h : COLUMN.h;

  // Tâm cửa tính dọc đường tim từ đầu a. Có "cách góc" thì tính theo đó
  function centerPos(all, o, w) {
    if (o.offset == null) return o.pos;
    const half = W(o) / 2;
    if (o.offsetFrom === 'b') {
      return Walls.len(w) - Walls.endShape(all, w, 'b').inner - o.offset - half;
    }
    return Walls.endShape(all, w, 'a').inner + o.offset + half;
  }

  // Các điểm khung của cửa trên tường
  function frame(all, o, w) {
    const d = Walls.dir(w), n = Walls.left(d), h = w.thickness / 2;
    const c = centerPos(all, o, w), half = W(o) / 2;
    const P = (t, s) => ({ x: w.a.x + d.x * t + n.x * s, y: w.a.y + d.y * t + n.y * s });
    return { d, n, h, c, half, P, t1: c - half, t2: c + half };
  }

  // ---------- Vẽ ----------
  function drawOpenings(ctx, view, all, openings, byId, opts) {
    opts = opts || {};
    const S = (p) => ({ x: p.x * view.scale + view.ox, y: p.y * view.scale + view.oy });
    for (const o of openings) {
      const w = byId(o.wall);
      if (!w) continue;
      const f = frame(all, o, w);
      const k = KINDS[o.kind];
      const extra = 2 / view.scale;   // phủ thêm để xoá hẳn nét viền tường

      // 1) Khoét lỗ tường
      ctx.save();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      [f.P(f.t1, f.h + extra), f.P(f.t2, f.h + extra), f.P(f.t2, -f.h - extra), f.P(f.t1, -f.h - extra)]
        .map(S).forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();

      // 2) Nét khung 2 bên
      ctx.strokeStyle = opts.color || BLACK;
      ctx.lineWidth = 2;
      line(ctx, S(f.P(f.t1, f.h)), S(f.P(f.t1, -f.h)));
      line(ctx, S(f.P(f.t2, f.h)), S(f.P(f.t2, -f.h)));

      // 3) Ký hiệu theo loại
      ctx.lineWidth = 1.6;
      const side = o.side || 1;
      const hingeT = o.hinge === 'b' ? f.t2 : f.t1, freeT = o.hinge === 'b' ? f.t1 : f.t2;
      if (o.kind === 'cua1' || o.kind === 'kinh') {
        leaf(ctx, S, f, hingeT, freeT, side, W(o), o.kind === 'kinh');
      } else if (o.kind === 'cua2') {
        leaf(ctx, S, f, f.t1, f.c, side, W(o) / 2, false);
        leaf(ctx, S, f, f.t2, f.c, side, W(o) / 2, false);
      } else if (o.kind === 'lua') {
        const ov = W(o) * 0.1;
        ctx.lineWidth = 2;
        line(ctx, S(f.P(f.t1, f.h / 3)), S(f.P(f.c + ov, f.h / 3)));
        line(ctx, S(f.P(f.c - ov, -f.h / 3)), S(f.P(f.t2, -f.h / 3)));
        // mũi tên chỉ chiều lùa, nằm ngoài tường phía "side"
        ctx.lineWidth = 1.2;
        const off = side * (f.h + 180);
        const from = o.hinge === 'b' ? f.t2 - W(o) * 0.15 : f.t1 + W(o) * 0.15;
        const to = o.hinge === 'b' ? f.t1 + W(o) * 0.15 : f.t2 - W(o) * 0.15;
        arrow(ctx, S(f.P(from, off)), S(f.P(to, off)));
      } else if (o.kind === 'cuon') {
        ctx.setLineDash([7, 5]);
        line(ctx, S(f.P(f.t1, 0)), S(f.P(f.t2, 0)));
        ctx.setLineDash([]);
      } else if (o.kind === 'kc') {
        line(ctx, S(f.P(f.t1, 0)), S(f.P(f.t2, 0)));
        const xs = 3, r = Math.min(f.h, W(o) / 10);
        for (let i = 1; i <= xs; i++) {
          const t = f.t1 + (f.t2 - f.t1) * i / (xs + 1);
          line(ctx, S(f.P(t - r, r)), S(f.P(t + r, -r)));
          line(ctx, S(f.P(t - r, -r)), S(f.P(t + r, r)));
        }
      } else if (o.kind === 'so') {
        ctx.lineWidth = 1;
        line(ctx, S(f.P(f.t1, f.h)), S(f.P(f.t2, f.h)));
        line(ctx, S(f.P(f.t1, -f.h)), S(f.P(f.t2, -f.h)));
        line(ctx, S(f.P(f.t1, f.h / 3)), S(f.P(f.t2, f.h / 3)));
        line(ctx, S(f.P(f.t1, -f.h / 3)), S(f.P(f.t2, -f.h / 3)));
      } else if (o.kind === 'ot') {
        ctx.setLineDash([2, 4]);
        line(ctx, S(f.P(f.t1, 0)), S(f.P(f.t2, 0)));
        ctx.setLineDash([]);
      }

      if (opts.selected === o) {
        ctx.strokeStyle = '#2F7DE1';
        ctx.lineWidth = 3;
        ctx.beginPath();
        [f.P(f.t1, f.h + 60), f.P(f.t2, f.h + 60), f.P(f.t2, -f.h - 60), f.P(f.t1, -f.h - 60)]
          .map(S).forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function line(ctx, a, b) { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }

  function arrow(ctx, a, b) {
    line(ctx, a, b);
    const ang = Math.atan2(b.y - a.y, b.x - a.x), s = 9;
    ctx.beginPath();
    ctx.moveTo(b.x - s * Math.cos(ang - 0.45), b.y - s * Math.sin(ang - 0.45));
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(b.x - s * Math.cos(ang + 0.45), b.y - s * Math.sin(ang + 0.45));
    ctx.stroke();
  }

  // Cánh cửa: nét cánh vuông góc tường tại bản lề + cung 1/4 tới mép kia
  function leaf(ctx, S, f, hingeT, freeT, side, r, double) {
    const H = f.P(hingeT, side * f.h);
    const Tip = { x: H.x + f.n.x * side * r, y: H.y + f.n.y * side * r };
    const J = f.P(freeT, side * f.h);
    const sh = S(H), st = S(Tip), sj = S(J);
    ctx.lineWidth = 2;
    line(ctx, sh, st);
    if (double) {
      const dx = (freeT > hingeT ? 1 : -1) * 3;
      const ux = f.d.x * dx, uy = f.d.y * dx;
      line(ctx, { x: sh.x + ux, y: sh.y + uy }, { x: st.x + ux, y: st.y + uy });
    }
    ctx.lineWidth = 1.2;
    const rr = Math.hypot(st.x - sh.x, st.y - sh.y);
    const a1 = Math.atan2(st.y - sh.y, st.x - sh.x), a2 = Math.atan2(sj.y - sh.y, sj.x - sh.x);
    let diff = a2 - a1;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff <= -Math.PI) diff += 2 * Math.PI;
    ctx.beginPath();
    ctx.arc(sh.x, sh.y, rr, a1, a2, diff < 0);
    ctx.stroke();
  }

  function drawColumns(ctx, view, columns, opts) {
    opts = opts || {};
    for (const c of columns) {
      const w = CW(c) * view.scale, h = CH(c) * view.scale;
      const x = c.x * view.scale + view.ox - w / 2, y = c.y * view.scale + view.oy - h / 2;
      ctx.fillStyle = opts.color || BLACK;
      ctx.fillRect(x, y, w, h);
      if (opts.selected === c) {
        ctx.strokeStyle = '#2F7DE1';
        ctx.lineWidth = 3;
        ctx.strokeRect(x - 5, y - 5, w + 10, h + 10);
      }
    }
  }

  // ---------- Chữ ----------
  // Số đã gõ: xanh dương (có ? nếu chưa chắc). Chưa gõ: (cỡ tạm) xám
  function num(v, unc, temp) {
    return v != null ? { text: v + (unc ? '?' : ''), color: BLUE } : { text: '(' + temp + ')', color: GREY };
  }

  function drawSegs(ctx, segs, cx, cy, ang, bold) {
    ctx.font = bold ? '600 16px -apple-system, "Segoe UI", Roboto, Arial, sans-serif' : FONT;
    const widths = segs.map((s) => ctx.measureText(s.text).width);
    const total = widths.reduce((a, b) => a + b, 0);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    let x = -total / 2;
    segs.forEach((s, i) => { ctx.fillStyle = s.color; ctx.fillText(s.text, x, 0); x += widths[i]; });
    ctx.restore();
    return total;
  }

  function openingSegs(o) {
    const k = KINDS[o.kind];
    const segs = [{ text: (o.code || '') + (k.mark ? ' ' + k.mark : '') + '  ', color: BLACK }];
    segs.push(num(o.width, o.unc.width, k.w), { text: '×', color: BLUE }, num(o.height, o.unc.height, k.h));
    if (o.kind === 'so') segs.push({ text: ', bệ ', color: BLUE }, num(o.sill, o.unc.sill, k.sill));
    return segs;
  }

  function drawLabels(ctx, view, all, openings, columns, byId, opts) {
    opts = opts || {};
    const hits = [];
    ctx.save();
    for (const o of openings) {
      const w = byId(o.wall);
      if (!w) continue;
      const f = frame(all, o, w);
      const nIn = Walls.insideNormal(all, w);
      // Chữ đặt phía ngoài phòng; nếu cánh cửa mở ra phía đó thì đặt xa hơn cánh
      const outSign = (nIn.x * f.n.x + nIn.y * f.n.y) > 0 ? -1 : 1;     // dấu theo pháp tuyến trái
      const swingsOut = KINDS[o.kind].swing && (o.side || 1) === outSign;
      const reach = swingsOut ? (o.kind === 'cua2' ? W(o) / 2 : W(o)) : (o.kind === 'lua' ? 180 : 0);
      const offPx = (f.h + reach) * view.scale + 14;
      const mid = f.P(f.c, 0);
      const cx = mid.x * view.scale + view.ox + f.n.x * outSign * offPx;
      const cy = mid.y * view.scale + view.oy + f.n.y * outSign * offPx;
      let ang = Math.atan2(f.d.y, f.d.x);
      if (ang > Math.PI / 2 || ang <= -Math.PI / 2) ang += Math.PI;
      const tw = drawSegs(ctx, openingSegs(o), cx, cy, ang, opts.selected === o);
      hits.push({ obj: o, cx, cy, ang, hw: tw / 2 + 12, hh: 18 });
    }
    for (const c of columns) {
      const segs = [num(c.w, c.unc.w, COLUMN.w), { text: '×', color: BLACK }, num(c.h, c.unc.h, COLUMN.h)];
      segs.forEach((s) => { if (s.color === BLUE) s.color = BLACK; });
      const cx = c.x * view.scale + view.ox;
      const cy = (c.y + CH(c) / 2) * view.scale + view.oy + 14;
      const tw = drawSegs(ctx, segs, cx, cy, 0, opts.selected === c);
      hits.push({ obj: c, cx, cy, ang: 0, hw: tw / 2 + 12, hh: 18 });
    }
    ctx.restore();
    return hits;
  }

  // ---------- Chạm chọn ----------
  // Chạm gần tường: trả về {wall, pos} (pos: vị trí dọc đường tim tính từ đầu a)
  function nearestWall(walls, p, maxDist) {
    let best = null;
    for (const w of walls) {
      const d = Walls.dir(w), L = Walls.len(w);
      const t = (p.x - w.a.x) * d.x + (p.y - w.a.y) * d.y;
      if (t < 0 || t > L) continue;
      const dist = Math.abs((p.x - w.a.x) * -d.y + (p.y - w.a.y) * d.x);
      if (dist <= w.thickness / 2 + maxDist && (!best || dist < best.dist)) best = { wall: w, pos: t, dist };
    }
    return best;
  }

  function openingAt(all, openings, wall, pos) {
    return openings.find((o) => {
      if (o.wall !== wall.id) return false;
      const c = centerPos(all, o, wall);
      return Math.abs(pos - c) <= W(o) / 2;
    }) || null;
  }

  function columnAt(columns, p, pad) {
    return columns.find((c) => Math.abs(p.x - c.x) <= CW(c) / 2 + pad && Math.abs(p.y - c.y) <= CH(c) / 2 + pad) || null;
  }

  return {
    KINDS, COLUMN, create, createColumn, centerPos, W, H, SILL,
    drawOpenings, drawColumns, drawLabels, nearestWall, openingAt, columnAt,
  };
})();
