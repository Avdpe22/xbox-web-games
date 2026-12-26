/* Tremor Yard: physics and rules. No drawing here, so it can also run in Node for tests. */
(function (root) {
  /* One unit is 40 mm of the 3D Builds model, so every size below is the CAD size divided by 40.
     PACE runs the world faster than the clock: small toys fall fast, and that is what gives them weight. */
  const UNIT = 40, PLATE_R = 1.725, PLATE_H = 0.225, FLOOR_Y = -1.075, G = 14, DT = 1 / 60, PACE = 2, SUB = 3;
  const S2 = Math.SQRT1_2;
  const qAxis = (x, y, z, a) => { const s = Math.sin(a / 2); return { x: x * s, y: y * s, z: z * s, w: Math.cos(a / 2) }; };
  const qMul = (a, b) => ({
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z });
  const qRot = (q, v) => {
    const tx = 2 * (q.y * v.z - q.z * v.y), ty = 2 * (q.z * v.x - q.x * v.z), tz = 2 * (q.x * v.y - q.y * v.x);
    return { x: v.x + q.w * tx + q.y * tz - q.z * ty, y: v.y + q.w * ty + q.z * tx - q.x * tz, z: v.z + q.w * tz + q.x * ty - q.y * tx };
  };
  const ID = { x: 0, y: 0, z: 0, w: 1 }, UP = qAxis(0, 0, 1, Math.PI / 2), SIDE = qAxis(1, 0, 0, Math.PI / 2);

  /* Every piece is centred on its own bounding box. Sizes are full width, height, depth.
     parts: collision shapes. turns: the ways a player can tip it. */
  const box = (w, h, d, x = 0, y = 0, z = 0, a = 0) => ({ k: 'box', w, h, d, x, y, z, a });
  const PIECES = {
    beam:   { name: 'Beam', color: 0xf0705a, size: [2.4, 0.4, 0.6], parts: [box(2.4, 0.4, 0.6)], turns: [ID, SIDE, UP] },
    column: { name: 'Column', color: 0xe0a526, size: [0.7, 1.6, 0.7], parts: [{ k: 'cyl', r: 0.35, h: 1.6 }], turns: [ID, UP] },
    arch:   { name: 'Arch', color: 0x8fd6b4, size: [2.4, 1.2, 0.6],
              parts: [box(0.5, 1.2, 0.6, -0.95), box(0.5, 1.2, 0.6, 0.95), box(1.4, 0.5, 0.6, 0, 0.35)], turns: [ID, SIDE, qAxis(0, 0, 1, Math.PI)] },
    wedge:  { name: 'Wedge', color: 0x8a4a7d, size: [1.6, 0.8, 0.6],
              parts: [{ k: 'hull', pts: [-1, 1].flatMap(d => [[-0.8, -0.4], [0.8, -0.4], [0.8, 0.4], [0.725, 0.4], [-0.8, -0.3]].flatMap(([x, y]) => [x, y, d * 0.3])) }],
              turns: [ID, UP, SIDE] },
    brace:  { name: 'Cross-brace', color: 0x8a4a7d, size: [2, 1.6, 0.6],
              parts: [box(2, 0.225, 0.6, 0, 0.6875), box(2, 0.225, 0.6, 0, -0.6875), box(2.1, 0.225, 0.6, 0, 0, 0, 0.695), box(2.1, 0.225, 0.6, 0, 0, 0, -0.695)], turns: [ID, SIDE, UP] },
    can:    { name: 'Paint can', color: 0xf3e6cc, size: [0.9, 0.8, 0.9], parts: [{ k: 'cyl', r: 0.45, h: 0.8 }], turns: [ID] },
  };
  const ORDER = ['beam', 'column', 'arch', 'wedge', 'brace', 'can'];

  /* ref is a known answer for each job: [piece, tip, eighth turns, x, z]. The tests build it and shake it. */
  const door = [['column', 0, 0, -0.75, 0], ['column', 0, 0, 0.75, 0], ['beam', 0, 0, 0, 0]];
  const storey = [['brace', 0, 0, 0, -0.75], ['brace', 0, 0, 0, 0.75], ['beam', 0, 2, -0.5, 0], ['beam', 0, 2, 0.5, 0]];
  const JOBS = [
    { name: 'First footing', tip: 'Two columns and a beam make a doorway. Lay the beam across the top.',
      goal: { type: 'height', h: 1.875 }, mag: 1.5, par: 3, stock: { column: 3, beam: 2 }, ref: door },
    { name: 'Upper deck', tip: 'Build one storey, then build the same thing on its roof.',
      goal: { type: 'height', h: 3.75 }, mag: 1.5, par: 6, stock: { column: 5, beam: 3 }, ref: [...door, ...door] },
    { name: 'Lid on', tip: 'Keep the paint can above the line. Cross-braces stand steadier than columns.',
      goal: { type: 'can', h: 1.875 }, mag: 4, par: 5, stock: { brace: 2, beam: 3, column: 1, can: 1 },
      ref: [...storey.slice(0, 2), ['beam', 0, 2, -0.25, 0], ['beam', 0, 2, 0.5, 0], ['can', 0, 0, 0, 0]] },
    { name: 'Wet paint', tip: 'Nothing may touch the spilled paint, but the can has to sit high above it.',
      goal: { type: 'can', h: 1.5 }, pit: 0.6, mag: 3.5, par: 4, stock: { arch: 2, beam: 2, wedge: 2, can: 1 },
      ref: [['arch', 0, 0, 0, -0.5], ['arch', 0, 0, 0, 0.5], ['beam', 0, 2, 0, 0], ['can', 0, 0, 0, 0]] },
    { name: 'Slope off', tip: 'No columns today. Stack arches crosswise and wedge the top.',
      goal: { type: 'height', h: 3 }, mag: 5, par: 5, stock: { arch: 4, wedge: 4 },
      ref: [['arch', 0, 0, 0, -0.75], ['arch', 0, 0, 0, 0.75], ['arch', 0, 2, -0.5, 0], ['arch', 0, 2, 0.5, 0], ['wedge', 0, 0, 0, 0]] },
    { name: 'Crossed fingers', tip: 'Face the braces different ways so the tower resists shaking from every side.',
      goal: { type: 'height', h: 3.75 }, mag: 5.5, par: 7, stock: { brace: 4, beam: 4, column: 2 },
      ref: [...storey, ['brace', 0, 2, -0.5, 0], ['brace', 0, 2, 0.5, 0], ['beam', 0, 0, 0, 0]] },
    { name: 'Rooftop paint', tip: 'Spilled paint below, paint can on the roof. Go wide before you go up.',
      goal: { type: 'can', h: 3.5 }, pit: 0.65, mag: 4.5, par: 8, stock: { arch: 2, brace: 2, beam: 4, column: 2, can: 1 },
      ref: [['arch', 0, 0, 0, -0.75], ['arch', 0, 0, 0, 0.75], ['beam', 0, 2, -0.5, 0], ['beam', 0, 2, 0.5, 0], ['brace', 0, 2, -0.5, 0], ['brace', 0, 2, 0.5, 0], ['beam', 0, 0, 0, 0], ['can', 0, 0, 0, 0]] },
    { name: 'The long rattle', tip: 'Every piece is yours. Heavy and wide at the bottom, light at the top.',
      goal: { type: 'height', h: 5.75 }, mag: 5.5, par: 11, stock: { beam: 7, column: 4, arch: 2, wedge: 2, brace: 6 },
      ref: [...storey, ['brace', 0, 2, -0.5, 0], ['brace', 0, 2, 0.5, 0], ['beam', 0, 0, 0, -0.5], ['beam', 0, 0, 0, 0.5], ['brace', 0, 0, 0, -0.5], ['brace', 0, 0, 0, 0.5], ['beam', 0, 2, 0, 0]] },
  ];

  class Sim {
    constructor(R) {
      this.R = R;
      this.world = new R.World({ x: 0, y: -G, z: 0 });
      this.world.timestep = DT * PACE / SUB;
      this.world.numSolverIterations = 8;
      this.plate = this.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -PLATE_H / 2, 0));
      this.world.createCollider(R.ColliderDesc.cylinder(PLATE_H / 2, PLATE_R).setFriction(0.9), this.plate);
      const still = this.world.createRigidBody(R.RigidBodyDesc.fixed());
      const solid = (d, x, y, z, f = 0.6) => this.world.createCollider(d.setTranslation(x, y, z).setFriction(f), still);
      const half = 0.425, mid = FLOOR_Y + half;                                  // the housing, 34 mm tall
      solid(R.ColliderDesc.cuboid(15, 0.375, 10), 0, FLOOR_Y - 0.375, 0);        // table top, 120 x 80 cm
      solid(R.ColliderDesc.cylinder(half, 2), 0, mid, 0); solid(R.ColliderDesc.cylinder(half, 0.775), 0, mid, -2.525);
      solid(R.ColliderDesc.cuboid(1.425, half, 1.475), 1.425, mid, 0.725); solid(R.ColliderDesc.cylinder(0.12, 0.48), 0, -0.1, -2.525);
      this.knob = this.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(2.4, 0.09, 0.1));
      this.world.createCollider(R.ColliderDesc.cuboid(0.18, 0.3, 0.4), this.knob);
      this.pieces = []; this.t = 0; this.mag = 0; this.hits = 0;
      this.world.step();
    }
    static rot(type, tip, yaw) { return qMul(qAxis(0, 1, 0, yaw * Math.PI / 4), PIECES[type].turns[tip % PIECES[type].turns.length]); }
    shapeOf(p) {
      const R = this.R;
      if (p.k === 'box') return new R.Cuboid(p.w / 2, p.h / 2, p.d / 2);
      if (p.k === 'cyl') return new R.Cylinder(p.h / 2, p.r);
      return new R.ConvexPolyhedron(new Float32Array(p.pts), null);
    }
    corners(p) {
      const out = [];
      if (p.k === 'hull') for (let i = 0; i < p.pts.length; i += 3) out.push({ x: p.pts[i], y: p.pts[i + 1], z: p.pts[i + 2] });
      else {
        const w = (p.w || p.r * 2) / 2, h = p.h / 2, d = (p.d || p.r * 2) / 2, r = qAxis(0, 0, 1, p.a || 0);
        for (const a of [-w, w]) for (const b of [-h, h]) for (const c of [-d, d]) {
          const v = qRot(r, { x: a, y: b, z: c }); out.push({ x: v.x + (p.x || 0), y: v.y + (p.y || 0), z: v.z + (p.z || 0) });
        }
      }
      return out;
    }
    /* Drops a piece straight down until it touches something. pit is the wet patch radius, if any. */
    rest(type, tip, yaw, x, z, pit) {
      const q = Sim.rot(type, tip, yaw), parts = PIECES[type].parts, top = 14;
      let fall = Infinity, low = Infinity;
      for (const p of parts) {
        const o = qRot(q, { x: p.x || 0, y: p.y || 0, z: p.z || 0 });
        const r = p.a ? qMul(q, qAxis(0, 0, 1, p.a)) : q;
        const hit = this.world.castShape({ x: x + o.x, y: top + o.y, z: z + o.z }, r, { x: 0, y: -1, z: 0 }, this.shapeOf(p), 0, 40, true);
        if (hit) fall = Math.min(fall, hit.time_of_impact ?? hit.toi);
        for (const c of this.corners(p)) low = Math.min(low, qRot(q, c).y);
      }
      const y = top - fall + 0.004;
      let ok = fall < Infinity && y + low > -0.05, why = ok ? '' : 'off';
      if (ok && pit && y + low < 0.08) {
        for (const p of parts) {
          const cs = this.corners(p).map(c => qRot(q, c));
          if (y + Math.min(...cs.map(c => c.y)) > 0.08) continue;
          if (this.nearCentre(p, q, x, z) < pit) { ok = false; why = 'wet'; }
        }
      }
      return { x, y, z, q, ok, why };
    }
    nearCentre(p, q, x, z) {
      let best = Infinity;                       // sample the footprint; plenty for a round patch
      const cs = this.corners(p), lo = { x: 1e9, y: 1e9, z: 1e9 }, hi = { x: -1e9, y: -1e9, z: -1e9 };
      for (const c of cs) for (const k of 'xyz') { lo[k] = Math.min(lo[k], c[k]); hi[k] = Math.max(hi[k], c[k]); }
      for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) for (let l = 0; l <= 8; l++) {
        const v = qRot(q, { x: lo.x + (hi.x - lo.x) * i / 8, y: lo.y + (hi.y - lo.y) * j / 8, z: lo.z + (hi.z - lo.z) * l / 8 });
        best = Math.min(best, Math.hypot(v.x + x, v.z + z));
      }
      return best;
    }
    add(type, pos, q) {
      const R = this.R, P = PIECES[type];
      const body = this.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setRotation(q).setLinearDamping(0.03).setAngularDamping(0.1));
      for (const p of P.parts) {
        const d = p.k === 'box' ? R.ColliderDesc.cuboid(p.w / 2, p.h / 2, p.d / 2) : p.k === 'cyl' ? R.ColliderDesc.cylinder(p.h / 2, p.r) : R.ColliderDesc.convexHull(new Float32Array(p.pts));
        d.setTranslation(p.x || 0, p.y || 0, p.z || 0).setFriction(0.7).setRestitution(0.12).setDensity(type === 'can' ? 0.6 : 1);
        if (p.a) d.setRotation(qAxis(0, 0, 1, p.a));
        this.world.createCollider(d, body);
      }
      const piece = { type, body, vx: 0, vy: 0, vz: 0 };
      this.pieces.push(piece);
      this.world.updateSceneQueries ? this.world.updateSceneQueries() : this.world.propagateModifiedBodyPositionsToColliders();
      return piece;
    }
    remove(piece) { this.world.removeRigidBody(piece.body); this.pieces.splice(this.pieces.indexOf(piece), 1); }
    clear() { while (this.pieces.length) this.remove(this.pieces[0]); }
    save() { return this.pieces.map(p => ({ type: p.type, p: { ...p.body.translation() }, q: { ...p.body.rotation() } })); }
    load(list) { this.clear(); this.stopPlate(); for (const s of list) this.add(s.type, s.p, s.q); }
    stopPlate() {
      this.mag = 0; this.t = 0;
      this.plate.setTranslation({ x: 0, y: -PLATE_H / 2, z: 0 }, true); this.plate.setRotation(ID, true);
    }
    /* Ground motion for a given magnitude, 0 to 10. Two mismatched rhythms per axis, plus lift and twist when strong. */
    step(mag) {
      this.mag += (mag - this.mag) * 0.08; if (this.mag < 0.01) this.mag = 0;
      this.knob.setNextKinematicTranslation({ x: 2.4, y: 0.09, z: 0.1 + this.mag * 0.14 });
      this.hits = 0;
      for (let k = 0; k < SUB; k++) this.sub(DT * PACE / SUB);
    }
    sub(dt) {
      const m = this.mag;
      if (m > 0) {
        this.t += dt; const t = this.t, a = 0.0042 * Math.pow(m, 1.45), lift = Math.max(0, m - 5) * 0.003, tw = Math.max(0, m - 3) * 0.0022;
        this.plate.setNextKinematicTranslation({
          x: a * (Math.sin(t * 13) + 0.7 * Math.sin(t * 8.3 + 1)), y: -PLATE_H / 2 + lift * Math.sin(t * 19),
          z: a * (0.9 * Math.sin(t * 11.2 + 2) + 0.7 * Math.sin(t * 7.1)) });
        this.plate.setNextKinematicRotation(qAxis(0, 1, 0, tw * Math.sin(t * 6.1)));
      } else if (this.t) { this.t = 0; this.plate.setNextKinematicTranslation({ x: 0, y: -PLATE_H / 2, z: 0 }); this.plate.setNextKinematicRotation(ID); }
      this.world.step();
      for (const p of this.pieces) {             // biggest sudden change of speed, used for the clack sound
        const v = p.body.linvel(), d = Math.hypot(v.x - p.vx, v.y - p.vy, v.z - p.vz); if (d > 0.9) this.hits = Math.max(this.hits, d);
        p.vx = v.x; p.vy = v.y; p.vz = v.z;
        if (v.y < -1 && p.body.translation().y < -12) { p.body.setBodyType(this.R.RigidBodyType.Fixed, false); }   // off the table: stop tracking it
      }
    }
    fallen(p) { return p.body.translation().y < -0.12; }
    top(p) {
      const t = p.body.translation(), q = p.body.rotation(); let y = -9;
      for (const part of PIECES[p.type].parts) for (const c of this.corners(part)) y = Math.max(y, qRot(q, c).y);
      return t.y + y;
    }
    height() {
      let h = 0;
      for (const p of this.pieces) if (!this.fallen(p) && Math.abs(p.body.linvel().y) < 2.5) h = Math.max(h, this.top(p));
      return h;
    }
    goalValue(goal) {
      if (goal.type === 'height') return this.height();
      const can = this.pieces.find(p => p.type === 'can');
      return can && !this.fallen(can) ? Math.max(0, can.body.translation().y - 0.4) : 0;    // underside of the can
    }
    goalMet(goal) { return this.goalValue(goal) >= goal.h - 0.03; }
  }
  root.TY = { Sim, PIECES, ORDER, JOBS, UNIT, PLATE_R, PLATE_H, FLOOR_Y, DT, qAxis, qMul, qRot };
})(typeof window !== 'undefined' ? window : globalThis);
