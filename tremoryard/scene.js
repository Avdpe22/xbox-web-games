/* Everything you see in 3D.
   The toy, lever and pieces are the 3D Builds model (assets/meshes.js). The room is a path-traced panorama that also lights the scene.
   Each frame: soft-shadowed scene (HDR, 4x MSAA) -> contact shading -> focus blur -> glow -> film look.
   If frames run long, resolution drops first, then focus blur, then glow, then the wide shadow filter. */
window.TYScene = (function () {
  const T = window.THREE, { PIECES, PLATE_H, FLOOR_Y } = TY, A = window.TY_ASSET, SKY = 6;
  const canvas = document.getElementById('view');

  /* ---- soft shadows: contact-hardening filter in place of three's fixed blur. radius carries the light's size. ---- */
  T.ShaderChunk.shadowmap_pars_fragment = T.ShaderChunk.shadowmap_pars_fragment.replace(/float getShadow\([\s\S]*?\n\t}\n(?=\s*vec2 cubeToUV)/, `
	float tyNoise() { return fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ); }
	float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
		shadowCoord.xyz /= shadowCoord.w; shadowCoord.z += shadowBias;
		if ( shadowCoord.x <= 0.0 || shadowCoord.x >= 1.0 || shadowCoord.y <= 0.0 || shadowCoord.y >= 1.0 || shadowCoord.z > 1.0 ) return 1.0;
		float size = abs( shadowRadius ), px = 1.0 / shadowMapSize.x, turn = tyNoise() * 6.2831853;
		if ( shadowRadius < 0.0 ) { float s = 0.0; for ( int i = 0; i < 4; i ++ ) { float a = turn + float( i ) * 1.5708; s += step( shadowCoord.z, unpackRGBAToDepth( texture2D( shadowMap, shadowCoord.xy + vec2( cos( a ), sin( a ) ) * px * 2.0 ) ) ); } return mix( 1.0, s * 0.25, shadowIntensity ); }
		float sum = 0.0, n = 0.0, reach = size * 0.16 + px * 2.0;
		for ( int i = 0; i < 10; i ++ ) { float r = sqrt( ( float( i ) + 0.5 ) / 10.0 ), a = turn + float( i ) * 2.3999632; float d = unpackRGBAToDepth( texture2D( shadowMap, shadowCoord.xy + vec2( cos( a ), sin( a ) ) * r * reach ) ); if ( d < shadowCoord.z - r * reach * 0.25 ) { sum += d; n += 1.0; } }
		if ( n < 0.5 ) return 1.0;
		float blur = clamp( ( shadowCoord.z - sum / n ) * size, px * 1.2, reach ), lit = 0.0;
		for ( int i = 0; i < 16; i ++ ) { float r = sqrt( ( float( i ) + 0.5 ) / 16.0 ), a = turn + float( i ) * 2.3999632; lit += step( shadowCoord.z - r * blur * 0.35, unpackRGBAToDepth( texture2D( shadowMap, shadowCoord.xy + vec2( cos( a ), sin( a ) ) * r * blur ) ) ); }
		return mix( 1.0, lit / 16.0, shadowIntensity );
	}
`);

  const renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap; renderer.toneMapping = T.NoToneMapping;
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(29, 16 / 9, 1, 140);
  let W = 1, H = 1, scale = 1, tier = 0;

  /* ---- assets ---- */
  const bytes = u => { const s = atob(u.slice(u.indexOf(',') + 1)), b = new Uint8Array(s.length); for (let i = 0; i < b.length; i++) b[i] = s.charCodeAt(i); return b; };
  const tex = (name, srgb, wrap) => { const t = new T.Texture(); t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace; if (wrap) t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; const i = new Image(); i.decode ? (i.src = A[name], waits.push(i.decode().then(() => { t.image = i; t.needsUpdate = true; }))) : (i.onload = () => { t.image = i; t.needsUpdate = true; }, i.src = A[name]); return t; };
  const waits = [];
  { // room light
    const b = bytes(A.env), n = 512 * 256, f = new Float32Array(n * 4);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 512; x++) { const i = (y * 512 + x) * 4, o = ((255 - y) * 512 + x) * 4, e = Math.pow(2, b[i + 3] - 128) / 255; f[o] = b[i] * e * 0.93; f[o + 1] = b[i + 1] * e; f[o + 2] = b[i + 2] * e * 1.28; f[o + 3] = 1; }
    const t = new T.DataTexture(f, 512, 256, T.RGBAFormat, T.FloatType); t.mapping = T.EquirectangularReflectionMapping; t.minFilter = t.magFilter = T.LinearFilter; t.needsUpdate = true;
    const g = new T.PMREMGenerator(renderer); scene.environment = g.fromEquirectangular(t).texture; scene.environmentIntensity = 0.92; g.dispose(); t.dispose();
  }
  { // the room itself, about two metres away
    const t = tex('room'); t.wrapS = T.RepeatWrapping; t.generateMipmaps = false; t.minFilter = T.LinearFilter;
    const m = new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, uniforms: { t: { value: t } }, vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: `uniform sampler2D t; varying vec3 d; void main(){ vec3 n = normalize(d); vec2 u = vec2(atan(n.z,n.x)/6.2831853+.5, asin(clamp(n.y,-1.,1.))/3.1415927+.5); gl_FragColor = vec4(pow(textureLod(t,u,0.).rgb,vec3(2.2))*${SKY.toFixed(1)},1.); }` });
    const s = new T.Mesh(new T.SphereGeometry(70, 64, 32), m); s.position.y = FLOOR_Y + 4; s.renderOrder = -1; scene.add(s);
  }

  /* ---- light: late sun through the window, and the wide soft window itself ---- */
  const sun = new T.SpotLight(0xffe4c2, 7.5, 0, 0.27, 0.05, 0); sun.position.set(-29, 21, -2); sun.target.position.set(0.4, 0.6, 0.3); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.camera.near = 22; sun.shadow.camera.far = 54; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.018; scene.add(sun, sun.target);
  { // window panes and a few leaves, thrown as soft light
    const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'); let seed = 5; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512); g.filter = 'blur(5px)'; g.fillStyle = '#fff'; g.translate(256, 256); g.rotate(-0.06); g.translate(-256, -256);
    for (const x of [-218, 100, 418]) for (const y of [-20, 352]) g.fillRect(x, y, 306, 360);   // the toy stands inside one pane of light
    g.filter = 'blur(7px)'; for (let i = 0; i < 90; i++) { const x = 408 + rnd() * 130, y = rnd() * 300; g.fillStyle = `rgba(20,24,8,${0.12 + rnd() * 0.3})`; g.beginPath(); g.ellipse(x, y, 7 + rnd() * 20, 4 + rnd() * 9, rnd() * 3, 0, 7); g.fill(); }
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.minFilter = t.magFilter = T.LinearFilter; t.generateMipmaps = false; sun.map = t;
  }
  const win = new T.DirectionalLight(0xeaf2ff, 1.25); win.position.set(-16, 15, -7); win.target.position.set(0, 1.5, 0); win.castShadow = true; win.shadow.mapSize.set(1024, 1024);
  Object.assign(win.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 6, far: 42 }); win.shadow.bias = -0.0015; win.shadow.normalBias = 0.04; scene.add(win, win.target);
  const SUN_SIZE = 0.13, WIN_SIZE = 1.15;

  /* ---- materials ---- */
  const grain = tex('plastic', false, true), split = m => { // one texture carries normal (RG) and roughness (B)
    m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', T.ShaderChunk.normal_fragment_maps.replaceAll('texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0', 'vec3( texture2D( normalMap, vNormalMapUv ).xy * 2.0 - 1.0, 1.0 )')).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * mix( 1.0, texture2D( roughnessMap, vRoughnessMapUv ).b / 0.36, 0.35 );'); }; m.customProgramCacheKey = () => 'split'; return m; };
  const plastic = (c, rough = 0.36, k = 0.3) => split(new T.MeshPhysicalMaterial({ color: c, roughness: rough, specularIntensity: 1, normalMap: grain, roughnessMap: grain, normalScale: new T.Vector2(k, k) }));
  const flat = (c, rough = 0.8) => new T.MeshStandardMaterial({ color: c, roughness: rough });
  const mesh = (g, m, x = 0, y = 0, z = 0, cast = true, get = true) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.castShadow = cast; o.receiveShadow = get; return o; };

  /* ---- 3D Builds geometry ---- */
  const GEO = {};
  for (const k in TY_MESH) { const d = TY_MESH[k], b = s => bytes(',' + s).buffer, g = new T.BufferGeometry(), f = s => { const a = new Int16Array(b(s)), o = new Float32Array(a.length); for (let i = 0; i < a.length; i++) o[i] = a[i] / 4000; return o; };
    g.setAttribute('position', new T.BufferAttribute(f(d.p), 3)); g.setAttribute('normal', new T.BufferAttribute(new Int8Array(b(d.n)), 3, true)); const u = f(d.u); for (let i = 0; i < u.length; i++) u[i] *= 0.9; g.setAttribute('uv', new T.BufferAttribute(u, 2)); g.setIndex(new T.BufferAttribute(new Uint16Array(b(d.i)), 1)); GEO[k] = g; }
  // Int8 normals come in threes; pad to four bytes for drivers that want aligned vertices.
  for (const k in GEO) { const n = GEO[k].attributes.normal, a = new Int8Array(n.count * 4); for (let i = 0; i < n.count; i++) { a[i * 4] = n.array[i * 3]; a[i * 4 + 1] = n.array[i * 3 + 1]; a[i * 4 + 2] = n.array[i * 3 + 2]; } GEO[k].setAttribute('normal', new T.InterleavedBufferAttribute(new T.InterleavedBuffer(a, 4), 3, 0, true)); }

  /* ---- table ---- */
  { const s = new T.Shape(), w = 15, h = 10, r = 0.9; s.moveTo(-w + r, -h); s.lineTo(w - r, -h); s.quadraticCurveTo(w, -h, w, -h + r); s.lineTo(w, h - r); s.quadraticCurveTo(w, h, w - r, h); s.lineTo(-w + r, h); s.quadraticCurveTo(-w, h, -w, h - r); s.lineTo(-w, -h + r); s.quadraticCurveTo(-w, -h, -w + r, -h);
    const g = new T.ExtrudeGeometry(s, { depth: 0.55, bevelEnabled: true, bevelSize: 0.12, bevelOffset: -0.12, bevelThickness: 0.12, bevelSegments: 4, curveSegments: 8 }); g.rotateX(-Math.PI / 2); g.computeBoundingBox(); g.translate(0, FLOOR_Y - g.boundingBox.max.y, 0);
    const p = g.attributes.position, u = g.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i) / 30 + 0.5, -p.getZ(i) / 20 + 0.5);
    const m = new T.MeshStandardMaterial({ map: tex('wood', true), normalMap: tex('wood_n'), roughnessMap: tex('wood_r'), roughness: 1, normalScale: new T.Vector2(0.55, 0.55) }); scene.add(mesh(g, m, 0, 0, 0, false)); }

  /* ---- things left on the table ---- */
  const paperTex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#f4f0e6'; g.fillRect(0, 0, w, h); draw(g, w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; };
  { // a pencil sketch of a tower on squared paper
    const t = paperTex(768, 1024, (g, w, h) => { let sd = 3; const j = () => ((sd = sd * 16807 % 2147483647) / 2147483647 - 0.5) * 5;
      g.strokeStyle = '#c4d3da'; g.lineWidth = 1.2; g.beginPath(); for (let i = 24; i < w; i += 32) { g.moveTo(i, 0); g.lineTo(i, h); } for (let i = 24; i < h; i += 32) { g.moveTo(0, i); g.lineTo(w, i); } g.stroke();
      g.strokeStyle = 'rgba(52,50,56,.78)'; g.lineWidth = 3.4; g.lineCap = 'round'; const line = (a, b, c, d) => { for (let k = 0; k < 2; k++) { g.beginPath(); g.moveTo(a + j(), b + j()); g.quadraticCurveTo((a + c) / 2 + j(), (b + d) / 2 + j(), c + j(), d + j()); g.stroke(); } }, bx = (x, y, W, H) => { line(x, y, x + W, y); line(x + W, y, x + W, y + H); line(x + W, y + H, x, y + H); line(x, y + H, x, y); };
      bx(150, 800, 460, 44); bx(210, 610, 70, 190); bx(480, 610, 70, 190); bx(170, 560, 420, 50); bx(230, 370, 300, 26); bx(230, 534, 300, 26); line(244, 396, 516, 534); line(516, 396, 244, 534); bx(190, 322, 380, 48); line(200, 322, 380, 200); line(560, 322, 380, 200);
      line(640, 200, 640, 844); line(626, 200, 654, 200); line(626, 844, 654, 844); g.fillStyle = 'rgba(52,50,56,.8)'; g.font = 'italic 40px "Segoe Print","Comic Sans MS",cursive'; g.save(); g.translate(700, 560); g.rotate(-1.57); g.fillText('24 cm!', 0, 0); g.restore(); g.fillText('wide at the bottom', 150, 910); g.strokeStyle = 'rgba(226,96,80,.7)'; g.lineWidth = 6; line(140, 930, 520, 924); });
    const n = 14, g = new T.PlaneGeometry(5.2, 7, n, n), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i) / 2.6, y = p.getY(i) / 3.5; p.setZ(i, 0.02 + 0.32 * Math.pow(Math.max(0, x * 0.6 + y * 0.6 - 0.45), 2) + 0.1 * Math.pow(Math.max(0, -x * 0.7 - y * 0.5 - 0.5), 2)); } g.computeVertexNormals();
    const m = mesh(g, new T.MeshStandardMaterial({ map: t, roughness: 0.92, side: T.DoubleSide }), -7.4, FLOOR_Y, 1.6); m.rotation.set(-Math.PI / 2, 0, 0.32); scene.add(m); }
  const lathe = (pts, m, seg = 32) => mesh(new T.LatheGeometry(pts.map(p => new T.Vector2(p[0], p[1])), seg), m);
  const pencil = (c, x, z, a, len = 4.4) => { const g = new T.Group(), b = mesh(new T.CylinderGeometry(0.09, 0.09, len, 6), plastic(c, 0.3, 0.2)); g.add(b); const w = mesh(new T.CylinderGeometry(0.022, 0.088, 0.36, 12), flat(0xd9b184)); w.position.y = len / 2 + 0.18; const l = mesh(new T.ConeGeometry(0.024, 0.09, 8), flat(0x2c2b2e, 0.5)); l.position.y = len / 2 + 0.4; const f = mesh(new T.CylinderGeometry(0.093, 0.093, 0.24, 16), new T.MeshStandardMaterial({ color: 0xc9c4b4, metalness: 1, roughness: 0.32 })); f.position.y = -len / 2 - 0.1; const e = mesh(new T.CylinderGeometry(0.088, 0.085, 0.2, 14), flat(0xd98f8a)); e.position.y = -len / 2 - 0.3; g.add(w, l, f, e); g.rotation.set(Math.PI / 2, 0, a); g.position.set(x, FLOOR_Y + 0.085, z); g.rotation.order = 'YXZ'; g.rotation.set(Math.PI / 2, a, 0); scene.add(g); return g; };
  pencil(0xe0a526, -5.1, 4.5, 0.9).position.y += 0.03; pencil(0x1f7f78, 6.4, 4.9, -1.05, 3.7);
  { // stub crayons, a tape roll and a mug of juice
    const crayon = (c, x, z, a) => { const m = lathe([[0, -0.62], [0.13, -0.6], [0.14, 0.46], [0.09, 0.5], [0.05, 0.68], [0, 0.7]], flat(c, 0.5), 20); m.rotation.order = 'YXZ'; m.rotation.set(Math.PI / 2, a, 0); m.position.set(x, FLOOR_Y + 0.14, z); scene.add(m); }; crayon(0xd8574a, 5.5, 5.9, 0.4); crayon(0x4b84a8, 7.3, 3.7, 1.9); crayon(0x6d9f5a, -9.6, 5.6, 2.4);
    const mug = new T.Group(), gl = new T.MeshPhysicalMaterial({ color: 0xe9e2d3, roughness: 0.18, clearcoat: 0.6, clearcoatRoughness: 0.1 }); mug.add(lathe([[0, 0], [0.86, 0], [0.95, 0.07], [0.98, 0.2], [1, 2.05], [0.97, 2.1], [0.92, 2.05], [0.9, 0.25], [0, 0.18]], gl, 48)); const h = mesh(new T.TorusGeometry(0.52, 0.11, 14, 32, 3.3), gl, 0.98, 1.08, 0); h.rotation.z = -1.65; mug.add(h); const band = mesh(new T.CylinderGeometry(1.004, 0.995, 0.5, 48, 1, true), plastic(0x1f9e94, 0.22, 0.1), 0, 1.35, 0); mug.add(band); mug.add(mesh(new T.CylinderGeometry(0.9, 0.9, 0.02, 40), new T.MeshStandardMaterial({ color: 0xd98a2c, roughness: 0.08 }), 0, 1.6, 0)); mug.position.set(8.6, FLOOR_Y, -4.6); mug.rotation.y = 0.7; scene.add(mug);
    const tape = lathe([[0.78, 0], [1.05, 0], [1.05, 0.5], [0.78, 0.5], [0.78, 0]], plastic(0xe9d9a8, 0.25, 0.1), 48); tape.position.set(-7.6, FLOOR_Y, -4.9); scene.add(tape); }

  /* ---- the toy ---- */
  GEO.crank.translate(0, 0, -2.525);   // its own axle at the middle, so it spins in place
  const cream = plastic(0xf3e6cc, 0.46, 0.35), teal = plastic(0x1f9e94, 0.38, 0.35), coral = plastic(0xf0705a, 0.34), must = plastic(0xe0a526, 0.34), rubber = flat(0x3b2f38, 0.95);
  scene.add(mesh(GEO.base, cream), mesh(GEO.feet, rubber), mesh(new T.CylinderGeometry(1.45, 1.45, 0.02, 40), rubber, 0, -0.24, 0, false));
  const plate = new T.Group(); plate.add(mesh(GEO.plate, teal)); scene.add(plate);
  { const s = new T.Shape(); for (let i = 0; i <= 72; i++) { const a = i / 72 * 6.2832, r = 1 - 0.13 * Math.pow(Math.sin(a * 2.5 + 0.6), 2) - 0.07 * Math.sin(a * 3 + 1) ** 2; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
    const g = new T.ExtrudeGeometry(s, { depth: 0.001, bevelEnabled: true, bevelSize: 0.05, bevelOffset: -0.05, bevelThickness: 0.022, bevelSegments: 5 }); g.rotateX(-Math.PI / 2); var wet = mesh(g, new T.MeshPhysicalMaterial({ color: 0xc93d32, roughness: 0.3, envMapIntensity: 0.6, clearcoat: 0.35, clearcoatRoughness: 0.06 }), 0, 0, 0, false); plate.add(wet); }
  const knob = mesh(GEO.knob, coral, 2.4, 0, 0.1), crank = mesh(GEO.crank, must, 0, 0, -2.525); scene.add(knob, crank);

  /* ---- pieces: three shades of each, as a real batch would have ---- */
  const MAT = {}; for (const k in PIECES) MAT[k] = [[0, 0], [0.006, -0.018], [-0.005, 0.016]].map(([h, l], i) => { const m = plastic(PIECES[k].color, [0.32, 0.36, 0.4][i]); m.color.offsetHSL(h, 0, l); return m; });
  const label = (() => { const t = paperTex(1024, 256, (g, w, h) => { g.fillStyle = '#1f9e94'; g.fillRect(0, 0, w, h); g.fillStyle = '#f3e6cc'; g.fillRect(0, 26, w, 7); g.fillRect(0, h - 33, w, 7); g.font = '800 92px Figtree,"Segoe UI",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; for (const x of [256, 768]) g.fillText('PAINT', x, h / 2 + 4); }); return new T.MeshStandardMaterial({ map: t, roughness: 0.5 }); })(), labelG = new T.CylinderGeometry(0.421, 0.421, 0.44, 48, 1, true).rotateY(Math.PI / 2);
  let made = 0; function make(type) { const m = mesh(GEO[type], MAT[type][made++ % 3]); if (type === 'can') m.add(mesh(labelG, label)); m.userData.type = type; scene.add(m); return m; }

  /* ---- held piece, guide, height line ---- */
  const ghostM = new T.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, roughness: 0.4, emissive: 0x000000 }), ghost = mesh(GEO.beam, ghostM, 0, 0, 0, false, false); ghost.visible = false; scene.add(ghost);
  const guide = mesh(new T.CylinderGeometry(0.01, 0.01, 1, 6), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45 }), 0, 0, 0, false, false); guide.visible = false; scene.add(guide);
  const goalM = new T.MeshBasicMaterial({ color: 0xf0b429, transparent: true, opacity: 0.95 }), goal = new T.Group(), dash = new T.BoxGeometry(0.2, 0.026, 0.026);
  for (let i = 0; i < 28; i++) { const a = i / 28 * 6.283, m = mesh(dash, goalM, Math.cos(a) * 1.85, 0, Math.sin(a) * 1.85, false, false); m.rotation.y = -a + Math.PI / 2; goal.add(m); } scene.add(goal);

  /* ---- paper confetti, and dust in the sunbeam ---- */
  const CN = 110, conf = new T.InstancedMesh(new T.PlaneGeometry(0.15, 0.1), new T.MeshStandardMaterial({ side: T.DoubleSide, roughness: 0.7 }), CN), bits = []; conf.visible = false; conf.frustumCulled = false; conf.castShadow = true;
  for (let i = 0; i < CN; i++) { conf.setColorAt(i, new T.Color([0xf0705a, 0xe0a526, 0x8fd6b4, 0x8a4a7d, 0xfff3dc][i % 5])); bits.push({}); } scene.add(conf); let confT = 0; const dummy = new T.Object3D();
  const DN = 90, dg = new T.BufferGeometry(), dp = new Float32Array(DN * 3); for (let i = 0; i < DN; i++) { dp[i * 3] = (Math.random() - 0.5) * 16; dp[i * 3 + 1] = Math.random() * 9; dp[i * 3 + 2] = (Math.random() - 0.5) * 12; } dg.setAttribute('position', new T.BufferAttribute(dp, 3));
  const dust = new T.Points(dg, new T.PointsMaterial({ color: 0xffe6c0, size: 0.1, map: (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'), r = g.createRadialGradient(16, 16, 0, 16, 16, 16); r.addColorStop(0, '#fff'); r.addColorStop(1, '#fff0'); g.fillStyle = r; g.fillRect(0, 0, 32, 32); return new T.CanvasTexture(c); })(), transparent: true, opacity: 0.2, depthWrite: false })); dust.frustumCulled = false; scene.add(dust);

  /* ---- lens and film ---- */
  const rt = (w, h, o = {}) => new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: false, ...o });
  const main = rt(4, 4, { depthBuffer: true, samples: 4, depthTexture: new T.DepthTexture(4, 4, T.UnsignedIntType) }), ao = rt(4, 4, { type: T.UnsignedByteType }), ao2 = rt(4, 4, { type: T.UnsignedByteType }), half = rt(4, 4), dof = rt(4, 4), dof2 = rt(4, 4), ldr = rt(4, 4, { type: T.UnsignedByteType }), g1 = rt(4, 4), g2 = rt(4, 4);
  const quadScene = new T.Scene(), quadCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new T.Mesh(new T.PlaneGeometry(2, 2)); quad.frustumCulled = false; quadScene.add(quad);
  const U = { tC: { value: main.texture }, tD: { value: main.depthTexture }, tA: { value: ao2.texture }, tH: { value: half.texture }, tF: { value: dof2.texture }, tG: { value: g2.texture }, tB: { value: null }, inv: { value: camera.projectionMatrixInverse }, proj: { value: camera.projectionMatrix }, px: { value: new T.Vector2() }, dir: { value: new T.Vector2() }, focus: { value: 10 }, blur: { value: 1 }, glow: { value: 1 }, near: { value: camera.near }, far: { value: camera.far }, time: { value: 0 } };
  const pass = f => new T.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, uniforms: U, vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy,0.,1.); }', fragmentShader: `varying vec2 v; uniform sampler2D tC,tD,tA,tH,tF,tG,tB; uniform mat4 inv,proj; uniform vec2 px,dir; uniform float focus,blur,glow,near,far,time;
    float dep(vec2 u){ float d = texture2D(tD,u).r; return near*far/(far-d*(far-near)); }
    float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
    float coc(float z){ float d = z-focus, r = max(0.,abs(d)-2.4); return clamp(sign(d)*r/z*blur, -.55, 1.); }
    ${f}` });
  const P = {
    ao: pass(`vec3 pos(vec2 u){ float d = texture2D(tD,u).r; vec4 p = inv*vec4(vec3(u,d)*2.-1.,1.); return p.xyz/p.w; }
      void main(){ vec3 p = pos(v); if(p.z < -60.){ gl_FragColor = vec4(1.); return; }
        vec3 r = pos(v+vec2(px.x,0.))-p, l = p-pos(v-vec2(px.x,0.)), t = pos(v+vec2(0.,px.y))-p, b = p-pos(v-vec2(0.,px.y)); vec3 n = normalize(cross(abs(r.z)<abs(l.z)?r:l, abs(t.z)<abs(b.z)?t:b));
        float a = ign(gl_FragCoord.xy)*6.2831853, s = 0., asp = px.x/px.y; for(int i=0;i<16;i++){ float k = (float(i)+.5)/16., R = 1.15*k*k+.02, th = a+float(i)*2.3999632; vec2 o = vec2(cos(th),sin(th))*R*proj[1][1]*.5/-p.z*vec2(asp,1.); vec3 q = pos(v+o)-p; float d2 = dot(q,q); s += max(0.,dot(q,n)-.012*-p.z*.12)/(d2+.03)*smoothstep(1.6,.2,d2)*R; }
        gl_FragColor = vec4(vec3(clamp(1.-s*.36,0.,1.)),1.); }`),
    aoBlur: pass(`void main(){ float z = dep(v), s = 0., w = 0.; for(int x=-2;x<=2;x++) for(int y=-2;y<=2;y++){ vec2 u = v+vec2(x,y)*px; float k = max(0.,1.-abs(dep(u)-z)*3.)+.001; s += texture2D(tB,u).r*k; w += k; } gl_FragColor = vec4(vec3(s/w),1.); }`),
    half: pass(`void main(){ vec3 c = vec3(0.); for(int i=0;i<4;i++){ vec2 o = vec2(i%2,i/2)-.5; c += min(texture2D(tC,v+o*px).rgb,vec3(9.)); } gl_FragColor = vec4(c*.25, coc(dep(v))); }`),
    dof: pass(`void main(){ vec4 c = texture2D(tH,v); float a = ign(gl_FragCoord.xy)*6.2831853, w = 1.; vec3 s = c.rgb; for(int i=0;i<28;i++){ float r = sqrt((float(i)+.5)/28.), th = a+float(i)*2.3999632; vec4 q = texture2D(tH, v+vec2(cos(th),sin(th))*r*px*13.); float k = smoothstep(r-.12,r+.12, max(abs(q.a)*step(c.a-.06,q.a)*1., min(abs(q.a),abs(c.a)))); k *= mix(1.,smoothstep(.02,.1,abs(q.a)),step(.1,c.a)); s += q.rgb*k; w += k; } gl_FragColor = vec4(s/w,c.a); }`),
    tent: pass(`void main(){ vec4 s = vec4(0.); float w = 0.; for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++){ float k = (2.-abs(float(x)))*(2.-abs(float(y))); s += texture2D(tB,v+vec2(x,y)*dir)*k; w += k; } gl_FragColor = s/w; }`),
    edge: pass(`float lu(vec3 c){ return dot(c,vec3(.299,.587,.114)); }   // smooths the last stair-steps along outlines
      void main(){ vec3 m = texture2D(tB,v).rgb; float M = lu(m), a = lu(texture2D(tB,v+dir*vec2(-1.,-1.)*.5).rgb), b = lu(texture2D(tB,v+dir*vec2(1.,-1.)*.5).rgb), c = lu(texture2D(tB,v+dir*vec2(-1.,1.)*.5).rgb), d = lu(texture2D(tB,v+dir*vec2(1.,1.)*.5).rgb);
        float lo = min(M,min(min(a,b),min(c,d))), hi = max(M,max(max(a,b),max(c,d))); if(hi-lo < max(.035,hi*.1)){ gl_FragColor = vec4(m,1.); return; }
        vec2 g = vec2(-((a+b)-(c+d)),(a+c)-(b+d)); g = clamp(g/(min(abs(g.x),abs(g.y))+max((a+b+c+d)*.03,.008)),-8.,8.)*dir;
        vec3 A = .5*(texture2D(tB,v-g/6.).rgb+texture2D(tB,v+g/6.).rgb), B = A*.5+.25*(texture2D(tB,v-g*.5).rgb+texture2D(tB,v+g*.5).rgb); float l = lu(B); gl_FragColor = vec4(l<lo||l>hi?A:B,1.); }`),
    bright: pass(`void main(){ vec3 c = vec3(0.); for(int i=0;i<4;i++) c += texture2D(tH,v+(vec2(i%2,i/2)-.5)*px*2.).rgb; c *= .25; gl_FragColor = vec4(c*smoothstep(1.,3.2,max(c.r,max(c.g,c.b))),1.); }`),
    gauss: pass(`void main(){ vec3 c = vec3(0.); float w = 0.; for(int i=-6;i<=6;i++){ float k = exp(-float(i*i)/14.); c += texture2D(tB,v+dir*float(i)*1.5).rgb*k; w += k; } gl_FragColor = vec4(c/w,1.); }`),
    film: pass(`vec3 agx(vec3 c){ const mat3 A = mat3(.856627153315983,.137318972929847,.11189821299995,.0951212405381588,.761241990602591,.0767994186031903,.0482516061458583,.101439036467562,.811302368396859), B = mat3(1.1271005818144368,-.1413297634984383,-.14132976349843826,-.11060664309660323,1.157823702216272,-.11060664309660294,-.016493938717834573,-.016493938717834257,1.2519364065950405);
        c = A*c; c = clamp((log2(max(c,1e-10))+12.47393)/16.5,0.,1.); vec3 x2 = c*c, x4 = x2*x2; c = 15.5*x4*x2-40.14*x4*c+31.96*x4-6.868*x2*c+.4298*x2+.1191*c-.00232;
        float l = dot(c,vec3(.2126,.7152,.0722)); c = pow(max(c,0.),vec3(1.2)); c = l+(c-l)*1.36; return pow(max(B*c,0.),vec3(2.2)); }
      void main(){ vec2 q = v-.5; vec3 c = texture2D(tC,v).rgb; float z = dep(v), k = coc(z);
        float A = mix(1.,texture2D(tA,v).r,.9), L = dot(c,vec3(.3,.6,.1)); vec3 at = pow(vec3(A),vec3(1.,1.12,1.22)); c *= mix(at,vec3(1.),smoothstep(1.2,4.,L)*.6);
        if(blur > 0.){ vec4 f = texture2D(tF,v); c = mix(c, f.rgb*(z>60.?1.:mix(1.,A,.8)), smoothstep(.05,.22,max(abs(k),f.a*step(.0,f.a)*step(z,60.)*.0))); }
        c += texture2D(tG,v).rgb*.10*glow; c *= vec3(1.5,1.55,1.68)*(1.-dot(q,q)*.42); c = agx(c);
        c = mix(c*12.92, 1.055*pow(max(c,vec3(.0031308)),vec3(1./2.4))-.055, step(.0031308,c)); c += (ign(gl_FragCoord.xy+fract(time)*vec2(97.,61.))-.5)*.016; gl_FragColor = vec4(c,1.); }`) };
  const run = (m, to) => { quad.material = m; renderer.setRenderTarget(to); renderer.render(quadScene, quadCam); };

  const cam = { yaw: 0.45, pitch: 0.3, dist: 11, aim: 1.4, zoom: 1, shift: 0, rise: 0, tx: 0, tz: 0 }, live = { ...cam };
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function resize() { W = innerWidth; H = innerHeight; const base = Math.min(devicePixelRatio || 1, 1080 / Math.min(W, H)); renderer.setPixelRatio(Math.max(0.5, base * scale)); renderer.setSize(W, H, false);
    const w = canvas.width, h = canvas.height, w2 = w >> 1, h2 = h >> 1; main.setSize(w, h); ldr.setSize(w, h); for (const r of [ao, ao2, half, dof, dof2]) r.setSize(w2, h2); for (const r of [g1, g2]) r.setSize(w2 >> 1, h2 >> 1); camera.aspect = W / H; camera.updateProjectionMatrix(); }
  addEventListener('resize', resize); resize();
  function setTier(n) { tier = n; scale = [1, 0.85, 0.72, 0.72, 0.62, 0.55][n]; U.blur.value = n > 2 ? 0 : 1.9; U.glow.value = n > 3 ? 0 : 1; sun.shadow.radius = n > 4 ? -1 : SUN_SIZE; win.shadow.radius = n > 4 ? -1 : WIN_SIZE; resize(); } setTier(0);

  let slow = 0, frames = 0, clock = 0;
  return {
    T, camera, cam, make, ghost, guide, calm, setTier, renderer, ready: Promise.all(waits),
    get scale() { return scale; }, get tier() { return tier; },
    drop(m) { scene.remove(m); },
    setGhost(type, ok) { ghost.geometry = GEO[type]; ghostM.color.set(ok ? PIECES[type].color : 0xe02f2f); ghostM.emissive.set(ok ? 0x2a2622 : 0x5a0808); },
    setGoal(h, met) { goal.visible = h > 0; goal.position.y = h; goalM.color.set(met ? 0x5fe0ae : 0xffb21e); },
    setWet(r) { wet.visible = r > 0; if (r) wet.scale.set(r, 1, r); },
    calmDown() { confT = 0; conf.visible = false; },
    confetti() { confT = 4; conf.visible = true; for (const b of bits) { const a = Math.random() * 6.283, s = 1 + Math.random() * 3.4; Object.assign(b, { x: 0, y: 2.5, z: 0, vx: Math.cos(a) * s, vy: 4 + Math.random() * 6, vz: Math.sin(a) * s, r: Math.random() * 6, w: 4 + Math.random() * 8 }); } },
    pick(px, py, meshes) {                     // where on the build does the pointer land?
      const ray = new T.Raycaster(); ray.setFromCamera(new T.Vector2(px / W * 2 - 1, 1 - py / H * 2), camera);
      const hit = ray.intersectObjects(meshes, false)[0]; if (hit) return hit.point;
      const p = new T.Vector3(); return ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), p);
    },
    onScreen(p) { const v = p.clone().project(camera); return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H }; },
    get perPixel() { return 2 * camera.position.distanceTo(ghost.position) * Math.tan(camera.fov * Math.PI / 360) / H; },   // table units under one pixel, at the held piece
    draw(dt, sim, mag) {
      clock += dt; const p = sim.plate.translation(), q = sim.plate.rotation(); plate.position.set(p.x, p.y + PLATE_H / 2, p.z); plate.quaternion.set(q.x, q.y, q.z, q.w);
      knob.position.z = 0.1 + mag * 0.14; crank.rotation.y -= sim.mag * dt * 1.9;
      const k = 1 - Math.exp(-dt * 7); for (const n in live) live[n] += (cam[n] - live[n]) * k;
      const wide = Math.max(1, 1.05 / camera.aspect), d = Math.min(60, Math.max(4, live.dist * live.zoom * wide)), j = calm ? 0 : sim.mag * 0.0016, r = () => (Math.random() - 0.5) * 2 * j, sway = calm ? 0 : 1, yaw = live.yaw + sway * Math.sin(clock * 0.31) * 0.006, pit = live.pitch + sway * Math.sin(clock * 0.43 + 1) * 0.004;
      camera.position.set(live.tx + Math.sin(yaw) * Math.cos(pit) * d + r(), live.aim + Math.sin(pit) * d + r(), live.tz + Math.cos(yaw) * Math.cos(pit) * d + r()); camera.lookAt(live.tx, live.aim, live.tz);
      if (Math.abs(live.shift) + Math.abs(live.rise) > 0.002) { const side = camera.aspect > 1; camera.setViewOffset(W, H, side ? -W * live.shift : 0, H * live.rise - (side ? 0 : H * live.shift), W, H); } else camera.clearViewOffset();
      if (confT > 0) { confT -= dt; bits.forEach((b, i) => { if (b.y > FLOOR_Y + 0.02 || b.vy > 0) { b.vy -= 12 * dt; b.vx *= 0.985; b.vz *= 0.985; b.vy = Math.max(b.vy, -2.6); b.x += b.vx * dt; b.y = Math.max(FLOOR_Y + 0.015, b.y + b.vy * dt); b.z += b.vz * dt; b.r += b.w * dt; } else b.r = Math.round(b.r / 3.1416) * 3.1416 + 1.5708; dummy.position.set(b.x, b.y, b.z); dummy.rotation.set(b.r, 0, b.w); dummy.updateMatrix(); conf.setMatrixAt(i, dummy.matrix); }); conf.instanceMatrix.needsUpdate = true; if (confT <= 0) conf.visible = false; }
      if (!calm) { for (let i = 0; i < DN; i++) { dp[i * 3] += Math.sin(clock * 0.3 + i) * dt * 0.05 + dt * 0.04; dp[i * 3 + 1] += Math.cos(clock * 0.23 + i * 1.7) * dt * 0.06; if (dp[i * 3] > 8) dp[i * 3] = -8; } dg.attributes.position.needsUpdate = true; }
      U.focus.value = d * 0.985; U.time.value = clock;
      renderer.setRenderTarget(main); renderer.render(scene, camera);
      const w = main.width, h = main.height; U.px.value.set(1 / w, 1 / h); U.px.value.multiplyScalar(2); run(P.ao, ao); U.tB.value = ao.texture; run(P.aoBlur, ao2);
      U.px.value.set(1 / w, 1 / h); run(P.half, half);
      if (U.blur.value) { U.px.value.set(h / w / 540, 1 / 540); run(P.dof, dof); U.tB.value = dof.texture; U.dir.value.set(2.4 / w, 2.4 / h); run(P.tent, dof2); }
      if (U.glow.value) { U.px.value.set(2 / w, 2 / h); run(P.bright, g1); U.tB.value = g1.texture; U.dir.value.set(4 / w, 0); run(P.gauss, g2); U.tB.value = g2.texture; U.dir.value.set(0, 4 / h); run(P.gauss, g1); U.tG.value = g1.texture; }
      if (tier > 4) run(P.film, null); else { run(P.film, ldr); U.tB.value = ldr.texture; U.dir.value.set(1 / w, 1 / h); run(P.edge, null); }
      slow += Math.min(dt, 0.2); frames++;
      if (slow > 1.5) { if (slow / frames > 0.0205 && tier < 5) setTier(tier + 1); slow = frames = 0; }   // one hitch is forgiven, a slow second and a half is not
    },
  };
})();
