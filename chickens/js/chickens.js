/* Animated crayon chickens — no background, drop into any element.
 *
 *   const hen     = new Hen(document.getElementById('box'), { height: 220 });
 *   const rooster = new Rooster(document.getElementById('box'), { height: 260 });
 *   const black   = new BlackRooster(document.getElementById('box'), { height: 260 });
 *   rooster.do('crow');    // 'walk' | 'peck' | 'scratch' | 'flutter' | 'idle' | 'crow' (roosters)
 *   hen.stop(); hen.start(); hen.destroy();
 *
 * Needs the rig file(s) for the birds you use (js/hen-rig.js, js/rooster-rig.js, js/black-rooster-rig.js)
 * plus css/chickens.css.
 */
(function () {
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => (t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

  const DEFAULTS = {
    height: 220,          // on-screen height of the hen in px
    wander: true,         // pick behaviours on her own
    roam: true,           // walk back and forth across the container
    holes: true,          // scratching leaves a hole
    dirt: true,           // dirt/feather particles
    clucks: true,         // "bok!" speech bubbles
    weights: null,        // behaviour mix; defaults depend on the bird (see WEIGHTS)
  };

  const WEIGHTS = {
    hen:     { walk: .38, peck: .2, scratch: .2, flutter: .1, idle: .12 },
    rooster: { walk: .34, peck: .14, scratch: .14, flutter: .08, idle: .14, crow: .16 },
    'black-rooster': { walk: .3, peck: .14, scratch: .14, flutter: .08, idle: .18, crow: .16 },
  };
  const CALLS = {
    hen: ['bok!', 'bok bok!', 'bawk!', 'b-gawk!', 'cluck'],
    rooster: ['bok!', 'buk-buk!', 'bawk!', 'hmm-buk'],
    'black-rooster': ['bok!', 'buk-buk!', 'bawk!', 'hmph'],
  };

  class Bird {
    constructor(container, opts = {}) {
      const RIG = opts.rig;
      if (!RIG) throw new Error('Bird: no rig — load hen-rig.js / rooster-rig.js first');
      this.RIG = RIG; this.kind = RIG.bird;
      this.o = Object.assign({}, DEFAULTS, opts);
      const base = WEIGHTS[this.kind] || (RIG.canCrow ? WEIGHTS.rooster : WEIGHTS.hen);   // unknown birds: rooster if it can crow
      this.o.weights = Object.assign({}, base, opts.weights || {});
      if (!RIG.canCrow) delete this.o.weights.crow;
      const last = kind => RIG.neck.filter(f => f.kind === kind).pop();
      this.PECK = last('peck'); this.CROW = last('crow');     // deepest frames of each kind
      this.box = container;
      if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
      this.FOOT = { x: RIG.foot[0], y: RIG.foot[1] };    // where the bird stands, in rig px

      this.el = document.createElement('div'); this.el.className = 'hen';
      Object.assign(this.el.style, { width: RIG.W + 'px', height: RIG.H + 'px', transformOrigin: `${this.FOOT.x}px ${this.FOOT.y}px` });
      this.rig = document.createElement('div'); this.rig.className = 'hen-rig';
      Object.assign(this.rig.style, { width: RIG.W + 'px', height: RIG.H + 'px', transformOrigin: `${this.FOOT.x - 50}px ${this.FOOT.y}px` });
      this.el.appendChild(this.rig);

      const byName = Object.fromEntries(RIG.parts.map(p => [p.name, p]));
      this.p = {}; this.neck = []; this.neckOn = -1;
      for (const name of ['legF', 'tail', 'bodyBack', 'NECK', 'wing', 'legN']) {
        if (name === 'NECK') {
          for (const f of RIG.neck) {
            const im = this._img(f.src, f.x, f.y, f.w, f.h); im.style.visibility = 'hidden';
            this.rig.appendChild(im); this.neck.push(im);
          }
          continue;
        }
        const part = byName[name];
        const im = this._img(part.src, part.x, part.y, part.w, part.h);
        im.style.transformOrigin = `${part.px - part.x}px ${part.py - part.y}px`;
        this.rig.appendChild(im); this.p[name] = im;
      }
      this.shadow = document.createElement('div'); this.shadow.className = 'hen-shadow';
      container.appendChild(this.shadow); container.appendChild(this.el);

      this.particles = [];
      this.pose = { head: 0, headX: 0, headY: 0, wing: 0, tail: 0, legN: 0, legF: 0, tilt: 0, lift: 0, bob: 0 };
      this.dir = 1;                 // 1 = facing left (as drawn), -1 = facing right
      this.task = null; this.queue = [];
      this.nextBok = rand(3, 10);
      this.time = 0;
      this._measure();
      this.x = opts.x !== undefined ? opts.x : rand(this.minX, this.maxX);   // starting spot (px in the box)
      this._ro = new ResizeObserver(() => this._measure()); this._ro.observe(container);
      this.start();
    }

    _img(src, x, y, w, h) {
      const im = new Image(); im.src = new URL(src, this.RIG.base || document.baseURI).href; im.draggable = false; im.alt = '';
      Object.assign(im.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
      return im;
    }
    _measure() {
      this.W = this.box.clientWidth; this.H = this.box.clientHeight;
      this.s = this.o.height / (this.FOOT.y - 10);        // rig px -> screen px
      this.y = this.H - 8;                                // feet near the bottom of the box
      const m = 160 * this.s;
      this.minX = Math.min(m, this.W / 2); this.maxX = Math.max(this.W - m, this.W / 2);
      if (this.x !== undefined) this.x = Math.max(this.minX, Math.min(this.maxX, this.x));
    }

    /* ---- public API ---- */
    start() { if (this._raf) return; this._last = performance.now(); this._raf = requestAnimationFrame(t => this._frame(t)); }
    stop() { cancelAnimationFrame(this._raf); this._raf = null; }
    do(type, extra = {}) { this.queue = [Object.assign({ type }, this._defaults(type), extra)]; this.task = null; }
    destroy() {
      this.stop(); this._ro.disconnect();
      this.el.remove(); this.shadow.remove(); this.particles.forEach(p => p.el.remove());
      this.box.querySelectorAll('.hen-hole').forEach(h => h.remove());
    }

    /* ---- behaviour ---- */
    _defaults(type) {
      if (type === 'walk') return { tx: this.o.roam ? rand(this.minX, this.maxX) : this.x };
      if (type === 'peck') return { n: 2 + Math.floor(rand(0, 3)) };
      if (type === 'idle') return { dur: rand(1.2, 2.8) };
      if (type === 'crow') return { dur: 2.4 };
      return {};
    }
    _think() {
      if (!this.o.wander) { this.queue.push({ type: 'idle', dur: 1.5 }); return; }
      const w = this.o.weights, total = Object.values(w).reduce((a, b) => a + b, 0);
      let r = Math.random() * total, type = 'idle';
      for (const k in w) { if ((r -= w[k]) <= 0) { type = k; break; } }
      if (type === 'walk' && !this.o.roam) type = 'peck';
      if (type === 'crow' && !this.RIG.canCrow) type = 'idle';
      this.queue.push(Object.assign({ type }, this._defaults(type)));
      if (type === 'scratch') this.queue.push({ type: 'peck', n: 3, atHole: true });
    }
    _begin(T) {
      this.task = T; T.t = 0;
      if (T.type === 'walk' && Math.abs(T.tx - this.x) > 4) this.dir = T.tx < this.x ? 1 : -1;
      if (T.type === 'scratch') T.dur = rand(1.6, 2.6);
      if (T.type === 'peck') T.dur = T.n * .55 + .2;
      if (T.type === 'flutter') {
        T.dur = 1.3; T.x0 = this.x;
        let tx = this.x - this.dir * rand(120, 220) * this.s * 1.5;
        if (!this.o.roam) tx = this.x;
        tx = Math.max(this.minX, Math.min(this.maxX, tx));
        if (tx > this.maxX - 1 || tx < this.minX + 1) tx = this.x + this.dir * rand(80, 160) * this.s;
        T.dx = Math.max(this.minX, Math.min(this.maxX, tx)) - this.x;
        if (Math.abs(T.dx) > 2) this.dir = T.dx < 0 ? 1 : -1;
      }
    }

    _frame(t) {
      const dt = Math.min(.05, (t - this._last) / 1000); this._last = t; this.time += dt;
      this._update(dt);
      for (let i = this.particles.length - 1; i >= 0; i--)
        if (!this.particles[i].step(dt)) { this.particles[i].el.remove(); this.particles.splice(i, 1); }
      this._raf = requestAnimationFrame(tt => this._frame(tt));
    }

    _update(dt) {
      if (!this.task) { if (!this.queue.length) this._think(); this._begin(this.queue.shift()); }
      const T = this.task; T.t += dt;
      const P = this.pose;
      const g = { head: 0, headX: 0, headY: 0, wing: 0, tail: Math.sin(this.time * 1.3) * 2, legN: 0, legF: 0, tilt: 0, lift: 0, bob: 0 };
      let done = false;

      if (T.type === 'walk') {
        const d = T.tx - this.x;
        if (Math.abs(d) < 3) done = true;
        else {
          const sp = 150 * this.s * 1.4;
          this.x += Math.sign(d) * Math.min(Math.abs(d), sp * dt);
          T.phase = (T.phase || 0) + dt * 8;
          const c = Math.cos(T.phase);
          const G = this.RIG.gait;
          g.legN = G.nOff + G.nAmp * c; g.legF = G.fOff + G.fAmp * c;
          g.bob = Math.abs(Math.sin(T.phase)) * 10;
          const saw = (T.phase / (2 * Math.PI)) % 1;      // head holds, then snaps forward
          g.headX = (saw < .5 ? -saw * 2 : -(1 - saw) * 2) * -18 - 8; g.head = -4; g.tilt = -3;
        }
      } else if (T.type === 'peck') {
        if (T.t >= T.dur) done = true;
        const local = (T.t % .55) / .55;
        const dip = local < .45 ? ease(local / .45) : 1 - ease((local - .45) / .55);
        const lean = Math.min(1, T.t / .25) * Math.max(0, Math.min(1, (T.dur - T.t) / .25));
        const v = .4 * lean + .3 * dip;
        const K = this.PECK;     // v runs 0..0.7, matching the deepest peck frame at 0.7
        g.tilt = -22 * lean; g.head = K.a * v / .7; g.headY = K.hy * v / .7; g.headX = K.hx * v / .7; g.tail = 6 * lean;
        if (T.atHole && dip > .9 && Math.random() < .15) this._dirt(this._pt('beak'), 2, .4);
      } else if (T.type === 'scratch') {
        if (T.t >= T.dur) done = true;
        const f = (T.t * 2.4) % 1, which = Math.floor(T.t * 2.4) % 2;
        const kick = f < .35 ? ease(f / .35) : 1 - ease((f - .35) / .65);
        if (which === 0) g.legF = -38 * kick; else g.legN = -42 * kick;
        g.tilt = -8; g.head = -12; g.headY = 16; g.tail = 5;
        if (f < .3 && Math.random() < .5) this._dirt(which === 0 ? this._pt('footF') : this._pt('footN'), 2, 1);
        if (this.o.holes) { if (!T.hole) T.hole = this._hole(this._pt('hole').x, this.y + 4); T.hole.grow(dt); }
      } else if (T.type === 'flutter') {
        const k = Math.min(1, T.t / T.dur); if (k >= 1) done = true;
        this.x = T.x0 + T.dx * ease(k);
        g.lift = Math.sin(k * Math.PI) * 190 * this.s;
        g.wing = -40 - 38 * Math.sin(T.t * 34);
        g.legN = this.RIG.flutterLegs.legN; g.legF = this.RIG.flutterLegs.legF; g.tilt = -6 + 10 * k; g.head = 8; g.headY = -6; g.tail = -8;
        if (Math.random() < .12) this._feather();
        if (k > .9 && !T.dust) { T.dust = true; this._dirt(this._pt('belly'), 8, .8); }
      } else if (T.type === 'crow') {
        if (T.t >= T.dur) done = true;
        const up = Math.min(1, T.t / .45) * Math.max(0, Math.min(1, (T.dur - T.t) / .35));
        const shake = up > .95 ? Math.sin(T.t * 40) * 1.5 : 0;
        const K = this.CROW;
        g.head = K.a * up + shake; g.headX = K.hx * up; g.headY = K.hy * up;
        g.tilt = 4 * up; g.wing = -14 * up - (up > .95 ? 6 * Math.abs(Math.sin(T.t * 18)) : 0); g.tail = -4 * up;
        if (up > .9 && !T.said) { T.said = true; this._say('cock-a-doodle-doo!', 1900); }
      } else { // idle
        if (T.t >= (T.dur || 1.5)) done = true;
        const look = Math.sin(T.t * 3.1) > .2;
        g.head = look ? 8 : -4; g.headY = look ? -6 : 0; g.tail = Math.sin(T.t * 4) * 4;
      }

      const a = 1 - Math.exp(-dt * (T.type === 'idle' ? 10 : 30));
      for (const k in P) P[k] = lerp(P[k], g[k], a);
      if (done) this.task = null;

      if (this.o.clucks && (this.nextBok -= dt) < 0) {
        this.nextBok = rand(6, 16); this._say(pick(CALLS[this.kind] || (this.RIG.canCrow ? CALLS.rooster : CALLS.hen)));
      }
      this._render();
    }

    _render() {
      const P = this.pose, s = this.s, F = this.FOOT;
      this.el.style.transform = `translate(${this.x - F.x}px, ${this.y - F.y - P.lift - P.bob * s}px) scale(${s * this.dir}, ${s})`;
      this.rig.style.transform = `rotate(${P.tilt}deg)`;
      let best = 0, bd = 1e9;
      this.RIG.neck.forEach((f, i) => {
        const d = Math.abs(f.a - P.head) / 8 + Math.abs(f.hx - P.headX) / 7 + Math.abs(f.hy - P.headY) / 12;
        if (d < bd) { bd = d; best = i; }
      });
      if (best !== this.neckOn) {
        if (this.neckOn >= 0) this.neck[this.neckOn].style.visibility = 'hidden';
        this.neck[best].style.visibility = 'visible'; this.neckOn = best;
      }
      this.p.wing.style.transform = `rotate(${P.wing * (this.RIG.wingSign || 1) * (this.RIG.wingScale || 1)}deg)`;
      this.p.tail.style.transform = `rotate(${P.tail}deg)`;
      this.p.legN.style.transform = `rotate(${P.legN}deg)`;
      this.p.legF.style.transform = `rotate(${P.legF}deg)`;
      const sw = 300 * s * Math.max(.3, 1 - P.lift / (300 * s)), sh = 46 * s;
      Object.assign(this.shadow.style, { width: sw + 'px', height: sh + 'px', left: (this.x - sw / 2 - 10 * s * this.dir) + 'px',
        top: (this.y - sh / 2 + 6 * s) + 'px', opacity: Math.max(0, 1 - P.lift / (250 * s)) });
    }

    /* ---- extras ---- */
    _pt(name) { const p = this.RIG.points[name]; return this._world(p[0], p[1]); }
    _world(rx, ry) { return { x: this.x + (rx - this.FOOT.x) * this.s * this.dir, y: this.y + (ry - this.FOOT.y) * this.s - this.pose.lift }; }
    _say(txt, ms = 1100) {
      const b = document.createElement('div'); b.className = 'hen-bok'; b.textContent = txt;
      const p = this._pt('bubble'); b.style.left = (p.x - 20) + 'px'; b.style.top = (p.y - 40) + 'px';
      this.box.appendChild(b);
      setTimeout(() => { b.style.opacity = 0; b.style.transform = 'translateY(-14px)'; }, ms);
      setTimeout(() => b.remove(), ms + 500);
    }
    _hole(x, y) {
      const el = document.createElement('div'); el.className = 'hen-hole'; this.box.insertBefore(el, this.shadow);
      const s = this.s, h = { size: 4, max: 140 * s,
        grow(dt) { this.size = Math.min(this.max, this.size + dt * 60 * s); this.draw(); },
        draw() { Object.assign(el.style, { width: this.size + 'px', height: this.size * .38 + 'px', left: (x - this.size / 2) + 'px', top: (y - this.size * .19) + 'px' }); } };
      h.draw();
      setTimeout(() => { el.style.opacity = 0; setTimeout(() => el.remove(), 4200); }, 25000);
      return h;
    }
    _dirt(p, n, power) {
      if (!this.o.dirt) return;
      for (let i = 0; i < n; i++) this.particles.push(new Dirt(this.box, p.x, p.y, this.dir * rand(60, 200) * power, -rand(80, 220) * power, this.y));
    }
    _feather() { if (this.o.dirt) { const p = this._pt('feather'); this.particles.push(new Feather(this.box, p.x, p.y, this.y)); } }
  }

  class Dirt {
    constructor(box, x, y, vx, vy, floor) {
      Object.assign(this, { x, y, vx, vy, floor: floor + rand(-4, 6), life: 3 });
      this.el = document.createElement('div'); this.el.className = 'hen-dirt';
      const sz = rand(3, 7);
      Object.assign(this.el.style, { width: sz + 'px', height: sz * .8 + 'px', background: pick(['#8c5428', '#a0643a', '#6b3d1d', '#b87a4a']) });
      box.appendChild(this.el);
    }
    step(dt) {
      if (this.y < this.floor || this.vy < 0) { this.vy += 700 * dt; this.x += this.vx * dt; this.y += this.vy * dt; }
      else { this.y = this.floor; this.life -= dt; }
      this.el.style.transform = `translate(${this.x}px, ${this.y}px)`; this.el.style.opacity = Math.min(1, this.life);
      return this.life > 0;
    }
  }
  class Feather {
    constructor(box, x, y, floor) {
      Object.assign(this, { x, y, floor: floor + rand(-6, 4), t: rand(0, 6), life: 4 });
      this.el = document.createElement('div'); this.el.className = 'hen-feather';
      this.el.style.background = pick(['#d1743a', '#e19f5f', '#c4632d', '#e7be9b']); box.appendChild(this.el);
    }
    step(dt) {
      this.t += dt;
      if (this.y < this.floor) { this.y += 38 * dt; this.x += Math.sin(this.t * 3) * 40 * dt; } else this.life -= dt;
      this.el.style.transform = `translate(${this.x}px, ${this.y}px) rotate(${Math.sin(this.t * 3) * 40}deg)`;
      this.el.style.opacity = Math.min(.85, this.life);
      return this.life > 0;
    }
  }

  class Hen extends Bird { constructor(box, opts = {}) { super(box, Object.assign({ rig: window.HEN_RIG }, opts)); } }
  class Rooster extends Bird { constructor(box, opts = {}) { super(box, Object.assign({ rig: window.ROOSTER_RIG }, opts)); } }
  class BlackRooster extends Bird { constructor(box, opts = {}) { super(box, Object.assign({ rig: window.BLACK_ROOSTER_RIG }, opts)); } }
  // your hand-drawn birds
  class YellowHen extends Bird { constructor(box, opts = {}) { super(box, Object.assign({ rig: window.YELLOW_HEN_RIG }, opts)); } }
  class BlueBlackRooster extends Bird { constructor(box, opts = {}) { super(box, Object.assign({ rig: window.BLUE_BLACK_ROOSTER_RIG }, opts)); } }
  class BlueRooster extends Bird { constructor(box, opts = {}) { super(box, Object.assign({ rig: window.BLUE_ROOSTER_RIG }, opts)); } }
  class LacedHen extends Bird { constructor(box, opts = {}) { super(box, Object.assign({ rig: window.LACED_HEN_RIG }, opts)); } }
  Object.assign(window, { Bird, Hen, Rooster, BlackRooster, YellowHen, BlueBlackRooster, BlueRooster, LacedHen });
})();
