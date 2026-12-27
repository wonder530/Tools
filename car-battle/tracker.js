// 追蹤核心：把開場畫面當地圖 → 會動、跟地圖不同的東西就是車 → 現場學它的顏色逐格跟車 → 判定接觸
// 不需要空地板照片，也不限車子顏色。還沒動的車，先猜「地板上、不是地板色」的東西；猜錯會被真正會動的車取代。
// 所有座標都是縮小後的分析畫面像素。
const BINS = 16 * 16 * 5;
class Tracker {
  constructor(w, h) {
    this.w = w; this.h = h; const n = this.n = w * h;
    this.fg = new Uint8Array(n); this.lum = new Uint16Array(n); this.core = new Uint8Array(n); this.left = new Uint8Array(n); this.top = null; this.tmp = new Uint8Array(n); this.lab = new Uint8Array(n); this.kind = new Uint8Array(n);
    this.bin = new Uint16Array(n); this.seen = new Uint8Array(n); this.stack = new Int32Array(n);
    this.bg = new Float32Array(n * 3); this.age = new Uint8Array(n); this.diff = new Uint8Array(n); this.mov = new Uint8Array(n); this.old = []; this.gain = [1, 1, 1]; this.sh = [0, 0]; this.cand = null; this.floor = null; this.fh = new Float32Array(BINS); this.sens = 1; this.radius = 2; this.f = 0; this.least = Math.max(45, n * .0004); /* 廣角時車子很小 */ this.px = [[], []];
    this.reset();
  }
  reset() { this.cars = [0, 1].map(() => ({ x: 0, y: 0, a: 0, L: 1, B: 1, M: 1, vx: 0, vy: 0, lost: 99, on: false, moved: false, name: null, since: null, still: 0, speed: 0, log: [], run: 0, dir: 0, trust: 0 })); this.hist = [null, null]; this.first = [null, null]; this.lab.fill(0); this.last = 0; this.cand = null; this.mapN = 0; this.old = []; this.known = false; this.view = null; this.low = 0; this.apart = false; this.locked = false; this.twin = null; this.wide = 0; }
  // 每格先分類像素：1 很像地板、2 大致像地板（反光）、0 其他
  classify(d) {
    const { w, h, n, bin, kind, lab } = this, R = [], B = [], Y = [];
    for (let i = (h * .4 | 0) * w + 5; i < n; i += 23) if (!lab[i]) { const y = d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2] + 3; if (y > 90 && y < 750) { R.push(d[i * 4] / y); B.push(d[i * 4 + 2] / y); Y.push(y); } }
    if (R.length > 50) { const m = a => a.sort((x, y) => x - y)[a.length >> 1], q = [m(R), m(B), m(Y)]; this.floor = this.floor ? this.floor.map((v, i) => v + .15 * (q[i] - v)) : q; }
    const [fr, fb, fy] = this.floor || [.35, .3, 450], k = 1 / this.sens, H = this.f++ % 3 ? null : new Float32Array(BINS); let m = 0;
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const y = d[p] + d[p + 1] + d[p + 2] + 3, r = d[p] / y - fr, b = d[p + 2] / y - fb, l = y / fy; this.lum[i] = y;
      kind[i] = l > .5 && l < 1.75 && Math.abs(r) + Math.abs(b) + 2 * Math.abs(r + b) < .13 * k ? (Math.abs(r) + Math.abs(b) < .06 ? 1 : 2) : 0;
      const a = Math.max(0, Math.min(15, (r + .11) * 85 | 0)), c = Math.max(0, Math.min(15, (b + .09) * 80 | 0));
      bin[i] = (l < .35 ? 0 : l < .62 ? 1 : l < .92 ? 2 : l < 1.25 ? 3 : 4) * 256 + a * 16 + c;
      if (H && i > n * .4 && !lab[i] && (kind[i] || !(i % 5))) { H[bin[i]]++; m++; }
    }
    if (H && m > 200) { const S = this.smooth(H, m), t = this.f < 5 ? 1 : .15; for (let i = 0; i < BINS; i++) this.fh[i] += t * (S[i] - this.fh[i]); }
  }
  // 每一直排的地板延伸到多高（用地圖算，反光也算地板）；只有「輪子踩在地板上」的東西才可能是車
  edge() {
    const { w, h, bg } = this, [fr, fb, fy] = this.floor, T = new Int16Array(w);
    const wood = (r, b, l) => l > .45 && l < 1.8 && Math.abs(r) + Math.abs(b) + 2 * Math.abs(r + b) < .13;
    const ok = (i, strict) => { const R = bg[i * 3], B = bg[i * 3 + 2], y = R + bg[i * 3 + 1] + B + 3, r = R / y - fr, b = B / y - fb, l = y / fy; return wood(r, b, l) && (!strict || Math.abs(r) + Math.abs(b) < .06) || !strict && l > 1.1 && r < .03 && r > .3 - fr && b > -.03 && b < .37 - fb; };
    for (let x = 0; x < w; x++) { let top = h - 1, gap = 0, run = 0; for (let y = h - 1; y >= 0; y--) if (ok(y * w + x)) { if (gap) run++; if (!gap || run >= gap * 1.5 + 2) { top = y; gap = run = 0; } } else { gap++; if (gap > h * .14) break; } T[x] = top; }
    const O = new Int16Array(w), q = Math.max(3, w * .015 | 0); for (let x = 0; x < w; x++) O[x] = Array.from(T.slice(Math.max(0, x - q), x + q + 1)).sort((a, b) => a - b)[q] ?? T[x];
    // 整排大多是地板的最高位置：還沒動的東西只在這以下猜
    let y = h - 1, bad = 0; this.row = 0; for (; y > 0; y -= 2) { let k = 0; for (let x = 1; x < w; x += 2) if (ok(y * w + x, true)) k++; if (k < w * .26) { if (++bad > h * .06) { this.row = y + 2 * bad; break; } } else bad = 0; }
    const cap = this.row - h * .12; this.top = this.row > 0 ? O.map(v => Math.max(v, cap)) : O; // 木頭桌面顏色像地板，但不可能比整片地板的盡頭高很多
  }
  // 這塊東西的底部是不是踩在地板上
  onFloor(px) {
    const { w, top } = this, lo = new Map(); if (!top) return false; let by = 0, m = 0, k = 0; for (const i of px) { const x = i % w, y = i / w | 0; if (y > (lo.get(x) ?? -1)) lo.set(x, y); by = Math.max(by, y); }
    for (const [x, y] of lo) { m++; if (y >= top[x] - 1) k++; } if (k <= m * .6) return false; let o = 0; for (const i of px) if ((i / w | 0) < top[i % w] - this.h * .12) o++; return o < px.length * .1;
  }
  // 地板反光：整片亮亮的、沒有深色部分；真的車至少有車窗、輪子或陰影
  glare(px) { const fy = this.floor[2]; let g = 0, k = 0; for (const i of px) { const l = this.lum[i] / fy; if (l > 1.1) g++; if (l < .6) k++; } return g > px.length * .55 && k < px.length * .05 || g > px.length * .4 && px.length > this.n * .015; }
  // 只留下連成一塊的主體，散落在遠處的相似顏色不算車
  body(px, L = 0) {
    const { w } = this, z = Math.max(3, Math.min(L * .16, Math.sqrt(px.length) * .11) | 0), W = (w / z | 0) + 3, C = new Map(); for (const i of px) { const q = ((i / w | 0) / z | 0) * W + (i % w) / z + 1 | 0, v = C.get(q); v ? v.push(i) : C.set(q, [i]); }
    const G = []; for (const s of [...C.keys()]) { if (!C.has(s)) continue; const o = [], st = [s]; while (st.length) { const q = st.pop(), v = C.get(q); if (!v) continue; C.delete(q); o.push(v); for (const d of [-W - 1, -W, -W + 1, -1, 1, W - 1, W, W + 1]) st.push(q + d); } G.push(o.flat()); }
    if (G.length < 2) return px; G.sort((a, b) => b.length - a.length);
    const ext = g => { let a = 1e9, b = 0, c = 1e9, d = 0; for (const i of g) { const x = i % w, y = i / w | 0; a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, y); d = Math.max(d, y); } return [a, b, c, d]; };
    const e = ext(G[0]); let keep = G[0]; // 車窗、輪子把車身切開時才合併；隔開的另一塊是別的東西
    for (const g of G.slice(1)) { const q = ext(g), u = [Math.min(e[0], q[0]), Math.max(e[1], q[1]), Math.min(e[2], q[2]), Math.max(e[3], q[3])]; const far = g.length > keep.length * .35 && Math.hypot(e[0] + e[1] - q[0] - q[1], e[2] + e[3] - q[2] - q[3]) / 2 > Math.sqrt(keep.length / 3.14) + Math.sqrt(g.length / 3.14); // 兩塊都不小又隔開：是兩台車
      if (L && !far && Math.hypot(u[1] - u[0], u[3] - u[2]) < L * 2.3) { keep = keep.concat(g); e.splice(0, 4, ...u); } else for (const i of g) this.lab[i] = 0; }
    return keep;
  }
  smooth(H, m) {
    const O = new Float32Array(BINS);
    for (let l = 0; l < 5; l++) for (let a = 0; a < 16; a++) for (let c = 0; c < 16; c++) { const v = H[l * 256 + a * 16 + c]; if (!v) continue; for (let da = -1; da < 2; da++) for (let dc = -1; dc < 2; dc++) { const A = a + da, C = c + dc; if (A >= 0 && A < 16 && C >= 0 && C < 16) O[l * 256 + A * 16 + C] += v / m * (da || dc ? .07 : .44); } }
    return O;
  }
  learn(k, px, rate = 1) {
    const nf = px.filter(i => !this.kind[i] || this.core[i] && this.cars[k].moved); if (nf.length > px.length * .3) px = nf; // 地板色、影子不學進車子裡
    const H = new Float32Array(BINS); for (const i of px) H[this.bin[i]]++;
    const S = this.smooth(H, px.length); if (rate === 1 || !this.hist[k]) { this.hist[k] = S; this.first[k] = S.slice(); } else for (let i = 0; i < BINS; i++) this.hist[k][i] += rate * ((S[i] + this.first[k][i]) / 2 - this.hist[k][i]);
  }
  flood(s, ok, max) {
    const { w, n, seen, stack } = this, px = []; let top = 0; stack[top++] = s; seen[s] = 1;
    while (top) { const i = stack[--top], x = i % w; px.push(i); if (px.length > max) break; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n && !seen[j] && ok(j)) { seen[j] = 1; stack[top++] = j; } }
    return px;
  }
  // 和地圖比較：diff = 跟地圖不同，mov = 跟 0.13 秒前不同（真的在動）
  compare(d, t) {
    const { w, h, n, bg, diff, mov, age, lab, gain, kind, core, left } = this;
    if (!this.mapN) { for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) bg[i * 3 + c] = d[i * 4 + c]; this.mapN = 1; this.top = null; this.gain = [1, 1, 1]; age.fill(0); this.sh = [0, 0]; }
    // 手機輕微晃動：找出整張畫面平移了多少
    const P = []; for (let y = 10; y < h - 10; y += 7) for (let x = 10 + y % 5; x < w - 10; x += 6) { const i = y * w + x; if (!lab[i] && Math.abs(bg[i * 3 + 1] - bg[i * 3 + 4]) + Math.abs(bg[i * 3 + 1] - bg[(i + w) * 3 + 1]) > 24) P.push(i); }
    if (P.length > 40) {
      const cost = (X, Y) => { let s = 0; for (const i of P) s += Math.min(40, Math.abs(d[(i + Y * w + X) * 4 + 1] / gain[1] - bg[i * 3 + 1])); return s; };
      let [X, Y] = this.sh, best = cost(X, Y) * .97; for (let go = 0; go < 6; go++) { let q = null; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const x = X + a, y = Y + b; if (Math.abs(x) > 8 || Math.abs(y) > 8) continue; const c = cost(x, y); if (c < best) { best = c; q = [x, y]; } } if (!q) break; [X, Y] = q; } this.sh = [X, Y];
    }
    const off = this.sh[1] * w + this.sh[0], G = [[], [], []];
    for (let i = 9; i < n; i += 41) { const j = i - off; if (j >= 0 && j < n && !lab[i]) for (let c = 0; c < 3; c++) if (bg[j * 3 + c] > 15 && d[i * 4 + c] < 250) G[c].push(d[i * 4 + c] / bg[j * 3 + c]); }
    for (let c = 0; c < 3; c++) if (G[c].length > 60) { G[c].sort((x, y) => x - y); gain[c] += .5 * (Math.max(.4, Math.min(2.5, G[c][G[c].length >> 1])) - gain[c]); }
    const past = this.old.find(o => t - o.t <= 170) || this.old[0], po = past ? (this.sh[1] - past.sh[1]) * w + this.sh[0] - past.sh[0] : 0, th = 64 / this.sens, hold = this.known && this.cars.some(c => c.lost > 6); // 有車走丟時，停著的東西先不併入地圖，免得把它變成背景
    for (let i = 0; i < n; i++) {
      const R = d[i * 4], Gn = d[i * 4 + 1], B = d[i * 4 + 2], j = i - off, r0 = R / gain[0], g0 = Gn / gain[1], b0 = B / gain[2]; let v = 0;
      if (j > w && j < n - w) { v = 999; for (const q of [j, j - 1, j + 1, j - w, j + w]) { const a = r0 - bg[q * 3], b = g0 - bg[q * 3 + 1], c = b0 - bg[q * 3 + 2], e = .8 * (Math.abs(a) + Math.abs(b) + Math.abs(c) + Math.abs(a - b) + Math.abs(c - b)); // 色差加重，淺綠車在木地板上才看得出來
        if (e < v) v = e; if (v < 30) break; } }
      diff[i] = v > th ? 1 : 0;
      // core = 真的是別的東西：跟地圖不同，而且不只是地板變暗（影子）。淺色車身雖然像地板色，也算；車開走後露出來的地板不算
      let q = diff[i]; if (q && kind[i]) { if (j < 0 || j >= n) q = 0; else { const u = r0 + g0 + b0 + 3, z = bg[j * 3] + bg[j * 3 + 1] + bg[j * 3 + 2] + 3, [fr, fb, fy] = this.floor; q = Math.abs(bg[j * 3] / z - fr) + Math.abs(bg[j * 3 + 2] / z - fb) > .08 || z < fy * .5 || z > fy * 1.6 ? 2 : u > z * 1.05 || Math.abs(r0 / u - bg[j * 3] / z) + Math.abs(b0 / u - bg[j * 3 + 2] / z) > .05 ? 1 : 0; } } core[i] = q === 1 ? 1 : 0; left[i] = q === 2 && this.top && i / w > this.top[i % w] ? 1 : 0;
      const o = i - po; mov[i] = past && o >= 0 && o < n && Math.abs(R - past.d[o * 3]) + Math.abs(Gn - past.d[o * 3 + 1]) + Math.abs(B - past.d[o * 3 + 2]) > 50 ? 1 : 0;
      if (j < 0 || j >= n) continue;
      // 地圖跟著更新：車開走後露出的地板、被移動後靜止的東西，都會併入地圖
      if (lab[i]) age[j] = 0; else if (!diff[i]) { age[j] = 0; if (!this.sh[0] && !this.sh[1]) for (let c = 0; c < 3; c++) bg[j * 3 + c] += .03 * (d[i * 4 + c] / gain[c] - bg[j * 3 + c]); }
      else if (mov[i]) age[j] = 0; else if (!kind[i] && hold) continue; else if (++age[j] > (kind[i] ? 14 : 90)) { for (let c = 0; c < 3; c++) bg[j * 3 + c] = d[i * 4 + c] / gain[c]; age[j] = 0; }
    }
    const D = new Uint8Array(n * 3); for (let i = 0; i < n; i++) { D[i * 3] = d[i * 4]; D[i * 3 + 1] = d[i * 4 + 1]; D[i * 3 + 2] = d[i * 4 + 2]; }
    this.old.push({ t, d: D, sh: this.sh }); while (this.old.length > 1 && t - this.old[0].t > 170) this.old.shift();
  }
  // 這塊東西四周有多少比例是地板（或另一台車）；牆上、桌上的東西會很低
  ring(px) {
    const { w, h, kind, lab, tmp } = this; let a = 0, f = 0; for (const i of px) tmp[i] = 9;
    for (const i of px) { const x = i % w, y = i / w | 0; for (const [dx, dy] of [[4, 0], [-4, 0], [0, 4], [0, -4]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = Y * w + X; if (tmp[j] === 9) continue; a++; if (kind[j] || lab[j]) f++; } }
    for (const i of px) tmp[i] = 0; return a ? f / a : 0;
  }
  // 這塊其實是另一台已認出的車的一部分（車窗、貼紙）？
  partOf(p, m, me) { return this.cars.some((c, k) => { if (k === me || !c.on || c.lost > 6) return false; const q = this.local(c, p.x, p.y); return (Math.abs(q.u) < 1.15 && Math.abs(q.v) < 1.3) || (c.moved && m < c.M * .06); }); }
  // 照已認識的車推算：這個位置的車在畫面上應該多大（越遠越小）
  sizeAt(y) {
    const v = this.view, c = this.cars.filter(c => c.moved && c.trust > 25); if (!c.length) return 0; const S = c.reduce((s, c) => s + c.S, 0) / c.length;
    return v && v.n > 60 && v.yy > 12 ? Math.max(v.s * .35, v.s + v.ys / v.yy * (y - v.y)) : S;
  }
  wrongSize(p) { const e = this.sizeAt(p.y), S = Math.sqrt(p.hl * p.hw) * 2.9; return e > 0 && (S > e * 1.75 || S < e * .4); }
  // 人、手、寵物：和地圖不同的一大片，或從畫面邊緣連進來的長條。連在上面的小塊（腳、手）也不是車
  crowd() {
    if (this.crowdF === this.f) return; this.crowdF = this.f;
    const { w, h, diff, lab, n } = this, z = 4, W = (w / z | 0) + 1, H = (h / z | 0) + 1, C = this.cell = new Uint16Array(W * H), M = this.big = new Uint8Array(W * H), st = []; this.cw = W;
    for (let i = 0; i < n; i++) if (diff[i] && !lab[i]) C[((i / w | 0) / z | 0) * W + (i % w) / z | 0]++;
    const seen = new Uint8Array(W * H); for (let s = 0; s < C.length; s++) {
      if (seen[s] || C[s] < 4) continue; const o = [s]; seen[s] = 1; let m = 0, y0 = H, y1 = 0, x0 = W, x1 = 0; for (let q = 0; q < o.length; q++) { const i = o[q], x = i % W, y = i / W | 0; m += C[i]; y0 = Math.min(y0, y); y1 = Math.max(y1, y); x0 = Math.min(x0, x); x1 = Math.max(x1, x); for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const X = x + a, Y = y + b, j = Y * W + X; if (X >= 0 && Y >= 0 && X < W && Y < H && !seen[j] && C[j] >= 4) { seen[j] = 1; o.push(j); } } }
      const tall = (y1 - y0 + 1) * z, wide = (x1 - x0 + 1) * z, e = this.sizeAt(y1 * z); if (m > n * .1 || tall > h * .45 || (y0 === 0 && tall > h * .2) || (e && Math.max(tall, wide) > e * 3.2)) for (const i of o) M[i] = 1;
    }
  }
  inCrowd(px) { this.crowd(); const { w, big, cw } = this; let k = 0; for (const i of px) k += big[((i / w | 0) / 4 | 0) * cw + (i % w) / 4 | 0]; return k > px.length * .3; }
  // 第二台車要和第一台隔開才算：貼在旁邊的多半是同一台車的車窗、車頂
  beside(p, me) { const o = this.cars[1 - me]; if (!o.on || o.lost > 6 || this.apart) return false; const d = Math.hypot(o.x - p.x, o.y - p.y), q = p.m / o.M; return d < (q > .4 && q < 2.5 ? (Math.sqrt(o.M / 3.14) + Math.sqrt(p.m / 3.14)) * 1.1 : (o.L + p.hl) * 1.25); }
  // 會動的東西：連續幾格都在移動、而且真的換了位置，才認定是車
  discover(t) {
    const { w, h, n, seen, diff, mov, kind, lab } = this, C = [], ok = j => diff[j] && !lab[j]; seen.fill(0);
    for (let s = 0; s < n; s++) {
      if (seen[s] || !ok(s)) continue; let px = this.flood(s, ok, n * .2); if (px.length < this.least || px.length > n * .18) continue;
      // 去掉殘影：地圖上原本不是地板、現在露出地板的部分，就是車子剛離開的位置
      const [fr, fb, fy] = this.floor, off = this.sh[1] * w + this.sh[0], ghost = i => { if (!kind[i]) return false; const j = (i - off) * 3, y = this.bg[j] + this.bg[j + 1] + this.bg[j + 2] + 3; return Math.abs(this.bg[j] / y - fr) + Math.abs(this.bg[j + 2] / y - fb) > .08 || y < fy * .5 || y > fy * 1.6; };
      const all = px.length; px = px.filter(i => !ghost(i)); if (px.length < all * .25) continue; const nf = px.filter(i => this.core[i]); if (nf.length > px.length * .3) px = nf;
      let m = 0, edge = 0; for (const i of px) { m += mov[i]; const x = i % w; if (x < 2 || x > w - 3 || i < 2 * w || i > n - 2 * w) edge++; }
      if (px.length < this.least || px.length > n * .13 || m < px.length * .25 || edge > 3) continue;
      const p = this.fit(px, null); if (p.el > 5 || px.length < p.hl * p.hw * 1.4 || this.partOf(p, px.length) || !this.onFloor(px) || this.wrongSize(p) || this.inCrowd(px)) continue; C.push({ px, p });
    }
    C.sort((a, b) => b.px.length - a.px.length); this.cand = (this.cand || []).filter(c => t - c.t < 200);
    for (const { px, p } of C.slice(0, 4)) {
      let c = this.cand.find(c => c.t < t && Math.hypot(c.x - p.x, c.y - p.y) < p.hl * 1.3); if (!c) { c = { x0: p.x, y0: p.y, n: 0 }; this.cand.push(c); }
      c.n++; c.t = t; c.x = p.x; c.y = p.y; c.px = px; c.p = p;
    }
    const go = c => Math.hypot(c.x - c.x0, c.y - c.y0) / c.p.hl; for (const hit of this.cand.filter(c => c.t === t && c.n >= 4 && go(c) > (c.n > 8 ? .8 : 1.3))) if (this.claim(hit, go(hit), t)) { this.cand = null; return; }
  }
  // 這個會動的東西該算哪台車
  claim(hit, far, t) {
    if (this.locked && [0, 1].every(k => this.cars[k].lost <= 6)) return false;
    const n = this.n, H = hit.px, like = k => this.hist[k] ? this.match(k, H) : -9, cars = this.cars, free = [0, 1].filter(k => !cars[k].on || cars[k].lost > 6 || (!cars[k].moved && !cars[k].pin));
    // 優先還給追丟的同色車，其次空位，最後才取代還沒動過的猜測
    const val = k => { const c = cars[k]; return c.moved && c.lost > 6 ? (like(k) > .2 ? 9 : -5) : !c.on ? 5 + like(k) / 3 : c.lost > 6 ? 4 : (Math.hypot(hit.x0 - c.x, hit.y0 - c.y) < c.L * 2.5 ? 2 : 0) + like(k) / 3; };
    let k = free.sort((a, b) => val(b) - val(a))[0];
    if (k == null || val(k) === -5) { // 沒有對得上的車。但它明確在跑，而某個框不可靠（學錯東西、只框到影子）→ 換成它
      if (this.locked || hit.n < 10 || far < 2.2) return false;
      const weak = q => { const c = cars[q], o = cars[1 - q]; return c.pin ? false : c.lost > 6 ? c.trust < 120 || c.lost > 200 : H.length > c.M * 1.3 && c.L && Math.hypot(c.x - o.x, c.y - o.y) < (c.L + o.L) * .8 && c.M < o.M; };
      k = [0, 1].filter(weak).sort((a, b) => cars[a].trust - cars[b].trust)[0]; if (k == null) return false; this.hist[k] = null; cars[k].moved = false;
    }
    if (this.beside(hit.p, k)) return false;
    const c = cars[k]; if (!c.moved) { c.lost = 99; c.on = false; c.trust = c.big = 0; if (!c.fixed) c.name = null; } for (let i = 0; i < n; i++) if (this.lab[i] === k + 1) this.lab[i] = 0;
    c.moved = true; this.place(k, H, t); this.px[k] = H; return true;
  }
  match(k, px) { const H = this.hist[k], O = this.hist[1 - k]; let s = 0; for (const i of px) { const b = this.bin[i]; s += Math.max(-2, Math.min(2, Math.log((H[b] + .0004) / (Math.max(this.fh[b], O ? O[b] * .7 : 0) + .0008)))); } return s / px.length; }
  // 不靠移動：找地板上、不是地板色、四周大多是地板的整塊東西。k 有給 = 找回那台車；沒給 = 猜車
  find(k) {
    const { w, h, n, kind, seen, lab } = this, c = k == null ? null : this.cars[k], ok = c && c.moved ? j => this.diff[j] && !lab[j] : j => !kind[j] && !lab[j], out = []; seen.fill(0);
    const own = c && c.moved && this.hist[k], H = this.hist[k], O = this.hist[1 - k];
    for (let s = 0; s < n; s++) {
      if (seen[s] || !ok(s)) continue; let px = this.flood(s, ok, n * .15), m = px.length; if (m < this.least || m > n * .13) continue;
      if (own) { const q = px.filter(i => { const b = this.bin[i]; return H[b] > .0008 && (!O || H[b] >= O[b] * 1.3); }); if (q.length < Math.max(this.least * .6, m * .25)) continue; px = this.body(q); m = px.length; }
      let edge = 0, df = 0; for (const i of px) { const x = i % w, y = i / w | 0; if (x < 2 || y < 2 || x > w - 3 || y > h - 3) edge++; df += this.diff[i]; }
      const rg = this.ring(px); if ((rg < .8 && !(c && c.moved)) || (!c && (edge > 3 || m > n * .06)) || (c && c.moved && df < m * .4)) continue;
      const p = this.fit(px, null), fill = m / (4 * p.hl * p.hw); if (fill < .4 || p.el > 4.5 || this.partOf(p, m, k) || !this.onFloor(px) || this.wrongSize(p) || (own || this.known) && this.inCrowd(px) || !own && (p.y < this.row || this.glare(px))) continue;
      if (c) { if (m < c.M * .3 || m > Math.max(c.M, c.big || 0) * 3) continue; const q = this.match(k, px); if (q > .3) out.push([q * Math.min(1, m / c.M), px]); } else out.push([m * rg ** 3 * fill, px]);
    }
    return out.sort((a, b) => b[0] - a[0]).map(q => q[1]);
  }
  place(k, px, t) {
    const c = this.cars[k], p = this.fit(px, c.on ? c.a : null);
    Object.assign(c, { x: p.x, y: p.y, a: p.a, L: p.hl, B: p.hw, M: p.m, M0: p.m, Mr: p.m, vx: 0, vy: 0, lost: 0, on: true, log: [], t });
    Object.assign(c, { ax: p.x, ay: p.y, since: null, still: t, run: 0, dir: 0 });
    for (const i of px) this.lab[i] = k + 1; this.learn(k, px, c.moved && this.hist[k] ? .15 : 1); c.since0 = t;
  }
  // 手動點車：從點到的位置往外找不是地板的整塊
  teach(x, y, t) {
    this.locked = false; this.apart = true; // 使用者說了算
    const { w, h, kind, seen, n } = this; let s = -1, bd = 1e9; x |= 0; y |= 0;
    for (let Y = Math.max(0, y - 8); Y < Math.min(h, y + 9); Y++) for (let X = Math.max(0, x - 8); X < Math.min(w, x + 9); X++) { const i = Y * w + X, q = (X - x) ** 2 + (Y - y) ** 2; if (!kind[i] && q < bd) { bd = q; s = i; } }
    if (s < 0) return -1; seen.fill(0); const px = this.flood(s, j => !kind[j], n * .15); if (px.length < this.least * .7 || px.length > n * .13) return -1;
    const cx = [0, 1].map(k => px.some(i => this.lab[i] === k + 1)); // 點到哪台就換哪台，否則先填空位、再換沒動過的
    const v = k => cx[k] ? 9 : !this.cars[k].on ? 5 : !this.cars[k].moved && !this.cars[k].pin ? 3 : this.cars[k].lost > 6 ? 2 : 0, k = v(1) > v(0) ? 1 : 0;
    const c = this.cars[k]; for (let i = 0; i < n; i++) if (this.lab[i] === k + 1) this.lab[i] = 0;
    Object.assign(c, { lost: 99, on: false, moved: false, pin: true, name: c.fixed ? c.name : null }); this.place(k, px, t); this.px[k] = px; return k;
  }
  // 車子的主要顏色，用來取隊名
  color(k, d) {
    const v = {}; let m = 0;
    for (const i of this.px[k]) {
      const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], M = Math.max(r, g, b), q = Math.min(r, g, b), s = M ? (M - q) / M : 0, H = M === q ? 0 : (M === r ? (g - b) / (M - q) + 6 : M === g ? (b - r) / (M - q) + 2 : (r - g) / (M - q) + 4) * 60 % 360;
      const blue = H > 180 && H < 260; let z;
      if (M < 85) z = 'k'; else if (s < (blue ? .42 : .24)) z = M > 150 ? 'w' : 's'; else z = H < 14 || H > 340 ? 'r' : H < 40 ? 'o' : H < 66 ? 'y' : H < 170 ? 'g' : H < 260 ? 'b' : 'p';
      v[z] = (v[z] || 0) + (z === 'k' ? .35 : z === 's' ? .5 : 1); m++;
    }
    return m ? Object.keys(v).sort((a, b) => v[b] - v[a])[0] : null;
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
  track(d, t) {
    this.classify(d); this.compare(d, t); if (!this.top || this.f % 20 === 0) this.edge();
    const { w, h, n, diff, fg, lab, bin, cars, hist, tmp, fh } = this, dt = Math.min(.2, (t - (this.last || t)) / 1000); this.last = t;
    lab.fill(0);
    const pr = cars.map(c => ({ x: c.x + c.vx * dt, y: c.y + c.vy * dt, c: Math.cos(c.a), s: Math.sin(c.a), g: c.lost > 6 ? -1 : !c.moved && !c.pin ? 1 : c.L * .35 + 1 + Math.hypot(c.vx, c.vy) * dt * .6 + c.lost * c.L * .1 }));
    const act = pr.filter(p => p.g >= 0).length; let x0 = w, x1 = 0, y0 = h, y1 = 0;
    pr.forEach((p, k) => { if (p.g < 0) return; const R = cars[k].L + cars[k].B + p.g; x0 = Math.min(x0, p.x - R); x1 = Math.max(x1, p.x + R); y0 = Math.min(y0, p.y - R); y1 = Math.max(y1, p.y + R); });
    x0 = Math.max(1, x0 | 0); y0 = Math.max(1, y0 | 0); x1 = Math.min(w - 2, x1 | 0); y1 = Math.min(h - 2, y1 | 0);
    // 比起地板更像車的像素才留下
    const hid = [0, 1].map(k => cars[1 - k].moved && cars[1 - k].lost > 6 ? this.first[1 - k] : null), H0 = cars[0].lost > 6 ? null : hist[0], H1 = cars[1].lost > 6 ? null : hist[1]; fg.fill(0); const mvd = cars.every(c => c.lost > 6 || c.moved), core = this.core, left = this.left;
    if (act) {
      for (let y = y0 - 1; y <= y1 + 1; y++) for (let x = x0 - 1; x <= x1 + 1; x++) { const i = y * w + x, b = bin[i], p = Math.max(H0 ? H0[b] : 0, H1 ? H1[b] : 0); tmp[i] = mvd && core[i] || p > .0012 && (p > fh[b] * 1.6 || diff[i] && p > fh[b] * .7) ? 1 : 0; }
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * w + x; if (tmp[i - w - 1] + tmp[i - w] + tmp[i - w + 1] + tmp[i - 1] + tmp[i] + tmp[i + 1] + tmp[i + w - 1] + tmp[i + w] + tmp[i + w + 1] >= 5) fg[i] = 1; }
    }
    const odd = [0, 0]; for (let it = 0; it < 2 && act; it++) {
      const px = [[], []], out = [0, 0]; odd[0] = odd[1] = 0; if (it) lab.fill(0);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const i = y * w + x; if (!fg[i]) continue;
        for (let k = 0; k < 2; k++) { const p = pr[k], X = x - p.x, Y = y - p.y; out[k] = p.g < 0 ? 1e9 : Math.max(0, Math.abs(X * p.c + Y * p.s) - cars[k].L, Math.abs(-X * p.s + Y * p.c) - cars[k].B); }
        const in0 = out[0] <= pr[0].g, in1 = out[1] <= pr[1].g; if (!in0 && !in1) continue;
        const p0 = (H0 ? H0[bin[i]] : 0) + .0008, p1 = (H1 ? H1[bin[i]] : 0) + .0008;
        let k; if (in0 && in1) { const col = Math.max(-2.2, Math.min(2.2, Math.log(p0 / p1))); k = out[0] / (cars[0].L * .15) - col <= out[1] / (cars[1].L * .15) ? 0 : 1; } else { k = in0 ? 0 : 1; if (out[k] > cars[k].L * .06 && (k ? p0 / p1 : p1 / p0) > 3) continue; }
        if (out[k] > cars[k].L * .12 && (k ? p1 : p0) < .0025 && !(cars[k].moved && core[i] && out[k] < cars[k].L * .3)) continue; // 顏色不像、又在車身外（手、腳、雜物）
        // 動過的車：跟地圖一樣的像素不算車，除非在車框內而且顏色明顯
        if (cars[k].moved && (!diff[i] || left[i])) continue; // left = 車開走後露出來的地板
        if (hid[k] && hid[k][bin[i]] > .004 && hid[k][bin[i]] > (this.first[k][bin[i]] + .0008) * 2) continue;
        if (cars[k].trust > 60 && this.locked && Math.max(hist[k][bin[i]], this.first[k][bin[i]]) < .0005) { odd[k]++; continue; }
        lab[i] = k + 1; px[k].push(i);
      }
      if (it) for (let k = 0; k < 2; k++) if (px[k].length) { const m = px[k].length, o = cars[1 - k]; px[k] = this.body(px[k], cars[k].L); if (cars[k].moved && px[k].length < m * .75 && px[k].length > this.least && !(o.on && o.moved)) { this.learn(k, px[k]); const f = this.fit(px[k], cars[k].a); Object.assign(cars[k], { L: f.hl, B: f.hw, M: f.m, Mr: f.m, big: 0, part: 0 }); } } // 原本兩台黏在一起被當成一台，分開後重學顏色、重量大小
      this.px = px;
      for (let k = 0; k < 2; k++) if (pr[k].g >= 0 && px[k].length > Math.max(12, cars[k].M * .25)) { const f = this.fit(px[k], cars[k].a); Object.assign(pr[k], { x: f.x, y: f.y, c: Math.cos(f.a), s: Math.sin(f.a), f }); } else pr[k].f = null;
    }
    const both = cars.every(c => c.lost <= 6), near = cars.every(c => c.on && (c.lost <= 6 || c.moved && c.lost < 60)) && Math.hypot(cars[0].x - cars[1].x, cars[0].y - cars[1].y) < (cars[0].L + cars[1].L) * (both ? 1.15 : 1.4);
    for (let k = 0; k < 2; k++) {
      const c = cars[k], f = pr[k].f;
      if (!f) { c.whole = false; c.vx *= .6; c.vy *= .6; c.speed *= .8; if (++c.lost > 6 && c.on && this.f % 3 === 0) { const px = this.find(k)[0]; if (px) { this.place(k, px, t); this.px[k] = px; } } continue; }
      let df = 0; for (const i of this.px[k]) df += diff[i]; c.same = c.moved && df < f.m * .4 ? (c.same || 0) + 1 : 0; // 動過的車一定跟地圖不同，否則是跟錯東西
      c.part = f.m < c.M * .55 ? (c.part || 0) + 1 : 0; // 只剩一小塊：可能黏在別的東西上
      c.puff = f.m < 4 * f.hl * f.hw * .33 || f.m > c.M * 2.2 && !near || !c.moved && !c.pin && f.m > c.M0 * 1.8 ? (c.puff || 0) + 1 : 0; // 框裡大多是空的、或突然變大：框膨脹了
      if (c.same > 5 || c.part > 12 || c.puff > 4 || f.hl > Math.max(w, h) * .3 || c.puff > 1 && this.wrongSize(f) || f.m > n * .15) { c.lost = 7; c.part = c.puff = 0; for (const i of this.px[k]) lab[i] = 0; continue; } // 框失控就重找
      c.lost = 0; { const o = cars[1 - k], close = o.on && Math.hypot(o.x - f.x, o.y - f.y) < (o.L + c.L) * 1.3; c.Mr = c.Mr || f.m; const m = f.m / c.Mr; c.whole = (!close || m > .62 && m < 1.6) && odd[k] < f.m * .5; c.Mr += (close && this.adj ? .08 : .35) * (f.m - c.Mr); } // 整台看得到、沒被擋住
      if (near && f.hl < c.L * .85) { f.x = c.x + (f.x - c.x) * .7; f.y = c.y + (f.y - c.y) * .7; } // 被擋住一部分
      else if (near && (f.hl > c.L * 1.25 || f.hw > c.B * 1.5)) { f.x = c.x + (f.x - c.x) * .5; f.y = c.y + (f.y - c.y) * .5; f.a = c.a; } // 混到另一台的像素
      if (dt > 0) { c.vx += .5 * ((f.x - c.x) / dt - c.vx); c.vy += .5 * ((f.y - c.y) / dt - c.vy); }
      const mx = f.x - c.x, my = f.y - c.y; c.x = f.x; c.y = f.y; c.a = f.a;
      if ((!near || both && !this.adj) && !c.part && (c.moved || c.pin)) { // 斜拍時遠近大小會變，慢慢跟
        const r = .2, g = (v, z) => z + r * (Math.max(z * .7, Math.min(z * 1.3, v)) - z); c.L = g(f.hl, c.L); c.B = g(f.hw, c.B); c.M = g(f.m, c.M);
        if (this.f % 4 === 0 && f.m > c.M * .7 && !hid[k]) { const q = this.px[k].filter(i => { const p = this.local(c, i % w, i / w | 0); return Math.abs(p.u) < .9 && Math.abs(p.v) < .9; }); if (q.length > 20) this.learn(k, q, .03); }
      }
      this.motion(c, t, mx, my, f.el, this.px[k]);
    }
    this.angle();
    // 兩個框疊在一起 = 其中一個跟錯了：只黏到一小塊的那台重找
    this.dup = both && Math.hypot(cars[0].x - cars[1].x, cars[0].y - cars[1].y) < (cars[0].L + cars[1].L) * .3 ? (this.dup || 0) + 1 : 0;
    if (this.dup > 6) { const k = this.px[0].length < this.px[1].length ? 0 : 1; cars[k].lost = 7; for (let i = 0; i < n; i++) if (lab[i] === k + 1) lab[i] = 0; this.dup = 0; }
    // 兩個框互換了身分（擦身時偶爾會發生）：顏色都比較像對方，就換回來
    if (this.f % 4 === 0 && cars.every(c => c.moved && !c.lost) && this.first[0] && this.first[1]) {
      const [F, G] = this.first, q = [0, 1].map(k => { let m = 0; for (const i of this.px[k]) m += Math.max(-2, Math.min(2, Math.log((F[bin[i]] + .001) / (G[bin[i]] + .001)))); return m / this.px[k].length * (k ? -1 : 1); });
      this.swap = q[0] + q[1] < -.5 ? (this.swap || 0) + 1 : 0;
      if (this.swap > 1) { this.swap = 0; const [A, B] = cars, keep = c => ({ name: c.name, fixed: c.fixed, pin: c.pin }), a = { ...A }; Object.assign(A, B, keep(a), { whole: false, since0: t }); Object.assign(B, a, keep(B), { whole: false, since0: t }); this.px.reverse(); for (let i = 0; i < n; i++) if (lab[i]) lab[i] = 3 - lab[i]; this.swapped = t; }
    }
    // 猜的東西不見了、或車子不見超過 3 秒：空出位置，等下一個會動的東西
    for (const c of cars) if (c.on && !(this.locked && c.moved) && c.lost > (c.moved ? 450 : 12)) Object.assign(c, { on: false, moved: false, pin: false, name: c.fixed ? c.name : null });
    for (const [k, c] of cars.entries()) if (c.on && !c.moved && !c.pin && cars[1 - k].moved && this.wrongSize({ y: c.y, hl: c.L, hw: c.B })) { Object.assign(c, { on: false, lost: 99, name: c.fixed ? c.name : null }); for (let i = 0; i < n; i++) if (lab[i] === k + 1) lab[i] = 0; } // 猜的東西大小跟車差太多
    if (cars.some(c => c.lost > 450)) this.locked = false; // 不見太久，重新開放認車
    if (cars.every(c => c.moved && !c.lost)) {
      const [A, B] = cars, D = Math.hypot(A.x - B.x, A.y - B.y), q = A.M / B.M; if (A.whole && B.whole && D > (q > .4 && q < 2.5 ? (Math.sqrt(A.M / 3.14) + Math.sqrt(B.M / 3.14)) * 1.2 : (A.L + B.L) * 1.5)) { if (++this.wide > 3) this.apart = true; } else this.wide = 0;
      // 從沒分開過、又一起移動了一段距離：其實是同一台車，合併
      if (!this.apart) { const T = this.twin ||= { n: 0, x: A.x, y: A.y }; T.n++; if (T.n > 8 && Math.hypot(A.x - T.x, A.y - T.y) > (A.L + B.L) * .8 || T.n > 45) this.merge(t); }
      if (this.apart && cars.every(c => c.trust > 20)) this.locked = true; // 兩台都確定了：之後有人或別的東西進來都不理
    }
    if (cars.every(c => c.moved)) this.known = true; // 兩台都認識了就不再猜，等同色的車重新出現
    if (!this.known && !cars.some(c => c.moved) && cars.some(c => !c.on) && this.f % 5 === 0 && this.f > 6) for (const px of this.find()) { const k = cars.findIndex(c => !c.on); if (k < 0) break; if (this.beside(this.fit(px, null), k)) continue; this.place(k, px, t); this.px[k] = px; }
    for (const c of cars) if (c.moved && !c.lost && c.whole) { if (c.speed > .4) c.trust++; if (c.trust > 20) c.big = Math.max(c.big || 0, c.M); }
    if (cars.some(c => !c.moved || c.lost > 6 || c.trust < 120)) this.discover(t);
    for (let k = 0; k < 2; k++) if (cars[k].on && !cars[k].lost && (!cars[k].name || (!cars[k].fixed && this.f % 20 === 0))) cars[k].name = this.color(k, d);
    const q = both && cars.every(c => !c.lost) ? this.contact() : null; this.adj = !q || q.hit || q.near; return q;
  }
  merge(t) {
    const [A, B] = this.cars, k = A.trust + A.M / 1e6 >= B.trust + B.M / 1e6 ? 0 : 1, c = this.cars[k], o = this.cars[1 - k], px = this.px[0].concat(this.px[1]), tr = c.trust; this.twin = null; this.known = false;
    Object.assign(o, { on: false, moved: false, pin: false, lost: 99, trust: 0, big: 0, name: o.fixed ? o.name : null }); this.hist[1 - k] = this.first[1 - k] = null; this.px[1 - k] = []; this.hist[k] = null;
    this.place(k, px, t); this.px[k] = px; c.trust = tr; if (!c.fixed) c.name = null; for (const i of px) this.lab[i] = k + 1;
  }
  // 鏡頭多低：往遠處開時，車子縮小得越快，鏡頭就越貼近地板。0 = 夠高，1 = 很低
  angle() {
    const v = this.view ||= { n: 0, y: 0, s: 0, yy: 0, ys: 0 }; for (const c of this.cars) { if (!c.moved || c.lost || !c.whole || c.trust < 8) continue; v.n = Math.min(v.n + 1, 900); const a = 1 / v.n, dy = c.y - v.y, ds = c.S - v.s; v.y += a * dy; v.s += a * ds; v.yy += a * (dy * (c.y - v.y) - v.yy); v.ys += a * (dy * (c.S - v.s) - v.ys); }
    if (v.n > 40 && v.yy > 6) this.low = Math.max(0, Math.min(1, (v.ys / v.yy - .28) / .17));
  }
  motion(c, t, mx, my, el, px) {
    c.log.push({ t, x: c.x, y: c.y }); while (c.log.length > 2 && t - c.log[0].t > 160) c.log.shift();
    // 用面積換算車身長度：車子開遠變小，速度和距離仍以「幾個車身」計算
    c.S = Math.sqrt(c.L * c.B) * 2.9;
    const o = c.log[0], X = c.x - o.x, Y = c.y - o.y, dt = (t - o.t) / 1000, s = dt > .06 ? Math.hypot(X, Y) / dt / c.S : 0;
    c.speed = s; c.wx = dt > .06 ? X / dt / c.S : 0; c.wy = dt > .06 ? Y / dt / c.S : 0; // 每秒幾個車身
    if (s > .3) { c.still = null; if (c.since == null) c.since = o.t; } else if (s < .18) { c.still ??= t; if (t - c.still > 180) { c.since = null; c.run = 0; c.dir = 0; } }
    // 車身在畫面上太短、看不出方向時，用行進方向
    if (el < 1.25 && s > .8) { let q = Math.atan2(Y, X); if (Math.cos(q - c.a) < 0) q += Math.PI; c.a += .15 * Math.atan2(Math.sin(q - c.a), Math.cos(q - c.a)); }
    // 助跑距離：同一方向連續開了幾個車身，換檔（前進／倒退）就重新累計
    const g = Math.sign(X * Math.cos(c.a) + Y * Math.sin(c.a)); if (s > .3) { if (g !== c.dir) { c.dir = g; c.run = 0; } c.run += Math.hypot(mx, my) / c.S; }
    if (!c.moved && this.f % 3 === 0 && Math.hypot(c.x - c.ax, c.y - c.ay) > c.L) { let m = 0, q = 0; for (const i of px) { m += this.mov[i]; q += this.diff[i]; } if (m > px.length * .2 && q > px.length * .5) c.moved = true; }
  }
  // 車子最後的位置是不是被人或別的東西蓋住
  covered(c) { this.crowd(); const { big, cw, w, h } = this; let k = 0, m = 0; for (let y = c.y - c.B * 1.5; y <= c.y + c.B * 1.5; y += 4) for (let x = c.x - c.L * 1.3; x <= c.x + c.L * 1.3; x += 4) if (x >= 0 && y >= 0 && x < w && y < h) { m++; k += big[(y / 4 | 0) * cw + (x / 4 | 0)]; } return k > m * .15; }
  // 車子前方（行進方向）是不是牆、家具或畫面邊緣：地圖上不是地板的比例
  blocked(c, dx, dy) {
    const { w, h, bg, sh } = this, [fr, fb, fy] = this.floor || [.35, .3, 450], top = this.top || []; let n = 0, m = 0;
    for (let f = .9; f <= 1.9; f += .2) for (let q = -.8; q <= .8; q += .4) {
      const x = Math.round(c.x + dx * c.L * f - dy * c.B * q - sh[0]), y = Math.round(c.y + dy * c.L * f + dx * c.B * q - sh[1]); if (x < 1 || y < 1 || x > w - 2 || y > h - 2) continue; n++;
      const j = (y * w + x) * 3, t = bg[j] + bg[j + 1] + bg[j + 2] + 3, a = bg[j] / t - fr, b = bg[j + 2] / t - fb; if (y < top[x] || t < fy * .5 || t > fy * 1.75 || Math.abs(a) + Math.abs(b) + 2 * Math.abs(a + b) > .13) m++;
    }
    return n > 6 && m > n * .3;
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
    if (m < 2) { const x = nx / near, y = ny / near; return near > 1 ? { hit: false, near: gap <= R + Math.max(1, Math.min(3, A.L * .15)), gap, R, S: A.L + B.L, D, x, y, p: [this.local(A, x, y), this.local(B, x, y)] } : { hit: false, near: false, D }; }
    const x = sx / m, y = sy / m; return { hit: true, near: true, D, x, y, p: [this.local(A, x, y), this.local(B, x, y)] };
  }
}

// 裁判：判斷每次撞擊是誰打到誰、力道多大
class Referee {
  constructor() { this.zone = .62; this.power = 1; this.vmin = .5; this.loss = .38; this.ahead = .1; this.miss = .9; this.reset(); }
  reset() { this.c = null; this.hist = []; }
  // 回傳 {who:攻擊方 0|1|null, dmg, speed, run, headOn, x, y} 或 null
  update(tr, touch, t) {
    const [A, B] = tr.cars, D = Math.hypot(A.x - B.x, A.y - B.y) || 1, ux = (B.x - A.x) / D, uy = (B.y - A.y) / D;
    this.hist.push({ t, ok: !A.lost && !B.lost && A.whole && B.whole && (A.moved && A.trust > 8 || A.pin) && (B.moved && B.trust > 8 || B.pin), x: B.x - A.x, y: B.y - A.y, m: tr.cars.map((c, k) => ({ run: c.run, ap: ((c.wx || 0) * ux + (c.wy || 0) * uy) * (k ? -1 : 1) })) });
    while (t - this.hist[0].t > 1500) this.hist.shift();
    // 貼近只是「可能撞到」，先記下接觸點，再看兩車的動線有沒有真的被撞歪
    if (touch && (touch.hit || touch.near) && touch.p) {
      const c = this.c ||= { t0: t, n: 0, u: [0, 0], v: [0, 0], dot: Math.cos(A.a - B.a), x: touch.x, y: touch.y, S: (A.S + B.S) / 2, gap: 99 };
      c.last = t; const g = touch.hit ? 0 : touch.gap;
      if (!c.done && (g < c.gap || (g === c.gap && c.n < 3))) { if (g < c.gap) { c.n = 0; c.u = [0, 0]; c.v = [0, 0]; } c.gap = g; c.n++; c.x = touch.x; c.y = touch.y; touch.p.forEach((p, k) => { c.u[k] += Math.abs(p.u); c.v[k] += Math.abs(p.v); }); }
    }
    if (tr.swapped > this.hist[0].t) this.hist = this.hist.filter(q => q.t > tr.swapped);
    const c = this.c; if (!c || !this.hist.length) return null;
    c.low = tr.low; const j = c.done ? null : this.jolt(t, c); let res = null;
    if (j) { c.win = this.hist.filter(q => q.t <= j.t + 20 && q.t > j.t - 300); if (c.win.length) { res = this.judge(tr); res.at = j.t; } }
    if (t - c.last > (c.done ? 300 : 700)) this.c = null;
    return res;
  }
  // 撞擊的瞬間，兩車的相對速度會突然少掉一大截；擦身而過則照原本的動線繼續走。轉彎只會改變側向，不影響這個判斷
  // 一台擋住另一台時位置不準，所以只用兩台都完整看得到的畫面：比較遮擋前、遮擋後的動線
  jolt(t, c) {
    const q = this.hist.filter(e => e.ok), z = q.length; if (z < 6 || q[z - 1].t !== t) return null;
    const fit = l => { const n = l.length; let T = 0, X = 0, Y = 0, tt = 0, tx = 0, ty = 0; for (const e of l) { T += e.t / n; X += e.x / n; Y += e.y / n; } for (const e of l) { const d = e.t - T; tt += d * d; tx += d * (e.x - X); ty += d * (e.y - Y); } return { x: tx / tt * 1000 / c.S, y: ty / tt * 1000 / c.S, X, Y, T }; };
    // 往後取一段（至少 3 格、約 0.15 秒），往前接同樣長的一段
    let i = z - 3; while (i > 3 && t - q[i].t < 130) i--; const b = q.slice(i); if (t - b[0].t > 330) return null;
    let e = i; if (q[i].t - q[i - 1].t < 90) e = i + 1; // 沒有遮擋時，前後兩段共用轉折點
    const end = q[e - 1].t; let j = e - 3; while (j > 0 && end - q[j].t < 130) j--; if (j < 0) return null; const a = q.slice(j, e); if (end - a[0].t > 330 || b[0].t - end > 700) return null;
    if (b[0].t < c.t0 - 60 || end > c.last + 60) return null;
    const v0 = fit(a), v1 = fit(b), v = Math.hypot(v0.x, v0.y), ux = v0.x / v, uy = v0.y / v, p = a.at(-1), hole = b[0].t - end;
    let loss = 1 - (v1.x * ux + v1.y * uy) / v; if (hole > 60) loss = Math.min(loss, 1 - ((b[0].x - p.x) * ux + (b[0].y - p.y) * uy) / c.S / (v * hole / 1000));
    // 轉彎時相對速度是慢慢降的：用更早一段的趨勢估計「沒撞到也會剩多少」，只算突然多掉的部分
    const g = q.slice(0, j + 1).filter(f => a[0].t - f.t < 190), pre = g.length > 2 && a[0].t - g[0].t > 90 ? fit(g) : null; let need = this.loss;
    if (pre) { const w = (pre.x * ux + pre.y * uy) / v; loss -= Math.max(0, Math.min(.6, w - 1)); } else need = Math.max(need, .55);
    const ahead = -(p.x * ux + p.y * uy) / c.S, miss = Math.abs(p.x * uy - p.y * ux) / c.S;
    if (this.dbg && v > .5) this.dbg.push({ t: end, v, loss, ahead, miss, gap: c.gap, hole });
    // 只是靠近、畫面上沒真的碰到：要衝得夠快（格與格之間彈開）才算
    return v > (c.gap ? 1.7 : this.vmin + 8 / c.S + c.low * .5) && loss > need && v * loss > .7 + 9 / c.S + c.low * .9 && ahead > this.ahead && miss < this.miss ? { t: end } : null;
  }
  // 接觸點靠近車身兩端 = 用車頭或車尾撞。兩台都是端點時：方向平行 = 對撞，否則撞到對方側面的那台才是攻擊方
  static ends(u, v, dot, zone = .72) {
    const h = u.map(q => q > zone);
    if (h[0] && h[1] && Math.abs(dot) < .5) { const d = (u[0] - v[0]) - (u[1] - v[1]); if (Math.abs(d) > .15) h[d > 0 ? 1 : 0] = false; }
    return h;
  }
  judge(tr) {
    const c = this.c, u = c.u.map(q => q / c.n), v = c.v.map(q => q / c.n), end = Referee.ends(u, v, c.dot, this.zone); c.done = true;
    // 撞擊前朝對方衝的速度，和這一趟的助跑距離
    const ap = [0, 1].map(k => Math.max(0, ...c.win.map(q => q.m[k].ap))), run = [0, 1].map(k => Math.max(0, ...c.win.map(q => q.m[k].run)));
    let who = ap[0] >= ap[1] ? 0 : 1; // 速度快的一方佔上風
    if (!end[who] || ap[who] < .25) who = end[1 - who] && ap[1 - who] >= .25 ? 1 - who : null;
    if (who == null && Math.max(...ap) > .8) who = ap[0] >= ap[1] ? 0 : 1; // 衝撞夠猛，斜著撞上也算
    tr.cars.forEach(k => { k.run = 0; k.dir = 0; });
    const dmg = who == null ? 0 : Math.round(Math.max(2, Math.min(30, (2 + 3 * ap[who] + 1.5 * Math.min(6, run[who])) * this.power)));
    return { x: c.x, y: c.y, u, v, ap, headOn: end[0] && end[1] && ap[1 - (who ?? 0)] > .25, who, dmg, speed: who == null ? 0 : ap[who], run: who == null ? 0 : run[who] };
  }
}

// 邊界：跑出畫面、撞牆時扣自己的血
class Border {
  constructor() { this.out = true; this.wall = true; this.power = 1; this.reset(); }
  reset() { this.s = [0, 1].map(() => ({ gone: true, log: [], block: 0, safe: 0 })); this.busy = 0; }
  // fight = 這一格兩車正在接觸或剛撞完（避免把車對車的撞擊算成撞牆）。回傳 [{k, type, dmg, x, y}]
  update(tr, t, fight) {
    const R = [], { w, h } = tr; if (fight) this.busy = t;
    tr.cars.forEach((c, k) => {
      const s = this.s[k], force = v => Math.round(Math.max(3, Math.min(20, (3 + 3 * v) * this.power)));
      if (c.on) {
        const edge = Math.min(c.x, c.y, w - 1 - c.x, h - 1 - c.y), ex = Math.abs(Math.cos(c.a)) * c.L + Math.abs(Math.sin(c.a)) * c.B, ey = Math.abs(Math.sin(c.a)) * c.L + Math.abs(Math.cos(c.a)) * c.B;
        const clear = c.x - ex > 2 && c.y - ey > 2 && c.x + ex < w - 3 && c.y + ey < h - 3;
        if (!c.lost && c.moved && clear) { s.safe ||= t; if (t - s.safe > 400) { s.gone = false; s.size = c.L; s.v = c.speed; } } else s.safe = 0;
        if (!c.lost && clear) s.v = Math.max(c.speed, (s.v || 0) * .97);
        // 出界：大半台車已在畫面外，或貼著邊緣消失
        const size = s.size || c.L; if (!s.gone && !tr.covered(c) && (c.lost > 4 ? edge < size * 1.3 : !clear && (edge < size * .45 || c.L < size * .5))) { s.gone = true; if (this.out) R.push({ k, type: 'out', dmg: force(s.v || 1), x: c.x, y: c.y }); }
      }
      if (tr.cars.some(c => c.moved && (c.lost || !c.whole)) || tr.cars.every(c => c.on) && Math.hypot(tr.cars[0].x - tr.cars[1].x, tr.cars[0].y - tr.cars[1].y) < (tr.cars[0].L + tr.cars[1].L) * 1.2) this.busy = t;
      if (c.lost || !c.moved || !c.whole || t - c.since0 < 300) { s.log = []; return; }
      // 撞牆：原本開得快，0.12 秒內突然停住，而且前方是牆、家具
      s.log.push({ t, x: c.x, y: c.y }); while (t - s.log[0].t > 330) s.log.shift();
      const L = s.log, now = L.at(-1), a = L.findLast(q => t - q.t >= 90), b = a && L.find(q => a.t - q.t <= 170 && a.t - q.t >= 80); if (!b || s.gone || !this.wall || t - s.block < 1500 || t - this.busy < 500 || c.S == null) return;
      const vx = (a.x - b.x) / (a.t - b.t) * 1000 / c.S, vy = (a.y - b.y) / (a.t - b.t) * 1000 / c.S, v = Math.hypot(vx, vy); if (v < 1.1 + tr.low * .9) return;
      const f = ((now.x - a.x) * vx + (now.y - a.y) * vy) / v / (now.t - a.t) * 1000 / c.S; // 現在沿原方向的速度
      if (f < v * .15 && tr.blocked({ x: a.x, y: a.y, L: c.L, B: c.B }, vx / v, vy / v) && (tr.known || tr.blocked({ x: a.x + vx / v * c.L * 2, y: a.y + vy / v * c.L * 2, L: c.L, B: c.B }, vx / v, vy / v))) { s.block = t; R.push({ k, type: 'wall', dmg: force(v), x: c.x + vx / v * c.L, y: c.y + vy / v * c.L }); }
    });
    return R;
  }
}
