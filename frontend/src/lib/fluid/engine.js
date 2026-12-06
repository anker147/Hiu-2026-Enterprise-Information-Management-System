/**
 * 流体玻璃卡片引擎（PRD §6.6）
 *
 * Shader 核心公式复用 fluidglass-ui skill 的 Canonical Fragment Shader
 * （FBM/domain-warp 流体 + 鼠标扰动 + reveal 左侧克制遮罩 + plume 光羽）。
 * 唯一改动：高光常量 vec3(.34,1.0,.90) 参数化为 u_glow，使其跟随卡片配色
 * （canonical 默认 Cyan 时取值等价，行为不变）。
 *
 * 规范约束（来自 canonical material core）：
 * - Canvas 透明：alpha:true + premultipliedAlpha:false + clearColor(0,0,0,0)
 * - 禁止全屏不透明纹理覆盖卡片
 * - surfaceOpacity 默认 0.08
 * - 流体左侧克制（reveal 由 shader 内部保证，不改公式）
 */

const VERT = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG = `
precision highp float;
varying vec2 v_uv;
uniform vec2 u_resolution;
uniform vec2 u_mouse;
uniform vec2 u_mouseVelocity;
uniform float u_mouseMix;
uniform float u_time;
uniform float u_speed;
uniform float u_intensity;
uniform float u_pointer;
uniform float u_seed;
uniform float u_surfaceOpacity;
uniform vec3 u_colorA;
uniform vec3 u_colorB;
uniform vec3 u_colorC;
uniform vec3 u_glow;

float hash(vec2 p){
  p=fract(p*vec2(123.34,456.21));
  p+=dot(p,p+45.32);
  return fract(p.x*p.y);
}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),f.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),f.x),f.y);
}
float fbm(vec2 p){
  float value=0.0;
  float amp=.53;
  mat2 rot=mat2(.80,-.60,.60,.80);
  for(int i=0;i<5;i++){
    value+=amp*noise(p);
    p=rot*p*2.02+vec2(17.13,9.27);
    amp*=.49;
  }
  return value;
}
float softBlob(vec2 p,vec2 center,float radius,float softness){
  return 1.0-smoothstep(radius-softness,radius+softness,length(p-center));
}
void main(){
  vec2 uv=v_uv;
  float aspect=u_resolution.x/max(1.0,u_resolution.y);
  vec2 p=(uv-.5)*vec2(aspect,1.0);
  vec2 mouse=(u_mouse-.5)*vec2(aspect,1.0);
  vec2 delta=p-mouse;
  float dist=length(delta);
  float mouseField=exp(-dist*dist*7.2)*u_mouseMix*u_pointer;
  vec2 normal=delta/max(dist,.035);
  vec2 tangent=vec2(-normal.y,normal.x);
  p+=normal*mouseField*.115+tangent*mouseField*(u_mouseVelocity.x-u_mouseVelocity.y)*.045;

  float t=u_time*u_speed;
  vec2 seedVec=vec2(u_seed*1.713,u_seed*.937);
  float w1=fbm(p*1.22+seedVec+vec2(t*.075,-t*.052));
  float w2=fbm(p*1.54-seedVec*.37+vec2(-t*.057,t*.064)+w1*.82);
  vec2 q=p+(vec2(w1,w2)-.5)*(.58*u_intensity);
  float broad=fbm(q*1.12+vec2(t*.041,-t*.033));
  float detail=fbm(q*2.18+vec2(-t*.083,t*.057)+broad*.95);
  float ribbon=.5+.5*sin(q.x*3.15+q.y*.76+detail*5.0+t*.25+u_seed);
  float colorMix=smoothstep(.16,.88,broad*.61+ribbon*.39);
  vec3 fluid=mix(u_colorA,u_colorB,colorMix);
  float shadow=smoothstep(.43,.84,detail*.69+(.5+.5*sin(q.y*4.2-q.x*.8-t*.17))*.31);
  fluid=mix(fluid,u_colorC,shadow*.74);

  float plume1=softBlob(p,vec2(aspect*.23+.12*sin(t*.08+u_seed),.16*cos(t*.11+u_seed)),.52,.38);
  float plume2=softBlob(p,vec2(aspect*.39+.10*cos(t*.07-u_seed),-.24+.11*sin(t*.09)),.43,.34);
  float haze=clamp(plume1*.72+plume2*.58,0.0,1.0);
  float reveal=smoothstep(.055,.735,uv.x+(.5-broad)*.27+.070*sin(uv.y*4.0+t*.12));
  reveal*=mix(.70,1.0,haze);
  reveal=clamp(reveal*u_intensity,0.0,1.0);

  float spec=pow(clamp(1.0-abs(detail-.52)*2.0,0.0,1.0),5.0)*reveal;
  float caustic=pow(clamp(.52+.48*sin((q.x-q.y)*5.2+detail*7.0-t*.18),0.0,1.0),7.0)*reveal;
  vec3 glowFluid=mix(fluid,u_glow,spec*.18+caustic*.09);
  glowFluid*=.78+.25*haze;
  glowFluid=mix(glowFluid,glowFluid*.70,u_surfaceOpacity*.34);
  float filament=smoothstep(.48,.86,detail)*reveal;
  float density=clamp(reveal*(.36+.48*haze)+filament*.22+mouseField*.28,0.0,1.0);
  float alpha=clamp(.035*haze+density*(.24+.50*u_intensity)+spec*.08+u_surfaceOpacity*density*.14,0.0,.92);
  float edgeFade=smoothstep(1.08,.70,length((uv-.5)*vec2(1.0,.92)));
  alpha*=edgeFade;
  glowFluid=pow(max(glowFluid,0.0),vec3(.94));
  gl_FragColor=vec4(glowFluid,alpha);
}
`;

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
const lightened = (rgb) => rgb.map((v) => Math.min(1, v * 0.72 + 0.42));

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    throw new Error('shader: ' + gl.getShaderInfoLog(sh));
  }
  return sh;
}

/** 检测 WebGL 可用性（降级条件：无 WebGL → CSS fallback，PRD §6.7） */
export function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl') || c.getContext('experimental-webgl'));
  } catch {
    return false;
  }
}

/**
 * 创建单张流体玻璃卡片渲染器。
 * opts: { colorA, colorB, colorC, seed, speed, intensity, surfaceOpacity, pointer }
 * 返回 { destroy(), setQuality(profile), cssFallback } 或 null（不支持时）
 */
export function createFluidCard(canvas, opts = {}) {
  const gl = canvas.getContext('webgl', {
    alpha: true,
    premultipliedAlpha: false,
    antialias: false,
    depth: false,
    stencil: false,
  });
  if (!gl) return null;

  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);

  // 全屏三角带
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a_pos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const U = {};
  for (const name of ['u_resolution', 'u_mouse', 'u_mouseVelocity', 'u_mouseMix', 'u_time',
    'u_speed', 'u_intensity', 'u_pointer', 'u_seed', 'u_surfaceOpacity',
    'u_colorA', 'u_colorB', 'u_colorC', 'u_glow']) {
    U[name] = gl.getUniformLocation(prog, name);
  }

  let colorA = hexToRgb(opts.colorA || '#5B8CFF');
  let colorB = hexToRgb(opts.colorB || '#38BDF8');
  let colorC = hexToRgb(opts.colorC || '#172554');
  // 高光色 = B 向白提亮（palette 驱动，替代 canonical 硬编码 cyan 高光）
  let glow = lightened(colorB);

  /** 更新配色（系统调色板切换时由宿主调用）：只换 uniform，着色器与动画状态不变 */
  function setColors(c = {}) {
    if (c.colorA) colorA = hexToRgb(c.colorA);
    if (c.colorB) colorB = hexToRgb(c.colorB);
    if (c.colorC) colorC = hexToRgb(c.colorC);
    glow = lightened(colorB);
  }

  const state = {
    speed: opts.speed ?? 0.9,
    intensity: opts.intensity ?? 0.62,
    pointer: opts.pointer ?? 1,
    seed: opts.seed ?? Math.random() * 10,
    surface: opts.surfaceOpacity ?? 0.08,
  };

  const mouse = { x: 0.5, y: 0.62, vx: 0, vy: 0, inside: 0, insideT: 0 };

  let dprCap = 2;        // quality: high
  let frameSkip = 1;     // quality: eco → 每 2 帧渲染一次
  let frameCount = 0;

  function setQuality(profile) {
    if (profile === 'high') { dprCap = 2; frameSkip = 1; }
    else if (profile === 'balanced') { dprCap = 1.35; frameSkip = 1; }
    else if (profile === 'eco') { dprCap = 1; frameSkip = 2; }
  }

  let w = 0;
  let h = 0;
  function resize() {
    // 零尺寸（样式未就绪/元素未挂载）时跳过，等待循环内自愈校验
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;
    if (!cw || !ch) return;
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    w = cw;
    h = ch;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  let raf = 0;
  let running = false;
  let visible = true;
  const t0 = performance.now();

  function draw(t) {
    gl.uniform2f(U.u_resolution, canvas.width, canvas.height);
    gl.uniform2f(U.u_mouse, mouse.x, mouse.y);
    gl.uniform2f(U.u_mouseVelocity, mouse.vx, mouse.vy);
    gl.uniform1f(U.u_mouseMix, mouse.inside);
    gl.uniform1f(U.u_time, (t - t0) / 1000);
    gl.uniform1f(U.u_speed, state.speed);
    gl.uniform1f(U.u_intensity, state.intensity);
    gl.uniform1f(U.u_pointer, state.pointer);
    gl.uniform1f(U.u_seed, state.seed);
    gl.uniform1f(U.u_surfaceOpacity, state.surface);
    gl.uniform3fv(U.u_colorA, colorA);
    gl.uniform3fv(U.u_colorB, colorB);
    gl.uniform3fv(U.u_colorC, colorC);
    gl.uniform3fv(U.u_glow, glow);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function loop(t) {
    if (!running) return;
    // 鼠标平滑：位置 lerp + 速度衰减 + 进出淡入淡出
    mouse.vx *= 0.86;
    mouse.vy *= 0.86;
    mouse.inside += (mouse.insideT - mouse.inside) * 0.07;
    frameCount++;
    // 尺寸自愈：首帧后与每 30 帧校验一次布局尺寸，防 RO 时序问题
    if (frameCount === 2 || frameCount % 30 === 0) {
      if (canvas.clientWidth !== w || canvas.clientHeight !== h) resize();
    }
    if (frameCount % frameSkip === 0 && visible) draw(t);
    raf = requestAnimationFrame(loop);
  }

  function start() {
    if (running) return;
    running = true;
    gl.clearColor(0, 0, 0, 0);
    resize();
    raf = requestAnimationFrame(loop);
  }
  function stop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  // 指针交互（挂在宿主元素上，配 PRD hover 3D tilt 共用同一块卡片区域）
  function bindPointer(el) {
    const onMove = (e) => {
      const rect = el.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width;
      const ny = (e.clientY - rect.top) / rect.height;
      mouse.vx = mouse.vx * 0.5 + (nx - mouse.x) * 0.5;
      mouse.vy = mouse.vy * 0.5 + (ny - mouse.y) * 0.5;
      mouse.x = Math.min(1.2, Math.max(-0.2, nx));
      mouse.y = Math.min(1.2, Math.max(-0.2, ny));
      mouse.insideT = 1;
    };
    const onLeave = () => { mouse.insideT = 0; };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', onLeave);
    return () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
    };
  }

  const ro = new ResizeObserver(() => resize());
  ro.observe(canvas);
  const io = new IntersectionObserver((entries) => { visible = entries[0]?.isIntersecting ?? true; });
  io.observe(canvas);
  const onVis = () => { document.hidden ? stop() : start(); };
  document.addEventListener('visibilitychange', onVis);

  start();

  return {
    setQuality,
    setColors,
    bindPointer,
    destroy() {
      stop();
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
    },
  };
}
