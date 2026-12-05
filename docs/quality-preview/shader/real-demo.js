// 예시 이미지용 "셰이더 팩" 시험 코드. 게임 코드에는 넣지 않는다. 브라우저에서 import해서 쓴다.
export function init(lw, opt = {}) {
  const T = lw.THREE, r = lw.renderer, scene = lw.scene, cam = lw.camera, notes = lw.notes, SK = lw.scenery.sky;
  const D = {};
  const W = r.domElement.width, H = r.domElement.height, SS = opt.ss ?? 1.5, RW = Math.round(W * SS), RH = Math.round(H * SS);
  const vs = 'varying vec2 vUv; void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}';
  const sm = (u, f, extra = {}) => new T.ShaderMaterial({ uniforms: u, vertexShader: vs, fragmentShader: f, ...extra });
  const qc = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new T.Mesh(new T.PlaneGeometry(2, 2)), qs = new T.Scene();
  qs.add(quad);
  const pass = (m, t) => { quad.material = m; r.setRenderTarget(t); r.render(qs, qc); };
  const mk = (w, h) => new T.WebGLRenderTarget(Math.round(w), Math.round(h), { type: T.HalfFloatType });

  // ---- 하늘: 산란을 흉내 낸 그라데이션 + 해 둘레 빛 + 구름층(fbm) ----
  D.sunDir = new T.Vector3();
  D.skyU = {
    sunDir: { value: D.sunDir }, zen: { value: new T.Color('#3a64a3') }, hor: { value: new T.Color('#f6b47a') },
    glow: { value: new T.Color('#ffb46e') }, sunCol: { value: new T.Color('#fff1d0') }, ground: { value: new T.Color('#c99a72') },
    k: { value: 0.85 }, cLit: { value: new T.Color('#ffe2c2') }, cShade: { value: new T.Color('#9c7f8c') },
    cloudK: { value: 1 }, cov: { value: 0.42 }, seed: { value: 3.7 },
  };
  const skyMat = new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, fog: false, uniforms: D.skyU,
    vertexShader: 'varying vec3 vDir; void main(){ vDir=normalize((modelMatrix*vec4(position,1.)).xyz - cameraPosition); gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.); gl_Position.z=gl_Position.w*0.99999;}',
    fragmentShader: `uniform vec3 sunDir,zen,hor,glow,sunCol,ground,cLit,cShade; uniform float k,cloudK,cov,seed; varying vec3 vDir;
float h21(vec2 p){p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=0.5,s=0.; for(int i=0;i<6;i++){s+=a*noise(p); p=p*2.03+vec2(17.1,9.2); a*=0.5;} return s;}
void main(){ vec3 d=normalize(vDir); float h=d.y; float s=max(dot(d,sunDir),0.);
 vec3 c=mix(hor, zen, pow(clamp(h,0.,1.),0.42));
 c=mix(c, hor*1.05, exp(-max(h,0.)*18.)*0.6);
 c+= glow*(pow(s,6.)*0.45 + pow(s,40.)*0.9 + pow(s,400.)*2.0);
 c+= sunCol*smoothstep(0.99955,0.99975,s)*40.;
 if(h>0.003){ vec2 uv=d.xz/(h+0.06)*0.55+vec2(seed,seed*0.7); uv.x*=0.6; float n=fbm(uv); float n2=fbm(uv*2.3+3.1);
   float m=smoothstep(cov,cov+0.22,n*0.75+n2*0.25); float th=smoothstep(cov+0.05,cov+0.45,n);
   vec3 cl=mix(cLit, cShade, th*0.85); cl+= glow*pow(s,5.)*(1.-th)*1.4; cl=mix(cl, hor, exp(-h*9.)*0.75);
   c=mix(c, cl, m*cloudK*smoothstep(0.003,0.05,h)); }
 if(h<0.) c=mix(c, ground, clamp(-h*12.,0.,1.));
 gl_FragColor=vec4(c*k,1.);}`,
  });
  D.skyMesh = new T.Mesh(new T.SphereGeometry(1200, 48, 24), skyMat);
  D.skyMesh.renderOrder = -10;
  D.skyMesh.frustumCulled = false;

  // ---- 렌더 타깃(1.5배로 그린 뒤 줄여서 계단 현상을 없앤다) ----
  const depthTex = new T.DepthTexture(RW, RH);
  depthTex.type = T.FloatType;
  const rt = new T.WebGLRenderTarget(RW, RH, { type: T.HalfFloatType, depthTexture: depthTex });
  const aoA = mk(RW / 2, RH / 2), aoB = mk(RW / 2, RH / 2), grA = mk(RW / 4, RH / 4), grB = mk(RW / 4, RH / 4);
  const b1 = mk(RW / 4, RH / 4), b2 = mk(RW / 4, RH / 4), c1 = mk(RW / 16, RH / 16), c2 = mk(RW / 16, RH / 16);

  // 주변 차폐(SSAO): 물체가 맞닿은 곳과 틈을 어둡게
  const kernel = [];
  let sd = 5;
  const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  for (let i = 0; i < 16; i++) {
    const v = new T.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd()).normalize();
    let s = i / 16; s = 0.1 + 0.9 * s * s;
    kernel.push(v.multiplyScalar(s * (0.3 + rnd() * 0.7)));
  }
  const ao = sm({ depth: { value: depthTex }, proj: { value: new T.Matrix4() }, projInv: { value: new T.Matrix4() }, kernel: { value: kernel }, radius: { value: 0.9 }, power: { value: 1.6 } }, `uniform sampler2D depth; uniform mat4 proj, projInv; uniform vec3 kernel[16]; uniform float radius, power; varying vec2 vUv;
vec3 vp(vec2 uv){ float d=texture2D(depth,uv).x; vec4 c=projInv*vec4(uv*2.-1., d*2.-1., 1.); return c.xyz/c.w; }
float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
void main(){ float d0=texture2D(depth,vUv).x; if(d0>=0.99999){gl_FragColor=vec4(1.);return;}
 vec3 p=vp(vUv); vec3 n=normalize(cross(dFdx(p),dFdy(p)));
 vec3 rv=normalize(vec3(hash(vUv*913.)*2.-1., hash(vUv*177.+3.)*2.-1., 0.)); vec3 t=normalize(rv-n*dot(rv,n)); vec3 b=cross(n,t); mat3 tbn=mat3(t,b,n);
 float rad=radius*clamp(-p.z/12.,0.6,6.); float occ=0.;
 for(int i=0;i<16;i++){ vec3 s=p+tbn*kernel[i]*rad; vec4 o=proj*vec4(s,1.); o.xy/=o.w; vec2 uv=o.xy*0.5+0.5; if(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.) continue; float sd=vp(uv).z; float rc=smoothstep(0.,1.,rad/abs(p.z-sd)); occ+= (sd>=s.z+0.03*rad?1.:0.)*rc; }
 gl_FragColor=vec4(vec3(pow(1.-occ/16.,power)),1.);}`);
  const blur = sm({ t: { value: null }, dir: { value: new T.Vector2() } }, 'uniform sampler2D t; uniform vec2 dir; varying vec2 vUv; void main(){ vec3 s=texture2D(t,vUv).rgb*0.227; s+=(texture2D(t,vUv+dir*1.384).rgb+texture2D(t,vUv-dir*1.384).rgb)*0.316; s+=(texture2D(t,vUv+dir*3.23).rgb+texture2D(t,vUv-dir*3.23).rgb)*0.07; gl_FragColor=vec4(s,1.);}');
  // 빛줄기(god rays): 하늘이 보이는 곳만 남겨 해 쪽으로 번지게
  const mask = sm({ t: { value: rt.texture }, depth: { value: depthTex }, sun: { value: new T.Vector2() }, asp: { value: W / H } }, 'uniform sampler2D t,depth; uniform vec2 sun; uniform float asp; varying vec2 vUv; void main(){ float sky=step(0.99999,texture2D(depth,vUv).x); vec3 c=texture2D(t,vUv).rgb; vec2 d=vUv-sun; d.x*=asp; float f=exp(-length(d)*3.); gl_FragColor=vec4(c*sky*f,1.);}');
  const rays = sm({ t: { value: null }, sun: { value: new T.Vector2() }, decay: { value: 0.965 }, dens: { value: 0.9 } }, 'uniform sampler2D t; uniform vec2 sun; uniform float decay,dens; varying vec2 vUv; void main(){ vec2 uv=vUv; vec2 st=(uv-sun)*dens/64.; vec3 acc=vec3(0.); float w=1.; for(int i=0;i<64;i++){ uv-=st; acc+=texture2D(t,uv).rgb*w; w*=decay; } gl_FragColor=vec4(acc/28.,1.);}');
  const bright = sm({ t: { value: null }, th: { value: 1.1 } }, 'uniform sampler2D t; uniform float th; varying vec2 vUv; void main(){vec3 c=texture2D(t,vUv).rgb; float l=dot(c,vec3(.2126,.7152,.0722)); gl_FragColor=vec4(c*smoothstep(th,th+0.8,l),1.);}');
  const copy = sm({ t: { value: null } }, 'uniform sampler2D t; varying vec2 vUv; void main(){gl_FragColor=texture2D(t,vUv);}');
  D.compU = { t: { value: rt.texture }, ao: { value: aoA.texture }, rays: { value: grA.texture }, b1: { value: b1.texture }, b2: { value: c1.texture }, exposure: { value: 0.95 }, rayK: { value: 0.7 }, bloom: { value: 0.25 }, aoK: { value: 1.0 }, vig: { value: 0.32 }, sat: { value: 1.25 }, grain: { value: 0.012 } };
  D.bright = bright;
  const comp = sm(D.compU, `uniform sampler2D t,ao,rays,b1,b2; uniform float exposure,rayK,bloom,aoK,vig,sat,grain; varying vec2 vUv;
vec3 aces(vec3 x){ mat3 m1=mat3(0.59719,0.07600,0.02840,0.35458,0.90834,0.13383,0.04823,0.01566,0.83777); mat3 m2=mat3(1.60475,-0.10208,-0.00327,-0.53108,1.10813,-0.07276,-0.07367,-0.00605,1.07602); vec3 v=m1*x; vec3 a=v*(v+0.0245786)-0.000090537; vec3 b=v*(0.983729*v+0.4329510)+0.238081; return clamp(m2*(a/b),0.,1.);}
vec3 toSRGB(vec3 c){c=max(c,0.);return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-0.055,step(0.0031308,c));}
float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
void main(){ vec3 c=texture2D(t,vUv).rgb; float a=texture2D(ao,vUv).r; c*=mix(1.,a,aoK);
 c+=texture2D(rays,vUv).rgb*rayK; c+=(texture2D(b1,vUv).rgb*0.6+texture2D(b2,vUv).rgb)*bloom;
 c*=exposure; c=aces(c); float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(vec3(l),c,sat);
 c=toSRGB(c); vec2 d=vUv-0.5; d.x*=1.5; c*=1.-vig*smoothstep(0.35,1.1,length(d)); c+=(hash(vUv*1500.)-0.5)*grain; gl_FragColor=vec4(c,1.);}`);

  D.render = () => {
    cam.updateMatrixWorld();
    ao.uniforms.proj.value.copy(cam.projectionMatrix);
    ao.uniforms.projInv.value.copy(cam.projectionMatrixInverse);
    const sp = cam.position.clone().addScaledVector(D.sunDir, 500).project(cam);
    const sun2 = new T.Vector2(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5);
    mask.uniforms.sun.value.copy(sun2); rays.uniforms.sun.value.copy(sun2);
    r.setRenderTarget(rt); r.clear(); r.render(scene, cam);
    pass(ao, aoA);
    for (let k = 0; k < 2; k++) { blur.uniforms.t.value = aoA.texture; blur.uniforms.dir.value.set(1.5 / (RW / 2), 0); pass(blur, aoB); blur.uniforms.t.value = aoB.texture; blur.uniforms.dir.value.set(0, 1.5 / (RH / 2)); pass(blur, aoA); }
    pass(mask, grB); rays.uniforms.t.value = grB.texture; pass(rays, grA);
    bright.uniforms.t.value = rt.texture; pass(bright, b1);
    for (let k = 0; k < 2; k++) { blur.uniforms.t.value = b1.texture; blur.uniforms.dir.value.set(1 / (RW / 4), 0); pass(blur, b2); blur.uniforms.t.value = b2.texture; blur.uniforms.dir.value.set(0, 1 / (RH / 4)); pass(blur, b1); }
    copy.uniforms.t.value = b1.texture; pass(copy, c1);
    for (let k = 0; k < 3; k++) { blur.uniforms.t.value = c1.texture; blur.uniforms.dir.value.set(1 / (RW / 16), 0); pass(blur, c2); blur.uniforms.t.value = c2.texture; blur.uniforms.dir.value.set(0, 1 / (RH / 16)); pass(blur, c1); }
    pass(comp, null);
    const ac = r.autoClear; r.autoClear = false; r.clearDepth(); r.render(notes.overlay, cam); r.autoClear = ac;
  };
  const send = async (name, c) => (await fetch('http://localhost:8010/' + name, { method: 'POST', body: c.toDataURL('image/png') })).status;
  const canvas2d = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  D.capture = async (name) => {
    D.render();
    const c = canvas2d(), g = c.getContext('2d');
    g.drawImage(r.domElement, 0, 0); g.drawImage(document.getElementById('rings'), 0, 0, W, H);
    return send(name, c);
  };
  // 지금 그대로(CSS 하늘 + 원래 그리기)
  D.plainCapture = async (name) => {
    const c = canvas2d(), g = c.getContext('2d');
    const stops = [...document.getElementById('sky').style.background.matchAll(/(rgb\([^)]*\)) (\d+)%/g)];
    const gr = g.createLinearGradient(0, 0, 0, H); stops.forEach((m) => gr.addColorStop(+m[2] / 100, m[1]));
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    r.setRenderTarget(null); r.clear(); r.render(scene, cam); r.clearDepth(); r.render(notes.overlay, cam);
    g.drawImage(r.domElement, 0, 0); g.drawImage(document.getElementById('rings'), 0, 0, W, H);
    return send(name, c);
  };

  // ---- 장면을 "사실적으로" 바꾼다(되돌리지 않음) ----
  const conv = new Map();
  D.setup = () => {
    scene.add(D.skyMesh);
    SK.sun.visible = false;
    for (const it of lw.scenery.layers.clouds.items) it.object.visible = false; // 큰 구름은 하늘 셰이더의 구름층으로
    scene.traverse((o) => {
      if (!o.isMesh || !o.material?.isMeshLambertMaterial) return;
      const m = o.material;
      if (!conv.has(m)) conv.set(m, new T.MeshStandardMaterial({ color: m.color, flatShading: m.flatShading, roughness: 0.88, metalness: 0, emissive: m.emissive, emissiveIntensity: m.emissiveIntensity, fog: m.fog }));
      o.material = conv.get(m);
      if (lw.scenery.sky.windows.some((w) => w.material === m)) lw.scenery.sky.windows.find((w) => w.material === m).material = o.material;
    });
    // 땅 결(평평한 무늬만, 튀어나온 물체는 없음)
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 500; i++) {
      const x = rnd() * 512, y = rnd() * 512, rad = 10 + rnd() * 70, v = Math.floor(190 + rnd() * 65);
      for (const dx of [-512, 0, 512]) for (const dy of [-512, 0, 512]) {
        const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad);
        gr.addColorStop(0, `rgba(${v},${v},${v - 15},0.35)`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
        g.fillStyle = gr; g.fillRect(x + dx - rad, y + dy - rad, rad * 2, rad * 2);
      }
    }
    for (let i = 0; i < 30000; i++) { const v = Math.floor(200 + rnd() * 55); g.fillStyle = `rgba(${v},${v},${v - 20},0.45)`; g.fillRect(rnd() * 512, rnd() * 512, 1, 1 + rnd() * 2); }
    const tex = new T.CanvasTexture(c); tex.wrapS = tex.wrapT = T.RepeatWrapping; tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 16;
    scene.traverse((o) => {
      if (!o.isMesh || o.geometry.type !== 'PlaneGeometry' || !o.material.isMeshStandardMaterial) return;
      const p = o.geometry.parameters; if (p.height < 1) return;
      const t = tex.clone(); t.needsUpdate = true; t.repeat.set(p.width / 24, p.height / 24);
      const road = o.material.color.getHex() === new T.Color(0x75695f).getHex();
      o.material = o.material.clone(); o.material.map = t; if (road) o.material.roughness = 0.82;
    });
    const L = SK.sunLight;
    L.shadow.map?.dispose(); L.shadow.map = null; L.shadow.mapSize.set(4096, 4096); L.shadow.radius = 4; L.shadow.bias = -0.0004;
    Object.assign(L.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 1, far: 500 }); L.shadow.camera.updateProjectionMatrix();
  };
  // 시간마다 하늘·빛(게임의 journey.force(p)를 먼저 부른 뒤)
  D.look = (o) => {
    const sunW = new T.Vector3(); SK.sun.getWorldPosition(sunW); D.sunDir.copy(sunW.sub(cam.position).normalize());
    for (const [k, v] of Object.entries(o.sky ?? {})) D.skyU[k].value.set ? D.skyU[k].value.set(v) : (D.skyU[k].value = v);
    const pm = new T.PMREMGenerator(r); const es = new T.Scene(); es.add(new T.Mesh(new T.SphereGeometry(10, 32, 16), skyMat));
    scene.environment = pm.fromScene(es, 0.02).texture; scene.environmentIntensity = o.env ?? 0.45;
    SK.hemi.intensity = o.hemi ?? 0.25; SK.sunLight.intensity = o.sun ?? 3.6; if (o.sunColor) SK.sunLight.color.set(o.sunColor);
    const L = SK.sunLight; L.position.copy(L.target.position).add(new T.Vector3(...(o.lightDir ?? [-60, 22, -30])).normalize().multiplyScalar(250)); L.updateMatrixWorld();
    scene.fog.color.copy(D.skyU.hor.value).multiplyScalar(o.fogK ?? 0.9); scene.fog.near = o.fogNear ?? 70; scene.fog.far = o.fogFar ?? 1000;
    SK.mountains.forEach((m, i) => m.color.lerp(D.skyU.hor.value.clone().multiplyScalar(0.85), [0.45, 0.3, 0.12][i] ?? 0.2));
    if (o.cloudColor) SK.clouds.color.set(o.cloudColor);
    Object.assign(D.compU.exposure, { value: o.exposure ?? 0.95 });
    for (const [k, v] of Object.entries(o.comp ?? {})) D.compU[k].value = v;
    if (o.th !== undefined) bright.uniforms.th.value = o.th;
    r.shadowMap.needsUpdate = true;
  };

  // ---- 각지지 않게: 같은 크기·같은 자리에서 면만 잘게 나누고 매끈하게 비춘다(사실적인 모델로 바꾸지 않음) ----
  // 잎·구름: 공을 잘게 나눈 뒤 낮은 주파수로 부드럽게 울퉁불퉁하게. 나무줄기·원뿔·건초더미: 둘레를 잘게.
  const blob = (detail, k, amp) => {
    const geo = new T.IcosahedronGeometry(1, detail);
    const pos = geo.attributes.position, nor = geo.attributes.normal, v = new T.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).normalize();
      const f = 1 + amp * (Math.sin(v.x * 3.1 + k) * Math.sin(v.y * 2.7 + k * 1.7) + 0.6 * Math.sin(v.z * 4.3 + v.x * 2.1 + k * 0.6));
      nor.setXYZ(i, v.x, v.y, v.z);
      pos.setXYZ(i, v.x * f, v.y * f * (v.y < -0.4 ? 0.85 : 1), v.z * f);
    }
    return geo;
  };
  const swap = new Map();
  const better = (g) => {
    const p = g.parameters ?? {};
    if (g.type === 'IcosahedronGeometry') return p.detail >= 1 ? blob(4, swap.size * 1.3, 0.07) : blob(3, 0, 0.0);
    if (g.type === 'ConeGeometry' && p.radialSegments > 4) return new T.ConeGeometry(p.radius, p.height, 28, 3);
    if (g.type === 'CylinderGeometry' && p.radialSegments > 4) return new T.CylinderGeometry(p.radiusTop, p.radiusBottom, p.height, Math.max(20, p.radialSegments * 3));
    return null;
  };
  D.smooth = () => {
    const mats = new Set();
    const visit = (o) => {
      if (!o.isMesh) return;
      if (!swap.has(o.geometry)) swap.set(o.geometry, better(o.geometry));
      const n = swap.get(o.geometry);
      if (n) o.geometry = n;
      if (o.material.flatShading) mats.add(o.material);
    };
    scene.traverse(visit);
    notes.overlay.traverse(visit);
    for (const m of mats) { m.flatShading = false; m.needsUpdate = true; }
    // 그림자는 조금 덜 선명하게(지도 2048이면 가장자리가 더 번진다)
    const L = SK.sunLight; L.shadow.map?.dispose(); L.shadow.map = null; L.shadow.mapSize.set(2048, 2048);
    return swap.size;
  };

  // ---- 길가 풀숲: 둥근 덩어리 대신 삐죽삐죽한 풀잎 다발과 드문 꽃. 빈자리를 넉넉히 둔다 ----
  const BLADE = new T.ConeGeometry(1, 1, 4, 1).translate(0, 0.5, 0); // 밑동이 원점
  const STEM = new T.CylinderGeometry(0.014, 0.018, 1, 5).translate(0, 0.5, 0);
  const PETAL = new T.SphereGeometry(1, 10, 6);
  const gm = new Map();
  const gmat = (hex) => { if (!gm.has(hex)) gm.set(hex, new T.MeshStandardMaterial({ color: hex, roughness: 0.85 })); return gm.get(hex); };
  const BLADES = [0x7d8a3c, 0x8f9644, 0x6f7d38, 0xa19c4c, 0x889a46];
  const FLOWERS = [[0xf4efe2, 0xf2c14e], [0xf2c65c, 0xe39a3a], [0xe8a0a8, 0xf6d86b], [0xb9a6d9, 0xf6d86b]];
  D.grass = (opt = {}) => {
    let s = 21;
    const rr = (a = 0, b = 1) => { s = (s * 16807) % 2147483647; return a + (s / 2147483647) * (b - a); };
    const keep = opt.keep ?? 0.6, flower = opt.flower ?? 0.32;
    let n = 0;
    for (const it of lw.scenery.layers.roadside.items) {
      const g = it.object;
      if (!g.isGroup || !(g.userData.slot || g.children.some((c) => c.geometry.type === 'IcosahedronGeometry'))) continue;
      g.userData.slot = true;
      g.clear();
      if (rr() > keep) continue; // 빈자리
      n++;
      const blades = Math.floor(rr(12, 22)), h0 = rr(0.5, 0.95);
      const base = BLADES[Math.floor(rr(0, BLADES.length))];
      for (let i = 0; i < blades; i++) {
        const m = new T.Mesh(BLADE, gmat(base));
        const h = h0 * rr(0.55, 1.15), a = rr(0, Math.PI * 2), tilt = rr(0.08, 0.45);
        m.position.set(Math.cos(a) * rr(0, 0.22), 0, Math.sin(a) * rr(0, 0.14));
        m.scale.set(rr(0.05, 0.085), h, rr(0.018, 0.03));
        m.rotation.set(Math.sin(a) * tilt, a, Math.cos(a) * tilt);
        m.material = gmat(new T.Color(base).multiplyScalar(rr(0.85, 1.15)).getHex() & 0xffffff);
        m.userData.grass = true;
        m.receiveShadow = true;
        g.add(m);
      }
      if (rr() < flower) {
        const [petal, center] = FLOWERS[Math.floor(rr(0, FLOWERS.length))];
        const heads = Math.floor(rr(1, 4));
        for (let j = 0; j < heads; j++) {
          const fh = h0 * rr(0.85, 1.3), fx = rr(-0.2, 0.2), fz = rr(-0.08, 0.08), r = rr(0.075, 0.1);
          const stem = new T.Mesh(STEM, gmat(0x6f8a3a)); stem.position.set(fx, 0, fz); stem.scale.y = fh; stem.userData.grass = true; g.add(stem);
          for (let k = 0; k < 5; k++) {
            const p = new T.Mesh(PETAL, gmat(petal)); const ang = (k / 5) * Math.PI * 2 + j;
            p.position.set(fx + Math.cos(ang) * r * 0.7, fh, fz + Math.sin(ang) * r * 0.7); p.scale.set(r * 0.85, 0.02, r * 0.85); p.userData.grass = true; g.add(p);
          }
          const c = new T.Mesh(PETAL, gmat(center)); c.position.set(fx, fh + 0.012, fz); c.scale.set(r * 0.5, 0.03, r * 0.5); c.userData.grass = true; g.add(c);
        }
      }
    }
    return n;
  };
  return D;
}
