// 追蹤核心：地板背景相減 → 顏色＋位置分車 → 估計車身方向 → 判定接觸
// 車 0 = 白車，車 1 = 綠車。所有座標都是縮小後的分析畫面像素。
class Tracker {
  constructor(w, h) {
    this.w = w; this.h = h; const n = this.n = w * h;
    this.bg = new Float32Array(n * 3); this.bgN = 0;
    this.fg = new Uint8Array(n); this.tmp = new Uint8Array(n); this.lab = new Uint8Array(n);
    this.bin = new Uint16Array(n); this.seen = new Uint8Array(n); this.stack = new Int32Array(n);
    this.gain = [1, 1, 1]; this.cars = [null, null]; this.hist = [null, null];
    this.sens = 1; this.radius = 2; this.fgRatio = 0;
  }
  resetFloor() { this.bg.fill(0); this.bgN = 0; this.cars = [null, null]; this.gain = [1, 1, 1]; this.lab.fill(0); this.fg.fill(0); }
  addFloor(d) {
    const b = this.bg, k = this.bgN++;
    for (let i = 0, p = 0; i < this.n; i++, p += 4) for (let c = 0; c < 3; c++) b[i * 3 + c] = (b[i * 3 + c] * k + d[p + c]) / (k + 1);
  }
  // 多張畫面取中位數，車子有在移動時就能自動還原空地板（錄影檔用）
  floorFromFrames(fr) {
    this.resetFloor(); const m = fr.length, a = new Uint8Array(m);
    for (let i = 0; i < this.n; i++) for (let c = 0; c < 3; c++) {
      for (let k = 0; k < m; k++) a[k] = fr[k][i * 4 + c];
      a.sort(); this.bg[i * 3 + c] = a[m >> 1];
    }
    this.bgN = m;
  }
  segment(d) {
    const { w, h, n, bg, fg, tmp, bin } = this;
    // 相機自動曝光／白平衡會變，用地板像素估計整體增益
    const r = [[], [], []];
    for (let i = 7; i < n; i += 37) if (!fg[i]) for (let c = 0; c < 3; c++) { const b = bg[i * 3 + c]; if (b > 12 && d[i * 4 + c] < 252) r[c].push(d[i * 4 + c] / b); }
    for (let c = 0; c < 3; c++) if (r[c].length > 60) { r[c].sort((x, y) => x - y); const g = r[c][r[c].length >> 1]; this.gain[c] += .5 * (Math.min(2.5, Math.max(.4, g)) - this.gain[c]); }
    const [g0, g1, g2] = this.gain, ct = .13 / this.sens, hi = 1 + .24 / this.sens, lo = 1 - .45 / this.sens;
    let cnt = 0;
    for (let i = 0; i < n; i++) {
      const R = d[i * 4] / g0, G = d[i * 4 + 1] / g1, B = d[i * 4 + 2] / g2, y = R + G + B + 6;
      const R0 = bg[i * 3], G0 = bg[i * 3 + 1], B0 = bg[i * 3 + 2], y0 = R0 + G0 + B0 + 6, q = y / y0;
      const cr = R / y, cb = B / y, dc = (Math.abs(cr - R0 / y0) + Math.abs(cb - B0 / y0) + Math.abs(G / y - G0 / y0)) * 1.5;
      // 亮度略降、顏色不變 = 影子，不算車
      tmp[i] = q < lo || q > hi || (dc > ct && y > 90) ? 1 : 0;
      const a = Math.max(0, Math.min(11, (cr - .2) * 40 | 0)), b = Math.max(0, Math.min(11, (cb - .1) * 34 | 0));
      bin[i] = (Math.min(3, y / 170 | 0)) * 144 + a * 12 + b;
    }
    fg.fill(0);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x, s = tmp[i - w - 1] + tmp[i - w] + tmp[i - w + 1] + tmp[i - 1] + tmp[i] + tmp[i + 1] + tmp[i + w - 1] + tmp[i + w] + tmp[i + w + 1];
      if (s >= 5) { fg[i] = 1; cnt++; }
    }
    this.fgRatio = cnt / n;
  }
  adapt(d) { // 地板慢慢跟著光線更新
    const { n, bg, fg, lab, gain } = this, ok = this.cars.every(c => c && !c.lost);
    for (let i = 0; i < n; i++) {
      const k = !fg[i] ? .02 : ok && !lab[i] ? .004 : 0;
      if (k) for (let c = 0; c < 3; c++) bg[i * 3 + c] += k * (d[i * 4 + c] / gain[c] - bg[i * 3 + c]);
    }
  }
  components(skip) {
    const { w, n, fg, lab, seen, stack } = this, out = []; seen.fill(0);
    for (let s = 0; s < n; s++) {
      if (!fg[s] || seen[s] || (skip && lab[s] === skip)) continue;
      let top = 0; const px = []; stack[top++] = s; seen[s] = 1;
      while (top) { const i = stack[--top]; px.push(i); for (const j of [i - 1, i + 1, i - w, i + w]) if (j >= 0 && j < n && fg[j] && !seen[j] && !(skip && lab[j] === skip)) { seen[j] = 1; stack[top++] = j; } }
      if (px.length > n * .002) out.push(px);
    }
    return out.sort((a, b) => b.length - a.length);
  }
  fit(px, prev) {
    const w = this.w, m = px.length; let sx = 0, sy = 0, xx = 0, yy = 0, xy = 0;
    for (const i of px) { sx += i % w; sy += i / w | 0; } sx /= m; sy /= m;
    for (const i of px) { const x = i % w - sx, y = (i / w | 0) - sy; xx += x * x; yy += y * y; xy += x * y; }
    let a = .5 * Math.atan2(2 * xy, xx - yy); const D = Math.hypot(xx - yy, 2 * xy), el = Math.sqrt((xx + yy + D) / Math.max(1, xx + yy - D));
    if (prev != null) { if (Math.cos(a - prev) < 0) a += Math.PI; if (el < 1.25) a = prev; }
    const c = Math.cos(a), s = Math.sin(a), U = new Uint16Array(801), V = new Uint16Array(801);
    for (const i of px) { const x = i % w - sx, y = (i / w | 0) - sy; U[Math.max(0, Math.min(800, Math.round(x * c + y * s) + 400))]++; V[Math.max(0, Math.min(800, Math.round(-x * s + y * c) + 400))]++; }
    const lim = H => { let k = 0, lo = 0, hi = 800; while ((k += H[lo]) < m * .012) lo++; k = 0; while ((k += H[hi]) < m * .012) hi--; return [lo - 400, hi - 400]; };
    const [u0, u1] = lim(U), [v0, v1] = lim(V), u = (u0 + u1) / 2, v = (v0 + v1) / 2;
    return { x: sx + u * c - v * s, y: sy + u * s + v * c, a, hl: (u1 - u0 + 1) / 2, hw: (v1 - v0 + 1) / 2, el, m, u0, u1 };
  }
  learn(k, px) {
    const H = new Float32Array(576);
    for (const i of px) { const b = this.bin[i], q = b % 144, x = q % 12, y = q / 12 | 0, l = b - q; for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) if (x + dx >= 0 && x + dx < 12 && y + dy >= 0 && y + dy < 12) H[l + (y + dy) * 12 + x + dx] += dx || dy ? .07 : .44; }
    for (let i = 0; i < 576; i++) H[i] = H[i] / px.length + .0008;
    this.hist[k] = H;
  }
  greenness(px, d) { let s = 0, t = 1; for (const i of px) { const R = d[i * 4] / this.gain[0], G = d[i * 4 + 1] / this.gain[1], B = d[i * 4 + 2] / this.gain[2]; s += G - (R + B) / 2; t += G; } return s / t; }
  profile(px, p, d) { // 沿車身 12 格的明暗與顏色，用來分辨車頭車尾
    const s = new Float32Array(24), k = new Float32Array(12), c = Math.cos(p.a), q = Math.sin(p.a);
    for (const i of px) { const u = ((i % this.w - p.x) * c + ((i / this.w | 0) - p.y) * q) / p.hl, b = Math.max(0, Math.min(11, (u + 1) * 6 | 0)); const G = d[i * 4 + 1] / this.gain[1]; s[b] += G; s[b + 12] += d[i * 4 + 2] / this.gain[2] - G; k[b]++; }
    for (let b = 0; b < 12; b++) { s[b] /= k[b] || 1; s[b + 12] /= k[b] || 1; } return s;
  }
  // 比賽前：找出兩台車並分辨白、綠
  detect(d, t) {
    this.segment(d); this.lab.fill(0);
    const cs = this.components().filter(p => p.length < this.n * .3).slice(0, 2);
    if (cs.length < 2 || cs[1].length < cs[0].length * .25) { this.cars = [null, null].map((_, k) => this.cars[k] && t - this.cars[k].t < 400 ? this.cars[k] : null); return false; }
    if (this.greenness(cs[0], d) > this.greenness(cs[1], d)) cs.reverse();
    cs.forEach((px, k) => {
      const o = this.cars[k], p = this.fit(px, o ? o.a : null), near = o && Math.hypot(o.x - p.x, o.y - p.y) < p.hl * 1.5;
      this.cars[k] = { ...p, t, L: p.hl, B: p.hw, M: p.m, headSet: !!(near && o.headSet), lost: 0, L0: p.hl, B0: p.hw, vx: 0, vy: 0, log: [], since: null, still: t, amb: 0, prof: this.profile(px, p, d) };
      for (const i of px) this.lab[i] = k + 1; this.learn(k, px);
    });
    return true;
  }
  setHead(k, x, y) { const c = this.cars[k]; if (!c) return; if ((x - c.x) * Math.cos(c.a) + (y - c.y) * Math.sin(c.a) < 0) this.flip(c); c.headSet = true; c.amb = 0; }
  flip(c) { c.a += Math.PI; const p = c.prof, q = new Float32Array(24); for (let i = 0; i < 12; i++) { q[i] = p[11 - i]; q[i + 12] = p[23 - i]; } c.prof = q; }
  track(d, t) {
    this.segment(d);
    const { w, h, fg, lab, bin, cars, hist } = this, dt = Math.min(.2, (t - (this.last || t)) / 1000); this.last = t;
    lab.fill(0);
    const pr = cars.map(c => ({ x: c.x + c.vx * dt, y: c.y + c.vy * dt, c: Math.cos(c.a), s: Math.sin(c.a), g: c.lost > 6 ? -1 : c.L * .35 + Math.hypot(c.vx, c.vy) * dt * .6 + c.lost * c.L * .1 }));
    let touching = null;
    for (let it = 0; it < 2; it++) {
      const px = [[], []], out = [0, 0];
      let x0 = w, x1 = 0, y0 = h, y1 = 0;
      pr.forEach((p, k) => { if (p.g < 0) return; const R = cars[k].L + cars[k].B + p.g; x0 = Math.min(x0, p.x - R); x1 = Math.max(x1, p.x + R); y0 = Math.min(y0, p.y - R); y1 = Math.max(y1, p.y + R); });
      x0 = Math.max(0, x0 | 0); y0 = Math.max(0, y0 | 0); x1 = Math.min(w - 1, x1 | 0); y1 = Math.min(h - 1, y1 | 0);
      if (it) lab.fill(0);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const i = y * w + x; if (!fg[i]) continue;
        for (let k = 0; k < 2; k++) { const p = pr[k], X = x - p.x, Y = y - p.y; out[k] = p.g < 0 ? 1e9 : Math.max(0, Math.abs(X * p.c + Y * p.s) - cars[k].L, Math.abs(-X * p.s + Y * p.c) - cars[k].B); }
        const in0 = out[0] <= pr[0].g, in1 = out[1] <= pr[1].g; if (!in0 && !in1) continue;
        const p0 = hist[0][bin[i]], p1 = hist[1][bin[i]];
        let k; if (in0 && in1) { const col = Math.max(-2.2, Math.min(2.2, Math.log(p0 / p1))); k = out[0] / (cars[0].L * .15) - col <= out[1] / (cars[1].L * .15) ? 0 : 1; } else { k = in0 ? 0 : 1; if (out[k] > cars[k].L * .06 && (k ? p0 / p1 : p1 / p0) > 3) continue; }
        // 不像這台車的顏色、又落在車身外（手、腳）就忽略
        if (out[k] > cars[k].L * .12 && hist[k][bin[i]] < .0015) continue;
        lab[i] = k + 1; px[k].push(i);
      }
      this.px = px;
      for (let k = 0; k < 2; k++) if (pr[k].g >= 0 && px[k].length > cars[k].M * .25) { const f = this.fit(px[k], cars[k].a); Object.assign(pr[k], { x: f.x, y: f.y, c: Math.cos(f.a), s: Math.sin(f.a), f }); } else pr[k].f = null;
    }
    const near = Math.hypot(cars[0].x - cars[1].x, cars[0].y - cars[1].y) < (cars[0].L + cars[1].L) * 1.15;
    for (let k = 0; k < 2; k++) {
      const c = cars[k]; let f = pr[k].f;
      if (!f && ++c.lost > 6) { f = this.reacquire(k, d); if (f) { c.amb = 12; c.vote = 0; c.log = []; c.x = f.x; c.y = f.y; } }
      if (!f) { c.vx *= .6; c.vy *= .6; continue; }
      const again = c.lost > 6; c.lost = 0;
      // 貼在一起時車身可能被擋，尺寸不更新，並以車頭端對齊
      if (near && f.hl < c.L * .85) { f.x = c.x + (f.x - c.x) * .7; f.y = c.y + (f.y - c.y) * .7; }
      if (dt > 0 && !again) { c.vx += .5 * ((f.x - c.x) / dt - c.vx); c.vy += .5 * ((f.y - c.y) / dt - c.vy); }
      c.x = f.x; c.y = f.y; c.a = f.a;
      if (!near) { const r = again ? .4 : .08; const lim = (v, z) => Math.max(z * .5, Math.min(z * 1.8, v)); c.L += r * (lim(Math.min(f.hl, c.L * 1.3), c.L0) - c.L); c.B += r * (lim(Math.min(f.hw, c.B * 1.3), c.B0) - c.B); c.M += r * (f.m - c.M); }
      const pf = this.profile(this.px[k], { ...c, hl: f.hl }, d);
      if (c.amb > 0) { // 追丟後找回來，用外觀重新確認車頭
        let e = 0; for (let i = 0; i < 24; i++) { const j = i < 12 ? 11 - i : 35 - i; e += (pf[i] - c.prof[j]) ** 2 - (pf[i] - c.prof[i]) ** 2; }
        c.vote += e; if (!--c.amb && c.vote < 0) { c.a += Math.PI; }
      } else if (!near) for (let i = 0; i < 24; i++) c.prof[i] += .02 * (pf[i] - c.prof[i]);
      this.motion(c, t);
    }
    if (cars.every(c => !c.lost)) touching = this.contact();
    this.adapt(d);
    return touching;
  }
  motion(c, t) {
    c.log.push({ t, x: c.x, y: c.y }); while (c.log.length > 2 && t - c.log[0].t > 220) c.log.shift();
    const o = c.log[0], s = t - o.t > 60 ? Math.hypot(c.x - o.x, c.y - o.y) / (t - o.t) * 1000 / (2 * c.L) : 0;
    c.speed = s; // 單位：每秒幾個車身長
    if (s > .3) { c.still = null; if (c.since == null) c.since = o.t; } else if (s < .18) { c.still ??= t; if (t - c.still > 180) c.since = null; }
  }
  reacquire(k, d) {
    let best = null, bs = .15;
    for (const px of this.components(2 - k)) {
      const c = this.cars[k]; if (px.length < c.M * .4 || px.length > c.M * 1.7) continue;
      let s = 0; for (const i of px) s += Math.max(-3, Math.min(3, Math.log(this.hist[k][this.bin[i]] / this.hist[1 - k][this.bin[i]]))); s /= px.length;
      if (s > bs) { bs = s; best = px; }
    }
    if (!best) return null; for (const i of best) this.lab[i] = k + 1; this.px[k] = best; return this.fit(best, this.cars[k].a);
  }
  local(c, x, y) { const X = x - c.x, Y = y - c.y, a = Math.cos(c.a), b = Math.sin(c.a); return { u: (X * a + Y * b) / c.L, v: (-X * b + Y * a) / c.B }; }
  contact() {
    const { w, h, lab, cars: [A, B] } = this;
    if (Math.hypot(A.x - B.x, A.y - B.y) > (A.L + B.L) * 1.4) return { hit: false, near: false, D: 9 };
    const R = this.radius, far = Math.round(R + 3 + Math.min(12, A.L * .28)), pts = []; let sx = 0, sy = 0, m = 0, gap = 99;
    const off = (c, x, y) => { const p = this.local(c, x, y); return Math.max(Math.abs(p.u) * c.L - c.L, Math.abs(p.v) * c.B - c.B); };
    // 交界處的零星錯分像素不算：周圍至少要有 5 格同一台車
    const solid = (x, y, l) => { if (x < 1 || y < 1 || x > w - 2 || y > h - 2) return true; let n = 0; for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) if (lab[(y + b) * w + x + a] === l) n++; return n >= 5; };
    for (const i of this.px[0]) {
      const x = i % w, y = i / w | 0; if (off(B, x, y) > far + 3 || !solid(x, y, 1)) continue;
      let g = 99, gx = 0, gy = 0;
      for (let dy = -far; dy <= far; dy++) for (let dx = -far; dx <= far; dx++) { const X = x + dx, Y = y + dy, e = Math.max(Math.abs(dx), Math.abs(dy)); if (e < g && X >= 0 && Y >= 0 && X < w && Y < h && lab[Y * w + X] === 2 && off(A, X, Y) <= far + 3 && solid(X, Y, 2)) { g = e; gx = X; gy = Y; } }
      if (g <= far) { pts.push([g, (x + gx) / 2, (y + gy) / 2]); gap = Math.min(gap, g); }
      if (g <= R) { sx += (x + gx) / 2; sy += (y + gy) / 2; m++; }
    }
    const D = Math.hypot(A.x - B.x, A.y - B.y) / (A.L + B.L);
    let nx = 0, ny = 0, near = 0; for (const q of pts) if (q[0] <= gap + 1) { nx += q[1]; ny += q[2]; near++; }
    if (m < 2) { const x = nx / near, y = ny / near; return near > 1 ? { hit: false, near: gap <= R + 3, gap, R, S: A.L + B.L, D, x, y, p: [this.local(A, x, y), this.local(B, x, y)] } : { hit: false, near: false, D }; }
    const x = sx / m, y = sy / m; return { hit: true, near: true, D, x, y, p: [this.local(A, x, y), this.local(B, x, y)] };
  }
}

// 裁判：把每次接觸變成 0 或 1 分
class Referee {
  constructor() { this.zone = .66; this.reset(); }
  reset() { this.c = null; this.sep = 0; this.hist = []; this.ds = []; this.nearP = null; }
  // 回傳 {who:0|1|null, headOn, x, y} 或 null
  update(tr, touch, t) {
    const snap = { t, m: tr.cars.map(c => ({ since: c.since, speed: c.speed || 0 })) };
    this.hist.push(snap); while (t - this.hist[0].t > 600) this.hist.shift();
    if (!touch) return null;
    let res = null;
    // 彈開太快、鏡頭沒拍到貼合的那一格：貼近時距離由快速縮短突然變成不再縮短，也算撞到
    const ds = this.ds; ds.push({ t, D: touch.D }); while (t - ds[0].t > 260) ds.shift();
    if (touch.p && !touch.hit && (!this.nearP || t - this.nearP.t > 75 || touch.gap <= this.nearP.gap)) this.nearP = { ...touch, t };
    if (!this.c && this.nearP && t - this.nearP.t < 75 && ds.length > 3) {
      const now = ds.at(-1), a = ds.findLast(q => t - q.t >= 30) || ds[0], b = ds.findLast(q => a.t - q.t >= 60) || ds[0];
      if (a.t > b.t && b.D < 5) { const v0 = (a.D - b.D) / (a.t - b.t) * 1000, v1 = (now.D - a.D) / (now.t - a.t) * 1000; const step = -v0 * (now.t - ds.at(-2).t) / 1000 * this.nearP.S; if (v0 < -.5 && v1 > v0 * .1 && this.nearP.gap <= this.nearP.R + 1 + step * 1.1) touch = { ...this.nearP, hit: true, sure: true }; }
    }
    if (touch.hit) {
      this.sep = 0;
      if (!this.c) { const b = this.hist.filter(q => q.t <= t - 30); this.c = { n: 0, u: [0, 0], v: [0, 0], dot: Math.cos(tr.cars[0].a - tr.cars[1].a), x: 0, y: 0, pre: b.at(-1) || snap, win: b.slice(-8) }; }
      const c = this.c; if (!c.done) { c.n++; c.x = touch.x; c.y = touch.y; touch.p.forEach((p, k) => { c.u[k] += p.u; c.v[k] += Math.abs(p.v); }); if (c.n >= 3 || touch.sure) res = this.judge(); }
    } else if (this.c) {
      if (!this.c.done && this.c.n >= 1) res = this.judge();
      if (touch.near) this.sep = 0; else { this.sep ||= t; if (t - this.sep > 300 || !this.c.done) { if (this.c.done) for (const k of tr.cars) if (k.since != null) k.since = this.sep; this.c = null; this.sep = 0; } }
    }
    return res;
  }
  // 接觸點在車身前段才算車頭；兩台都在前段時，朝向相對 = 對撞，否則撞到對方側面的那台算車頭
  static heads(u, v, dot, zone = .72) {
    const h = u.map(q => q > zone);
    if (h[0] && h[1] && dot > -.5) { const d = (u[0] - v[0]) - (u[1] - v[1]); if (Math.abs(d) > .15) h[d > 0 ? 1 : 0] = false; }
    return h;
  }
  judge() {
    const c = this.c; c.done = true;
    const head = Referee.heads(c.u.map(q => q / c.n), c.v.map(q => q / c.n), c.dot, this.zone);
    const r = { x: c.x, y: c.y, u: c.u.map(q => q / c.n), v: c.v.map(q => q / c.n), headOn: head[0] && head[1], who: null };
    if (r.headOn) { // 兩個車頭相撞：先開始移動的一方得分；幾乎同時就看誰快
      const [a, b] = c.pre.m, sp = k => Math.max(0, ...c.win.map(q => q.m[k].speed));
      if (a.since != null && b.since != null) r.who = Math.abs(a.since - b.since) > 100 ? (a.since < b.since ? 0 : 1) : (sp(0) >= sp(1) ? 0 : 1);
      else if (a.since != null || b.since != null) r.who = a.since != null ? 0 : 1; else r.who = sp(0) >= sp(1) ? 0 : 1;
    } else if (head[0]) r.who = 0; else if (head[1]) r.who = 1;
    return r;
  }
}
