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

  const cross = (u, v) => u.x * v.y - u.y * v.x;
  const left = (u) => ({ x: -u.y, y: u.x });
  const add = (p, u, k) => ({ x: p.x + u.x * k, y: p.y + u.y * k });

  // Giao điểm 2 đường thẳng (p, hướng u) và (q, hướng v)
  function intersect(p, u, q, v) {
    const den = cross(u, v);
    if (Math.abs(den) < 1e-9) return null;
    const t = cross({ x: q.x - p.x, y: q.y - p.y }, v) / den;
    return add(p, u, t);
  }

  // Các tường khác nối vào điểm p, kèm hướng đi từ p vào trong tường đó
  function joined(walls, w, p) {
    const res = [];
    for (const o of walls) {
      if (o === w) continue;
      if (same(o.a, p)) res.push({ o, e: dir(o) });
      else if (same(o.b, p)) { const e = dir(o); res.push({ o, e: { x: -e.x, y: -e.y } }); }
    }
    return res;
  }

  /*
   * Hình dạng 1 đầu tường:
   *   plus / minus: 2 góc ở phía +n và -n (n = pháp tuyến bên trái hướng a->b)
   *   inner / outer: các góc đó lùi vào trong tường bao nhiêu mm (để tính lọt lòng, phủ bì)
   * - Nối với đúng 1 tường xiên góc bất kỳ: cắt vát theo đường phân giác (góc kín, kể cả góc xéo)
   * - Nối với nhiều tường (chữ T, chữ thập): kéo dài thêm nửa bề dày tường cắt ngang
   * - Không nối, hoặc nối thẳng hàng: cắt vuông
   */
  function endShape(walls, w, end) {
    const P = w[end];
    const d = dir(w), n = left(d), h = w.thickness / 2;
    const dAway = end === 'a' ? d : { x: -d.x, y: -d.y };   // hướng từ đầu này đi vào tường
    const nl = left(dAway);
    const sign = end === 'a' ? 1 : -1;                         // nl = sign * n
    const others = joined(walls, w, P).filter((j) => Math.abs(cross(dAway, j.e)) > 0.02);

    if (others.length === 1) {
      const { o, e } = others[0];
      const ho = o.thickness / 2;
      const X1 = intersect(add(P, nl, h), dAway, add(P, left(e), -ho), e);   // phía bên trái của dAway
      const X2 = intersect(add(P, nl, -h), dAway, add(P, left(e), ho), e);   // phía bên phải của dAway
      if (X1 && X2) {
        const t1 = (X1.x - P.x) * dAway.x + (X1.y - P.y) * dAway.y;
        const t2 = (X2.x - P.x) * dAway.x + (X2.y - P.y) * dAway.y;
        const lim = 4 * Math.max(h, ho);                         // góc quá nhọn thì không vát
        if (Math.abs(t1) <= lim && Math.abs(t2) <= lim) {
          return {
            plus: sign > 0 ? X1 : X2,
            minus: sign > 0 ? X2 : X1,
            inner: Math.max(t1, t2),
            outer: Math.min(t1, t2),
          };
        }
      }
    }
    let ext = 0;
    for (const j of others) ext = Math.max(ext, j.o.thickness / 2);
    const C = add(P, dAway, -ext);
    return { plus: add(C, n, h), minus: add(C, n, -h), inner: ext, outer: -ext };
  }

  // Lọt lòng: giữa 2 mặt trong ; phủ bì: giữa 2 mặt ngoài
  function clearLength(walls, w) {
    return len(w) - endShape(walls, w, 'a').inner - endShape(walls, w, 'b').inner;
  }
  function overallLength(walls, w) {
    return len(w) - endShape(walls, w, 'a').outer - endShape(walls, w, 'b').outer;
  }

  // 4 góc của tường
  function outline(walls, w) {
    const A = endShape(walls, w, 'a'), B = endShape(walls, w, 'b');
    return [A.plus, B.plus, B.minus, A.minus];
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
    return ctx.createPattern(hatchTile, 'repeat');
  }

  // Xoay nét gạch theo hướng tường: tường nào cũng gạch xiên 45° so với chính nó
  function orientHatch(pat, view, w) {
    if (!pat.setTransform) return;
    const d = dir(w);
    const deg = Math.atan2(d.y, d.x) * 180 / Math.PI;
    pat.setTransform(new DOMMatrix().translate(view.ox, view.oy).rotate(deg));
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
      if (s.w.kind === 'xay') { orientHatch(pat, view, s.w); ctx.fillStyle = pat; ctx.fill(); }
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

  // Pháp tuyến hướng vào trong phòng (nếu nhận ra được), dùng để đặt chữ số và hướng mở cửa mặc định
  function insideNormal(all, w) {
    const n = left(dir(w)), m = { x: -n.x, y: -n.y };
    const inPlus = rayHits(all, w, n), inMinus = rayHits(all, w, m);
    return inMinus && !inPlus ? m : n;
  }

  // Số đo hiện trên tường đang khớp với hình hay lệch (mm, đã làm tròn để hiển thị)
  function measured(all, w) {
    return w.measure === 'PB' ? overallLength(all, w) : clearLength(all, w);
  }
  function mismatch(all, w) {
    if (w.length == null) return 0;
    const diff = Math.round(measured(all, w) - w.length);
    return Math.abs(diff) >= 1 ? diff : 0;
  }

  /*
   * Chữ số trên tường:
   *   chưa gõ số  -> (3101)            xám, số do app tính
   *   đã gõ, khớp -> 3600 / 3600? / 3600 PB   đỏ
   *   đã gõ, lệch -> 3600  lệch +50    cam, không tự sửa
   * Trả về vị trí các chữ để chạm vào chữ thì chọn tường.
   */
  function drawLabels(ctx, view, walls, opts) {
    opts = opts || {};
    const all = opts.context || walls;
    const hits = [];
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
      const nIn = insideNormal(all, w);
      const off = w.thickness / 2 * view.scale + 13;
      const mx = (w.a.x + w.b.x) / 2 * view.scale + view.ox + nIn.x * off;
      const my = (w.a.y + w.b.y) / 2 * view.scale + view.oy + nIn.y * off;
      const pb = w.measure === 'PB' ? ' PB' : '';
      const v = w.kind === 'nhe' ? 'V  ' : '';
      let text, color;
      if (w.length == null) {
        text = v + '(' + Math.round(measured(all, w)) + ')' + pb;
        color = opts.color || '#8a8a8a';
      } else {
        const diff = mismatch(all, w);
        text = v + w.length + (w.uncertain ? '?' : '') + pb;
        color = '#D3302F';
        if (diff) { text += '  lệch ' + (diff > 0 ? '+' : '') + diff; color = '#E8850C'; }
      }
      if (opts.selected === w) {
        ctx.font = '600 16px -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
      }
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(ang);
      ctx.fillStyle = color;
      ctx.fillText(text, 0, 0);
      const tw = ctx.measureText(text).width;
      ctx.restore();
      ctx.font = '15px -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
      hits.push({ obj: w, cx: mx, cy: my, ang, hw: tw / 2 + 12, hh: 18 });
    }
    ctx.restore();
    return hits;
  }

  // ---------- Gõ số: tường tự dài đúng số đo ----------
  /*
   * Giữ cố định 1 đầu (keep = 'a' đầu vẽ trước, 'b' đầu vẽ sau), dời đầu kia dọc theo tường.
   * Phần nối phía đầu bị dời đi theo kiểu "kéo giãn":
   *   - tường song song với hướng dời: chỉ dời đầu nối, tường đó dài / ngắn ra
   *   - tường khác: dời nguyên cả tường, rồi xét tiếp các tường nối ở đầu kia của nó
   * Không sửa số đã gõ của tường nào: tường nào bị lệch so với số đã gõ thì hiện cam.
   * Trả về danh sách điểm đã dời {from, to} để cập nhật các điểm đang vẽ dở.
   */
  function stretch(all, w, movingEnd, delta, moves) {
    const L = Math.hypot(delta.x, delta.y);
    if (L < 1e-9) return;
    const dd = { x: delta.x / L, y: delta.y / L };
    const movedEnds = new Set([w.id + (movingEnd === 'a' ? 'b' : 'a')]);   // đầu giữ cố định
    const translated = new Set([w.id]);
    const moveEnd = (o, end) => {
      const key = o.id + end;
      if (movedEnds.has(key)) return;
      movedEnds.add(key);
      const from = { x: o[end].x, y: o[end].y };
      o[end].x += delta.x; o[end].y += delta.y;
      moves.push({ from, to: { x: o[end].x, y: o[end].y } });
    };
    const queue = [{ x: w[movingEnd].x, y: w[movingEnd].y }];
    const done = [];
    while (queue.length) {
      const P = queue.shift();
      if (done.some((q) => same(q, P))) continue;
      done.push(P);
      const hits = [];
      for (const o of all) for (const end of ['a', 'b']) {
        if (same(o[end], P) && !movedEnds.has(o.id + end)) hits.push([o, end]);
      }
      for (const [o, end] of hits) {
        if (o === w || translated.has(o.id)) { moveEnd(o, end); continue; }
        if (Math.abs(cross(dir(o), dd)) < 0.02) { moveEnd(o, end); continue; }
        const other = end === 'a' ? 'b' : 'a';
        if (!movedEnds.has(o.id + other)) { queue.push({ x: o[other].x, y: o[other].y }); moveEnd(o, other); }
        moveEnd(o, end);
        translated.add(o.id);
      }
    }
  }

  function applyLength(all, w, keep) {
    const moves = [];
    if (w.length == null || !(w.length > 0)) return { ok: true, moves };
    const movingEnd = keep === 'b' ? 'a' : 'b';
    for (let i = 0; i < 6; i++) {          // lặp vài lần cho góc xéo (vát góc thay đổi khi dời)
      const diff = w.length - measured(all, w);
      if (Math.abs(diff) < 0.01) break;
      const d = dir(w);
      if (len(w) + diff <= 1) return { ok: false, moves };
      const s = movingEnd === 'b' ? 1 : -1;
      stretch(all, w, movingEnd, { x: d.x * diff * s, y: d.y * diff * s }, moves);
    }
    return { ok: true, moves };
  }

  // Viền xanh quanh tường đang chọn
  function drawSelected(ctx, view, all, w) {
    ctx.save();
    ctx.strokeStyle = '#2F7DE1';
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.8;
    polyPath(ctx, view, outline(all, w));
    ctx.stroke();
    ctx.restore();
  }

  return {
    create, same, len, dir, left, insideNormal, polyPath, outline, clearLength, overallLength, measured, endShape, mismatch, applyLength,
    endpoints, drawAll, drawLabels, drawSelected,
  };
})();
