// A single, bounded quad in the existing Three scene. Intersect the view ray
// with the planet, its ring plane and its two moons, in planet radii.
(function installHomeSky() {
  'use strict';
  const home = document.querySelector('#empty-home');
  const slot = document.querySelector('#sy-orbit');
  const toggle = document.querySelector('#sy-sky-toggle');
  const sky = document.querySelector('#sy-night');
  if (!slot || !toggle || !home || !sky) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const preference = 'shinayuu-orbit-v1';
  let enabled = true;
  try { enabled = localStorage.getItem(preference) !== 'off'; } catch (_) {}
  let mesh, width = 0, height = 0, radius = 0, cx = 0, cy = 0;
  let mouseX = 0, mouseY = 0, dx = 0, dy = 0;
  const shader = `
    varying vec2 plane;
    uniform float phase;
    uniform vec2 gaze;
    uniform sampler2D strata;
    float band(float v) {
      return texture2D(strata,vec2(fract(v),.5)).r;
    }
    vec4 moon(vec2 d, float radius, vec3 light) {
      vec2 v = d/radius;
      float l = dot(v,v);
      if(l>1.)return vec4(0.);
      float lit = dot(vec3(v,sqrt(1.-l)),light);
      return vec4(.035,.048,.12,1.)+vec4(vec3(.76,.8,1.)*(max(lit,0.)+.38*pow(l,7.)),0.);
    }
    void main(){
      vec2 p=plane-gaze*.051;
      float angle=.396+gaze.x*.034;
      float si=sin(angle),co=cos(angle);
      p=mat2(co,-si,si,co)*p;
      vec3 light=normalize(vec3(-.54,.82,-.17));
      float tilt=.238+gaze.y*.065+sin(phase*.31)*.026;
      float ct=sqrt(1.-tilt*tilt);
      vec3 north=vec3(0.,ct,tilt);
      float r=length(p);
      vec3 ice=vec3(.41,.73,1.);
      vec3 rose=vec3(1.,.61,.86);
      vec3 tint=mix(ice,rose,smoothstep(-1.,1.,p.x));
      float halo=exp(-abs(r-1.)*5.)*.38+.115*exp(-abs(r-1.)*1.6);
      vec4 outCol=vec4(tint,halo*clamp(.7+.42*p.y,.1,1.));
      if(r<1.){
        vec3 n=vec3(p,sqrt(1.-r*r));
        float u=dot(n,north);
        float longitude=atan(n.x,n.z)+phase*.16;
        float v=u+.016*sin(longitude*6.+u*18.)+.007*cos(22.*longitude+u*74.);
        float cloud=.46*band(v*.021+.42)+.36*band(v*.103)+.18*band(v*.57);
        float sun=dot(light,n);
        float fres=pow(1.-n.z,2.);
        vec3 albedo=mix(vec3(.27,.32,.77),vec3(.82,.65,1.),cloud);
        albedo=mix(albedo,vec3(1.,.75,.75),smoothstep(.53,.85,u)*.69);
        float shadow=0.;
        if(u<0.){
          float s=length(n-light*u/dot(light,north));
          shadow=.76*smoothstep(1.16,1.26,s)*(1.-smoothstep(1.98,2.15,s));
        }
        vec3 col=vec3(.027,.04,.124)+vec3(.085,.085,.17)*cloud;
        col+=albedo*(.68+cloud*.53)*pow(max(.0,sun+.13),.68)*(1.-shadow);
        col+=tint*(.18*fres+.82*pow(1.-n.z,4.)+.4*max(sun,0.)*pow(r,5.));
        col+=ice*.17*pow(max(.0,-p.y),4.);
        outCol=mix(outCol,vec4(col,1.),1.-smoothstep(.988,1.,r));
      }
      // The near arc occludes the planet. The far arc is eclipsed by it.
      vec3 hit=vec3(p,-p.y*ct/tilt);
      float d=length(hit);
      if(d>1.14 && d<2.56 && (r>1. || hit.z>0.)){
        float s=dot(hit,light);
        float shade=s<0. ? smoothstep(.81,1.08,length(hit-s*light)) : 1.;
        float k=.38+.36*band(d*.083)+.26*band(d*.296);
        float ring=smoothstep(1.14,1.53,d)*(1.-smoothstep(1.83,2.13,d))*(1.-.88*exp(-pow(abs(d-1.82)*56.,2.)));
        ring+=.51*exp(-abs(d-2.16)*94.)+.32*exp(-abs(d-2.39)*124.)+.48*exp(-abs(d-1.32)*125.);
        float line=ring*(.44+.78*k)*(.18+.82*shade);
        vec3 dust=mix(tint,vec3(.96,.96,1.),k*.64);
        outCol.rgb=mix(outCol.rgb,dust*(.73+k*.43),min(1.,line/max(.005,outCol.a+line*(1.-outCol.a))));
        outCol.a+=line*(1.-outCol.a);
      }
      vec4 m=moon(p-vec2(1.39,.53+sin(phase*.7)*.052)-gaze*.092,.108,light);
      if(m.a==0.)m=moon(p-vec2(-1.57,.35+cos(phase*.47)*.07)+gaze*.07,.059,light);
      gl_FragColor=m.a>0.?m:outCol;
    }`;
  function makeWorld() {
    if (!window.scene || !window.THREE || !(window.renderer instanceof THREE.WebGLRenderer)) return;
    let seed=1362;
    const bytes = new Uint8Array(2048);
    for (let i=0; i<bytes.length; ++i) {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      bytes[i]=seed>>>24;
    }
    const tex = new THREE.DataTexture(bytes,512,1,THREE.RGBAFormat);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate=true;
    const uniforms = {
      bounds:{value:new THREE.Vector4()}, phase:{value:0}, gaze:{value:new THREE.Vector2()}, strata:{value:tex}
    };
    const material = new THREE.ShaderMaterial({
      uniforms, transparent:true, depthWrite:false, depthTest:false,
      vertexShader:`varying vec2 plane;
        uniform vec4 bounds;
        void main() {
          plane=position.xy*vec2(2.6,1.6);
          gl_Position=vec4(plane*bounds.zw+bounds.xy,0.,1.);
        }`,
      fragmentShader:shader
    });
    mesh = new THREE.Mesh(new THREE.PlaneGeometry(2,2),material);
    mesh.name='ShinaYuu orbit';
    mesh.frustumCulled=false;
    mesh.renderOrder=-999;
    mesh.onBeforeRender=()=>{
      const t=reduced.matches ? 0 : performance.now()*.00037;
      dx+=(mouseX-dx)*.074;
      dy+=(mouseY-dy)*.074;
      uniforms.phase.value=t;
      uniforms.gaze.value.set(reduced.matches?0:dx,reduced.matches?0:dy);
      uniforms.bounds.value.set(cx,cy+Math.sin(t)*.018*radius/height,2*radius/width,2*radius/height);
    };
    scene.add(mesh);
    home.classList.add('sy-gpu');
  }
  function layout(){
    const box=slot.getBoundingClientRect();
    width=innerWidth; height=innerHeight;
    cx=(box.left+box.width/2)*2/width-1;
    cy=1-(box.top+box.height/2)*2/height;
    radius=Math.min(box.height*.412,box.width*.212);
    if(mesh)mesh.visible=sky.classList.contains('show-world') && radius>12;
  }
  let frame=0;
  function schedule(){ if(!frame)frame=requestAnimationFrame(()=>{frame=0;layout();}); }
  function sync(){
    const cls=document.body.classList;
    const visible=enabled && !['wallpaper-engine-active','custom-background-override','desktop-wallpaper-mode','shinayuu-mv-active','immersive-mode'].some(k=>cls.contains(k));
    const dashboard=visible && cls.contains('empty-home-active');
    const world=dashboard && !home.querySelector('.home-dashboard-media:not([hidden])');
    sky.classList.toggle('show-sky',visible);
    sky.classList.toggle('show-world',world);
    home.classList.toggle('sy-orbit-on',world);
    if (world && !mesh && !home.classList.contains('sy-static')) {
      makeWorld();
      if (!mesh) home.classList.add('sy-static');
    }
    if(mesh && !world)mesh.visible=false;
    const vi=window.appLanguage!=='en';
    const title=enabled?(vi?'Tắt không gian 3D':'Turn off 3D space'):(vi?'Bật không gian 3D':'Turn on 3D space');
    toggle.title=title;
    toggle.setAttribute('aria-label',title);
    toggle.setAttribute('aria-pressed',String(enabled));
    if(world)schedule();
  }
  toggle.addEventListener('click',()=>{
    enabled=!enabled;
    try{localStorage.setItem(preference,enabled?'on':'off');}catch(_){}
    sync();
  });
  new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['class']});
  home.querySelectorAll('.home-dashboard-media').forEach(el=>new MutationObserver(sync).observe(el,{attributes:true,attributeFilter:['hidden']}));
  new ResizeObserver(schedule).observe(slot);
  home.addEventListener('transitionend',ev=>{if(ev.target===home)schedule();});
  home.addEventListener('scroll',schedule,{passive:true,capture:true});
  window.addEventListener('resize',schedule);
  document.addEventListener('shinayuu-language-change',sync);
  document.addEventListener('pointermove',e=>{
    if(reduced.matches || !mesh?.visible)return;
    mouseX=e.clientX/innerWidth*2-1;mouseY=1-e.clientY/innerHeight*2;
  },{passive:true});
  // Local perspective on the original buttons. Never intercept their click,
  // keyboard focus, Home shortcut or the stage's drag controls.
  let focusCard=null;
  function release(){
    if(!focusCard)return;
    for(const p of ['--pitch','--yaw','--hot'])focusCard.style.removeProperty(p);
    focusCard=null;
  }
  home.addEventListener('pointermove',event=>{
    const card=event.target.closest('.home-card');
    if(focusCard!==card)release();
    if(!card || reduced.matches || event.pointerType==='touch')return;
    focusCard=card;
    const b=card.getBoundingClientRect();
    const x=(event.clientX-b.x)/b.width, y=(event.clientY-b.y)/b.height;
    card.style.setProperty('--pitch',(0.5-y)*10+'deg');
    card.style.setProperty('--yaw',(x-0.5)*12+'deg');
    card.style.setProperty('--hot',Math.round(x*100)+'%');
  },{passive:true});
  reduced.addEventListener('change',release);
  home.addEventListener('pointerleave',release);
  sync();
})();
