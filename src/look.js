import * as THREE from 'three';

// 사실적인 하늘과 빛(4-4단계, plan.md 결정 9~12). 셰이더는 "적당히" 쓴다.
// 1) 하늘: 빛이 흩어지는 것처럼 보이는 그라데이션 + 해 둘레 빛 + 구름층. 이 하늘로 물체도 은은하게 비춘다(환경광).
// 2) 풍경을 한 장에 그린 뒤 다듬는다: 맞닿은 곳의 그늘(주변 차폐), 해 쪽 빛줄기, 밝은 곳의 빛 번짐,
//    영화처럼 밝기를 눌러 담기(ACES), 채도, 가장자리 어둡게.
//    (필름 입자는 화면 전체에 미세한 반점처럼 보여서 뺐다. 2026-12-04 사용자 의견)
// 3) 노트(overlay)는 다듬지 않고 그 위에 그대로 그린다. 노트가 풍경에 묻히지 않게 한다.
// low(휴대폰)는 주변 차폐와 빛줄기를 빼고 그린다.
const VS = 'varying vec2 vUv; void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}';

const SKY_FS = `uniform vec3 sunDir,zen,hor,glow,sunCol,ground,cLit,cShade; uniform float k,cov,seed; varying vec3 vDir;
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
   c=mix(c, cl, m*smoothstep(0.003,0.05,h)); }
 if(h<0.) c=mix(c, ground, clamp(-h*12.,0.,1.));
 gl_FragColor=vec4(c*k,1.);}`;

// 가림 판정: 둘레의 점이 이 면에서 15° 넘게 솟아 있을 때만 가린 것으로 친다. 비스듬히 보면 1cm 높이의 차선 페인트도
// 깊이 차이가 커 보여서, 깊이만 비교하면 도로 선을 따라 점무늬 그늘이 생겼다(2026-12-08).
const AO_FS = `uniform sampler2D depth; uniform mat4 proj, projInv; uniform vec3 kernel[16]; uniform float radius, power; varying vec2 vUv;
vec3 vp(vec2 uv){ float d=texture2D(depth,uv).x; vec4 c=projInv*vec4(uv*2.-1., d*2.-1., 1.); return c.xyz/c.w; }
float b2(vec2 q){ return mod(q.x*2.+q.y*3.,4.); }
float bayer(vec2 q){ return 4.*b2(mod(q,2.))+b2(mod(floor(q/2.),2.)); }
void main(){ float d0=texture2D(depth,vUv).x; if(d0>=0.99999){gl_FragColor=vec4(1.,1e4,0.,1.);return;}
 vec3 p=vp(vUv); vec3 n=normalize(cross(dFdx(p),dFdy(p)));
 float ang=(bayer(floor(gl_FragCoord.xy))+0.5)/16.*6.2832;
 vec3 rv=vec3(cos(ang),sin(ang),0.); vec3 t=rv-n*dot(rv,n); t=length(t)<1e-3?normalize(cross(n,vec3(0.,0.,1.))):normalize(t); vec3 b=cross(n,t); mat3 tbn=mat3(t,b,n);
 float rad=radius*clamp(-p.z/12.,0.6,6.); float occ=0.;
 for(int i=0;i<16;i++){ vec3 s=p+tbn*kernel[i]*rad; vec4 o=proj*vec4(s,1.); o.xy/=o.w; vec2 uv=o.xy*0.5+0.5; if(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.) continue; vec3 q=vp(uv); if(q.z<s.z+0.02*rad) continue; vec3 v=q-p; float L=length(v); occ+= smoothstep(0.15,0.4,dot(v,n)/max(L,1e-4))*(1.-smoothstep(rad,2.*rad,L)); }
 float far=smoothstep(70.,130.,-p.z); // 멀리 있는 산과 언덕은 그늘을 넣지 않는다
 gl_FragColor=vec4(mix(pow(1.-occ/16.,power),1.,far),-p.z,0.,1.);}`;
// 멀리(130m 넘게) 있는 것은 그늘을 넣지 않는다. 산과 언덕이 겹친 윤곽선을 따라 점무늬 그늘이 생겨서 자글자글해 보였다.
// 사용자: "언덕 윤곽선도 마찬가지의 문제를 겪고있는거같고 제일 왼쪽 산 능선은 아직 문제가 있는듯"(2026-12-09)
// AO 잡음 지우기: 4×4 칸(회전 무늬 한 벌)을 평균 내되, 깊이가 많이 다른 칸은 빼서 경계 너머로 번지지 않게 한다.
// 예전에는 화소마다 무작위로 돌리고 경계와 상관없이 흐려서, 도로 끝 턱 아래에 어두운 얼룩이 줄지어 생겼다(2026-12-08).
const AOBLUR_FS = `uniform sampler2D t; uniform vec2 px; varying vec2 vUv;
void main(){ vec2 c=texture2D(t,vUv).rg; if(c.y>9e3){gl_FragColor=vec4(1.,c.y,0.,1.);return;}
 float s=0., w=0.;
 for(int i=0;i<4;i++) for(int j=0;j<4;j++){ vec2 o=vec2(float(i)-2.,float(j)-2.); vec2 q=texture2D(t,vUv+o*px).rg;
  float k=1./(1.+pow(abs(q.y-c.y)/(0.05*c.y+0.05),2.)); s+=q.x*k; w+=k; }
 gl_FragColor=vec4(s/w,c.y,0.,1.);}`;

const BLUR_FS = 'uniform sampler2D t; uniform vec2 dir; varying vec2 vUv; void main(){ vec3 s=texture2D(t,vUv).rgb*0.227; s+=(texture2D(t,vUv+dir*1.384).rgb+texture2D(t,vUv-dir*1.384).rgb)*0.316; s+=(texture2D(t,vUv+dir*3.23).rgb+texture2D(t,vUv-dir*3.23).rgb)*0.07; gl_FragColor=vec4(s,1.);}';
// 빛줄기: 하늘이 보이는 곳만 남겨 해 쪽으로 번지게 한다.
const MASK_FS = 'uniform sampler2D t,depth; uniform vec2 sun; uniform float asp; varying vec2 vUv; void main(){ float sky=step(0.99999,texture2D(depth,vUv).x); vec3 c=texture2D(t,vUv).rgb; vec2 d=vUv-sun; d.x*=asp; float f=exp(-length(d)*3.); gl_FragColor=vec4(c*sky*f,1.);}';
const RAYS_FS = 'uniform sampler2D t; uniform vec2 sun; uniform float decay,dens; varying vec2 vUv; void main(){ vec2 uv=vUv; vec2 st=(uv-sun)*dens/64.; vec3 acc=vec3(0.); float w=1.; for(int i=0;i<64;i++){ uv-=st; acc+=texture2D(t,uv).rgb*w; w*=decay; } gl_FragColor=vec4(acc/28.,1.);}';
// 빛 번짐용으로 줄일 때는 줄어든 한 칸에 들어가는 원래 화소 4×4를 모두 본다(겹선형 표본 4개).
// 예전처럼 한 점만 보면 아주 작고 밝은 것(가로등 전구)이 칸에 걸리느냐에 따라 빛 번짐이 커졌다 작아졌다 깜빡였다(2026-12-08).
const BOX = `uniform sampler2D t; uniform vec2 px; varying vec2 vUv;
vec3 tap(vec2 o){ return texture2D(t, vUv + o*px).rgb; }`;
const BRIGHT_FS = `${BOX} uniform float th;
vec3 cut(vec3 c){ float l=dot(c,vec3(.2126,.7152,.0722)); return c*smoothstep(th,th+0.8,l); }
void main(){ gl_FragColor=vec4((cut(tap(vec2(-1,-1)))+cut(tap(vec2(1,-1)))+cut(tap(vec2(-1,1)))+cut(tap(vec2(1,1))))*0.25,1.);}`;
const COPY_FS = `${BOX}
void main(){ gl_FragColor=vec4((tap(vec2(-1,-1))+tap(vec2(1,-1))+tap(vec2(-1,1))+tap(vec2(1,1)))*0.25,1.);}`;
const COMP_FS = `uniform sampler2D t,ao,rays,b1,b2; uniform float exposure,rayK,bloom,aoK,vig,sat; varying vec2 vUv;
vec3 aces(vec3 x){ mat3 m1=mat3(0.59719,0.07600,0.02840,0.35458,0.90834,0.13383,0.04823,0.01566,0.83777); mat3 m2=mat3(1.60475,-0.10208,-0.00327,-0.53108,1.10813,-0.07276,-0.07367,-0.00605,1.07602); vec3 v=m1*x; vec3 a=v*(v+0.0245786)-0.000090537; vec3 b=v*(0.983729*v+0.4329510)+0.238081; return clamp(m2*(a/b),0.,1.);}
vec3 toSRGB(vec3 c){c=max(c,0.);return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-0.055,step(0.0031308,c));}
void main(){ vec3 c=texture2D(t,vUv).rgb; float a=texture2D(ao,vUv).r; c*=mix(1.,a,aoK);
 c+=texture2D(rays,vUv).rgb*rayK; c+=(texture2D(b1,vUv).rgb*0.6+texture2D(b2,vUv).rgb)*bloom;
 c*=exposure; c=aces(c); float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(vec3(l),c,sat);
 c=toSRGB(c); vec2 d=vUv-0.5; d.x*=1.5; c*=1.-vig*smoothstep(0.35,1.1,length(d)); gl_FragColor=vec4(c,1.);}`;

// 하늘 색 이름(journey.js의 SCENES와 같다)
export const SKY_KEYS = ['zen', 'hor', 'glow', 'sunCol', 'ground', 'cLit', 'cShade'];

export function createLook(renderer, scene, camera, { low = false } = {}) {
  const sm = (uniforms, fragmentShader) => new THREE.ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader, depthTest: false, depthWrite: false });
  const qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  const qs = new THREE.Scene();
  qs.add(quad);
  const pass = (m, target) => { quad.material = m; renderer.setRenderTarget(target); renderer.render(qs, qc); };

  // ---- 하늘 ----
  const sunDir = new THREE.Vector3(0, 0.2, -1).normalize();
  const skyU = {
    sunDir: { value: sunDir }, k: { value: 0.9 }, cov: { value: 0.42 }, seed: { value: 3.7 },
    ...Object.fromEntries(SKY_KEYS.map((key) => [key, { value: new THREE.Color() }])),
  };
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU, fragmentShader: SKY_FS,
    vertexShader: 'varying vec3 vDir; void main(){ vDir=normalize((modelMatrix*vec4(position,1.)).xyz - cameraPosition); gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.); gl_Position.z=gl_Position.w*0.99999;}',
  });
  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(1200, 48, 24), skyMat);
  skyMesh.renderOrder = -10;
  skyMesh.frustumCulled = false;
  scene.add(skyMesh);
  // 환경광: 하늘을 작은 공에 그려 물체를 은은하게 비춘다. 매 장면 만들면 무거워서 진행률이 ENV_STEP만큼 바뀔 때마다 만든다.
  // 간격이 크면(예전 0.01, 약 1.5초) 만들 때마다 화면 전체가 한 번에 어두워져 깜빡여 보였다. 0.001이면 약 0.15초마다 아주 조금씩 바뀐다.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), skyMat));
  let env = null, envAt = -1;
  const ENV_STEP = low ? 0.002 : 0.001;

  // ---- 다듬기 ----
  const kernel = [];
  let sd = 5;
  const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  for (let i = 0; i < 16; i++) {
    const v = new THREE.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd()).normalize();
    let s = i / 16; s = 0.1 + 0.9 * s * s;
    kernel.push(v.multiplyScalar(s * (0.3 + rnd() * 0.7)));
  }
  const ao = sm({ depth: { value: null }, proj: { value: new THREE.Matrix4() }, projInv: { value: new THREE.Matrix4() }, kernel: { value: kernel }, radius: { value: 0.9 }, power: { value: 1.6 } }, AO_FS);
  const aoBlur = sm({ t: { value: null }, px: { value: new THREE.Vector2() } }, AOBLUR_FS);
  const blur = sm({ t: { value: null }, dir: { value: new THREE.Vector2() } }, BLUR_FS);
  const mask = sm({ t: { value: null }, depth: { value: null }, sun: { value: new THREE.Vector2() }, asp: { value: 1 } }, MASK_FS);
  const rays = sm({ t: { value: null }, sun: { value: new THREE.Vector2() }, decay: { value: 0.965 }, dens: { value: 0.9 } }, RAYS_FS);
  const bright = sm({ t: { value: null }, th: { value: 1.2 }, px: { value: new THREE.Vector2() } }, BRIGHT_FS);
  const copy = sm({ t: { value: null }, px: { value: new THREE.Vector2() } }, COPY_FS);
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  white.needsUpdate = black.needsUpdate = true;
  const compU = {
    t: { value: null }, ao: { value: white }, rays: { value: black }, b1: { value: null }, b2: { value: null },
    exposure: { value: 0.95 }, rayK: { value: 0.45 }, bloom: { value: 0.2 }, aoK: { value: 0.8 }, vig: { value: 0.25 }, sat: { value: 1.15 },
  };
  const comp = sm(compU, COMP_FS);

  let W = 1, H = 1, targets = null;
  const mk = (w, h) => new THREE.WebGLRenderTarget(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)), { type: THREE.HalfFloatType });
  function setSize() {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    if (targets && size.x === W && size.y === H) return;
    W = size.x; H = size.y;
    if (targets) Object.values(targets).forEach((t) => t.dispose());
    const depthTexture = new THREE.DepthTexture(W, H);
    depthTexture.type = THREE.FloatType;
    // 풍경 한 장. 따로 그리는 그림에는 캔버스의 안티에일리어싱이 적용되지 않아서, 도로 끝 흰 선처럼 가는 선이
    // 계단처럼 끊겨 검은 점이 줄지어 보였다(2026-12-08 사용자 의견). 여러 번 샘플링(MSAA)해 가장자리를 매끈하게 한다.
    const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthTexture, samples: low ? 2 : 4 });
    targets = { rt, b1: mk(W / 4, H / 4), b2: mk(W / 4, H / 4), c1: mk(W / 16, H / 16), c2: mk(W / 16, H / 16) };
    if (!low) Object.assign(targets, { aoA: mk(W / 2, H / 2), aoB: mk(W / 2, H / 2), grA: mk(W / 4, H / 4), grB: mk(W / 4, H / 4) });
    compU.t.value = rt.texture;
    compU.b1.value = targets.b1.texture;
    compU.b2.value = targets.c1.texture;
    if (!low) {
      ao.uniforms.depth.value = mask.uniforms.depth.value = depthTexture;
      mask.uniforms.t.value = rt.texture;
      compU.ao.value = targets.aoB.texture;
      aoBlur.uniforms.t.value = targets.aoA.texture;
      aoBlur.uniforms.px.value.set(1 / targets.aoA.width, 1 / targets.aoA.height);
      compU.rays.value = targets.grA.texture;
    }
  }

  function blurTwice(a, b, w, h, scale, times) {
    for (let k = 0; k < times; k++) {
      blur.uniforms.t.value = a.texture; blur.uniforms.dir.value.set(scale / w, 0); pass(blur, b);
      blur.uniforms.t.value = b.texture; blur.uniforms.dir.value.set(0, scale / h); pass(blur, a);
    }
  }

  const sunPoint = new THREE.Vector3();
  function render(overlay) {
    setSize();
    const t = targets;
    renderer.setRenderTarget(t.rt);
    renderer.clear();
    renderer.render(scene, camera);
    if (!low) {
      ao.uniforms.proj.value.copy(camera.projectionMatrix);
      ao.uniforms.projInv.value.copy(camera.projectionMatrixInverse);
      pass(ao, t.aoA);
      pass(aoBlur, t.aoB);
      sunPoint.copy(camera.position).addScaledVector(sunDir, 500).project(camera);
      mask.uniforms.sun.value.set(sunPoint.x * 0.5 + 0.5, sunPoint.y * 0.5 + 0.5);
      rays.uniforms.sun.value.copy(mask.uniforms.sun.value);
      mask.uniforms.asp.value = W / H;
      if (compU.rayK.value > 0.001) { pass(mask, t.grB); rays.uniforms.t.value = t.grB.texture; pass(rays, t.grA); }
    }
    bright.uniforms.t.value = t.rt.texture;
    bright.uniforms.px.value.set(1 / W, 1 / H);
    pass(bright, t.b1);
    blurTwice(t.b1, t.b2, W / 4, H / 4, 1, 2);
    copy.uniforms.t.value = t.b1.texture;
    copy.uniforms.px.value.set(4 / W, 4 / H);
    pass(copy, t.c1);
    blurTwice(t.c1, t.c2, W / 16, H / 16, 1, 3);
    pass(comp, null);
    if (overlay) {
      renderer.clearDepth();
      renderer.render(overlay, camera);
    }
  }

  // o: journey.js가 섞은 값. { sky: {zen, hor, …(Color)}, cov, k, exposure, th, bloom, rayK, sat, aoK, vig }
  // p: 곡 진행률(환경광을 언제 다시 만들지 정한다)
  function set(o, p) {
    for (const key of SKY_KEYS) skyU[key].value.copy(o.sky[key]);
    skyU.cov.value = o.cov;
    skyU.k.value = o.k;
    for (const key of ['exposure', 'bloom', 'sat', 'vig']) compU[key].value = o[key];
    compU.aoK.value = low ? 0 : o.aoK;
    compU.rayK.value = low ? 0 : o.rayK;
    bright.uniforms.th.value = o.th;
    if (!env || Math.abs(p - envAt) >= ENV_STEP) {
      envAt = p;
      env?.dispose();
      env = pmrem.fromScene(envScene, 0.02);
      scene.environment = env.texture;
    }
    scene.environmentIntensity = o.env;
  }

  // 해의 자리(월드 좌표)로 하늘의 해와 빛줄기 방향을 정한다.
  const aimSun = (p) => sunDir.copy(p).sub(camera.position).normalize();

  return { sky: skyMesh, sunDir, set, render, setSize, aimSun, uniforms: compU }; // uniforms: 개발용(효과를 하나씩 끄고 비교)
}
