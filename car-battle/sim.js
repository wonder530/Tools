// 示範畫面：用真車照片在地板上模擬兩台車對撞（也用來測試追蹤準確度）
class Sim {
  constructor(sp, W = 640, H = 640, rnd = Math.random) {
    this.W = W; this.H = H; this.r = rnd; this.sp = sp; this.L = 62; this.B = 28; this.noise = 0; this.events = [];
    this.cv = Object.assign(document.createElement('canvas'), { width: W, height: H }); this.g = this.cv.getContext('2d', { willReadFrequently: true });
    const f = this.floor = Object.assign(document.createElement('canvas'), { width: W, height: H }), q = f.getContext('2d');
    q.drawImage(sp.f, 0, 0, W, H);
    this.cars = [{ x: W * .25, y: H * .3, a: .6, v: 0 }, { x: W * .72, y: H * .7, a: 3.6, v: 0 }].map((c, k) => ({ ...c, o: this.outline(k ? sp.g : sp.w), mode: 'wait', until: .6 + rnd() }));
    this.t = 0; this.touch = false;
  }
  // 由圖片透明度取得車身輪廓：41 個橫切面的左右邊界
  outline(im) {
    const c = Object.assign(document.createElement('canvas'), { width: 124, height: 58 }), g = c.getContext('2d'); g.drawImage(im, 0, 0, 124, 58); const d = g.getImageData(0, 0, 124, 58).data, o = [];
    for (let i = 0; i <= 40; i++) { const x = Math.min(123, Math.round(i * 3.1)); let a = 58, b = -1; for (let y = 0; y < 58; y++) if (d[(y * 124 + x) * 4 + 3] > 128) { a = Math.min(a, y); b = y; } o.push(b < 0 ? null : [(a - 29) / this.B, (b - 28) / this.B]); }
    return o;
  }
  pts(c) { const a = Math.cos(c.a), b = Math.sin(c.a), o = []; c.o.forEach((e, i) => { if (!e) return; const u = i / 20 - 1, n = !c.o[i - 1] || !c.o[i + 1] ? 8 : 1; for (let j = 0; j <= n; j++) o.push([u, e[0] + (e[1] - e[0]) * j / n]); }); return o.map(([u, v]) => [c.x + u * this.L * a - v * this.B * b, c.y + u * this.L * b + v * this.B * a]); }
  loc(c, x, y) { const X = x - c.x, Y = y - c.y, a = Math.cos(c.a), b = Math.sin(c.a); return [(X * a + Y * b) / this.L, (-X * b + Y * a) / this.B]; }
  hits() { const [A, B] = this.cars, i = (c, p) => { const l = this.loc(c, ...p), e = c.o[Math.round((l[0] + 1) * 20)]; return e && l[1] >= e[0] && l[1] <= e[1]; }; const q = [...this.pts(A).filter(p => i(B, p)), ...this.pts(B).filter(p => i(A, p))]; return q.length ? [q.reduce((s, p) => s + p[0], 0) / q.length, q.reduce((s, p) => s + p[1], 0) / q.length] : null; }
  step(dt) {
    this.t += dt; const { W, H, r } = this;
    this.cars.forEach((c, k) => {
      const e = this.cars[1 - k]; let tv = 0, w = 0;
      if (this.t > c.until) { if (c.mode === 'back') { c.mode = 'roam'; c.until = this.t + .7 + r() * 1.4; c.tx = 100 + r() * (W - 200); c.ty = 100 + r() * (H - 200); } else if (c.mode === 'chase' && r() < .5) { c.mode = 'wait'; c.until = this.t + .4 + r() * .7; } else { c.mode = 'chase'; c.until = this.t + 1.5 + r() * 2; } }
      const aim = (x, y) => { const d = Math.atan2(Math.sin(Math.atan2(y - c.y, x - c.x) - c.a), Math.cos(Math.atan2(y - c.y, x - c.x) - c.a)); return Math.max(-2.6, Math.min(2.6, d * 4)); };
      if (c.mode === 'chase') { tv = 210; w = aim(e.x, e.y); } else if (c.mode === 'roam') { tv = 190; w = aim(c.tx, c.ty); } else if (c.mode === 'back') { tv = -150; w = c.w || 0; }
      c.v += Math.max(-900 * dt, Math.min(900 * dt, tv - c.v)); c.a += w * dt * Math.min(1, Math.abs(c.v) / 120);
      c.x += Math.cos(c.a) * c.v * dt; c.y += Math.sin(c.a) * c.v * dt;
      if (c.x < 70 || c.x > W - 70 || c.y < 70 || c.y > H - 70) { c.x = Math.max(70, Math.min(W - 70, c.x)); c.y = Math.max(70, Math.min(H - 70, c.y)); if (c.mode === 'back') c.until = 0; }
    });
    const p = this.hits();
    if (p) {
      const [A, B] = this.cars;
      if (!this.touch) this.events.push({ t: this.t, p: this.cars.map(c => this.loc(c, ...p)), dot: Math.cos(A.a - B.a), ap: [A, B].map((c, k) => { const e = k ? A : B, d = Math.hypot(e.x - c.x, e.y - c.y); return c.v * (Math.cos(c.a) * (e.x - c.x) + Math.sin(c.a) * (e.y - c.y)) / d / (2 * this.L); }) });
      const d = Math.hypot(A.x - B.x, A.y - B.y) || 1, x = (A.x - B.x) / d, y = (A.y - B.y) / d;
      for (let i = 0; i < 30 && this.hits(); i++) { A.x += x; A.y += y; B.x -= x; B.y -= y; }
      if (!this.touch) for (const c of this.cars) { const nose = this.loc(c, ...p)[0] > 0; c.v *= -.2; c.mode = nose ? 'back' : 'roam'; c.tx = 100 + r() * (W - 200); c.ty = 100 + r() * (H - 200); c.w = (r() - .5) * 2; c.until = this.t + .7 + r() * .6; }
      this.touch = true; this.free = this.t;
    } else if (this.touch && this.t - this.free > .35) this.touch = false;
  }
  draw(empty) {
    const { g, sp } = this; g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(this.floor, 0, 0);
    if (!empty) this.cars.forEach((c, k) => {
      g.setTransform(1, 0, 0, 1, c.x + 5, c.y + 7); g.rotate(c.a); g.fillStyle = 'rgba(50,35,20,.28)'; g.beginPath(); g.roundRect(-this.L, -this.B, this.L * 2, this.B * 2, 14); g.fill();
      g.setTransform(1, 0, 0, 1, c.x, c.y); g.rotate(c.a); g.drawImage(k ? sp.g : sp.w, -this.L, -this.B - 1, this.L * 2, this.B * 2 + 2);
    });
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (this.light) { g.fillStyle = `rgba(0,0,0,${this.light * (1 + Math.sin(this.t * 1.3)) / 2})`; g.fillRect(0, 0, this.W, this.H); }
    if (this.noise) { // 預先產生的雜訊表，每張畫面隨機位移
      if (!this.nz) { this.nz = new Int8Array(100003); for (let i = 0; i < this.nz.length; i++) this.nz[i] = (Math.random() - .5) * this.noise; }
      const d = g.getImageData(0, 0, this.W, this.H), a = d.data, z = this.nz; let q = Math.random() * 100003 | 0;
      for (let i = 0; i < a.length; i++) { a[i] += z[q]; if (++q === 100003) q = 0; } g.putImageData(d, 0, 0);
    }
    return this.cv;
  }
}
