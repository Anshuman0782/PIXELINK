// All colour maths happens in display space; the photo is never converted to linear.
const COMMON = /* glsl */ `
precision highp float;
precision highp int;
const float TAU = 6.2831853;
uniform vec2 uFocus;      // point between the eyes, world units
uniform float uAspect;
uniform float uContrast, uExposure;
float sat(float x){ return clamp(x,0.,1.); }
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
// When does this spot start moving? 0 = first, 1 = last.
float gLang=.5; uniform float uLangs;
float turn(int m, vec2 h, float ord, float r, float det){
  float d;
  if(m==0) return r;
  else if(m==1) d = length(h-uFocus)/2.1;
  else if(m==2) return ord;
  else if(m==8) return sat((gLang+r*.6+ord*.25)/max(uLangs,1.));
  else if(m==3) d = .5-h.y*.5;
  else if(m==4) d = (h.x/uAspect+h.y)*.25+.5;
  else if(m==5) d = 1.-det*.75-.25*(1.-length(h-uFocus)/2.4);
  else if(m==6) d = .5+h.y*.5;
  else d = 1.-length(h-uFocus)/2.1;
  return sat(d*.82+r*.18);
}
float gate(float t, float d, float w){ return sat((t-d*(1.-w))/w); }
float tone(float l){
  l = sat(l);
  float c = uContrast;
  l = c>0. ? mix(l, l*l*(3.-2.*l), c) : mix(l, .5+(l-.5)*.45, -c);
  return pow(l,.86)*uExposure;
}`;

export const GLYPH_VERT = /* glsl */ `${COMMON}
in vec3 position;
in vec4 aHome, aSize, aUV, aRand, aInfo; in float aWord;
uniform float uFloor, uForm, uLangA, uLangB, uLangMix, uLit, uPicked, uPickAmt, uFinePadUV; uniform vec3 uTints[16]; uniform float uInks[16]; uniform sampler2D uFine;
flat out float vEase, vThin; flat out vec3 vTint; flat out vec3 vShow; flat out float vFine;
uniform mat4 viewMatrix, projectionMatrix;
uniform vec3 cameraPosition;
uniform float uRelief, uSize, uPhase;
uniform float uIn, uInWidth, uOut, uOutWidth, uSpread, uSwirl, uTurb, uTumble, uDrift;
uniform int uInField, uInOrder, uOutField, uOutOrder;
uniform float uBreathe, uRipple, uRippleAmp, uBeat, uTreble;
uniform vec4 uPointer; uniform vec4 uShock[3];
uniform float uFocusDist, uAperture, uViewH, uTanFov;
uniform float uRibbonLines, uRibbonH, uSecret;
uniform vec3 uPupil;
uniform float uPad, uPadUV, uEmojiPad;
uniform float uBackdrop, uEdge;
uniform vec3 uLight; uniform float uRelight;
uniform float uHalftone;
uniform sampler2D uMaps;
out vec2 vLocal, vAtlas, vHome;
out vec2 vPhoto; flat out vec4 vRect; flat out float vKind; flat out float vPresence;
flat out float vBlur; flat out float vFlash; flat out float vLit; flat out float vSpec; flat out float vLod; flat out vec2 vCentre; flat out vec2 vTiny; flat out float vFly;

mat3 euler(vec3 r){ vec3 c=cos(r), s=sin(r);
  return mat3(c.y*c.z, c.y*s.z, -s.y, s.x*s.y*c.z-c.x*s.z, s.x*s.y*s.z+c.x*c.z, s.x*c.y, c.x*s.y*c.z+s.x*s.z, c.x*s.y*s.z-s.x*c.z, c.x*c.y); }
vec3 ball(vec4 r){ float z=r.x*2.-1., a=r.y*TAU, q=sqrt(1.-z*z); return vec3(q*cos(a), z, q*sin(a)); }
vec2 rot(vec2 p,float a){ float c=cos(a),s=sin(a); return vec2(c*p.x-s*p.y, s*p.x+c*p.y); }

// Where a letter lives while it is not part of the portrait.
void field(int k, vec3 h, vec4 r, out vec3 p, out vec3 e, out float s){
  s=1.25+5.5*pow(r.w,11.); e=(r.xyz-.5)*uTumble;
  if(k==0){ // cloud
    p = ball(r)*(.9+2.2*pow(r.w,.7))*uSpread; p.xz = rot(p.xz, uPhase+r.z*.6);
  } else if(k==1){ // galaxy
    float q=.25+2.5*pow(r.y,.6), a=floor(r.x*3.)/3.*TAU+q*2.1+(r.w-.5)*1.1;
    p = vec3(rot(vec2(cos(a),sin(a))*q, uPhase).xy, 0.).xzy; p.y=(r.z-.5)*.34*exp(-q*.5);
    p *= uSpread; p.yz = rot(p.yz, .95); p.xy = rot(p.xy, -.28);
  } else if(k==2){ // rain
    float v=1.+floor(r.z*2.999);
    p = vec3((r.x-.5)*5.2, mod(r.y*7.-uPhase/TAU*7.*v,7.)-3.5, (r.w-.62)*4.4)*vec3(uSpread,1.,1.);
    e = vec3(0.,(r.x-.5)*.7,0.);
  } else if(k==3){ // burst
    vec2 d=h.xy-uFocus; p = h+vec3(normalize(d+(r.xy-.5)*.9+1e-4)*(.35+1.7*r.w)*(.4+length(d)), (r.z*r.z*3.4-.7))*uSpread;
  } else if(k==4){ // ribbons of running text
    float t=aInfo.y*uRibbonLines, bands=7., per=3., skip=max(1.,ceil(uRibbonLines/(bands*per))), line=floor(floor(t)/skip), b=min(bands-1.,floor(line/per)), i=mod(line,per);
    s=1.; float dir=mod(b,2.)*2.-1., R=1.5+.32*sin(b*2.3), a=fract(t)*TAU;
    a = -a + uPhase*(dir>0.?1.:-1.);
    float y=(b/(bands-1.)-.5)*2.5-(i-1.)*uRibbonH*1.3;
    p = vec3(cos(a)*R, y+.10*sin(a*2.+b), sin(a)*R)*uSpread; p.xy=rot(p.xy,.16*sin(b*1.9));
    e = vec3(0., TAU*.25-a, 0.); s = uRibbonH/(aSize.y*2.);
  } else if(k==5){ // in place, simply appears
    p=h; e=vec3(0.); s=0.;
  } else if(k==6){ // dust on the wind
    p = h+vec3(.5+1.7*r.x, .15+1.1*r.y*r.y+.25*sin(h.x*3.+r.z*4.), (r.z-.35)*1.7)*uSpread; s=.25+.5*r.w;
  } else { // tunnel around the camera axis
    float q=.55+1.5*r.y; p = vec3(cos(r.x*TAU+uPhase)*q, sin(r.x*TAU+uPhase)*q, mod(r.z*7.+uPhase/TAU*14.,7.)-3.)*uSpread; 
    e = vec3(0.,0.,r.x*TAU+uPhase+TAU*.25);
  }
}
void main(){
  vec4 r=aRand; float lang=floor(aHome.w/4.+.01), kind=aHome.w-4.*lang; gLang=lang; bool secret=kind>1.5;
  vec3 h=vec3(aHome.xy, (aHome.z-.5)*uRelief);
  vec2 uvp=vec2(aHome.x/uAspect*.5+.5, .5-aHome.y*.5);
  vec4 maps=textureLod(uMaps, uvp, 0.);
  float mask=aInfo.w;

  float din=turn(uInOrder,h.xy,aInfo.x,r.x,aInfo.z), dout=turn(uOutOrder,h.xy,aInfo.x,r.y,aInfo.z);
  float p1=gate(uIn,din,uInWidth), p2=gate(uOut,dout,uOutWidth);
  float e1=1.-pow(1.-p1,3.); e1=mix(p1*p1*(3.-2.*p1),e1,.65);
  float e2=p2*p2*(3.-2.*p2)*.6+p2*p2*.4;

  // Living surface: breath, ripples from the beat, and the pointer.
  float life=1.-max(1.-e1,e2);
  vec2 df=h.xy-uFocus; float len=length(df);
  h.z += uBreathe*.03*sin(uPhase*2.+h.x*2.2+h.y*1.7);
  float rp=(len-uRipple)*5.5; h.z += uRippleAmp*.3*exp(-rp*rp); 
  h.z += uBeat*.10*maps.r*mask;
  vec2 pd=h.xy-uPointer.xy; float pf=exp(-dot(pd,pd)/(uPointer.z*uPointer.z))*uPointer.w;
  h.xy += normalize(pd+(r.xy-.5)*.03+1e-4)*pf*.16*(.4+r.z); h.z += pf*.34*r.w;
  float spin=pf;
  for(int i=0;i<3;i++){ vec4 s=uShock[i]; if(s.w>0.){ vec2 q=h.xy-s.xy; float l=length(q), f=exp(-l*l/(s.w*s.w)); 
    float t=s.z, k=f*(t*exp(1.-t*3.2)*3.2); h.xy+=normalize(q+(r.xy-.5)*.2+1e-4)*k*(.25+.8*r.z); h.z+=k*1.5*r.w; spin+=k; } }

  vec3 pos=h, eul=(r.xyz-.5)*spin*4.; float scl=1.;
  if(!secret && e1<1.){ vec3 f,e; float s; field(uInField,h,r,f,e,s);
    float q=1.-e1; pos=mix(f,pos,e1); vec2 c=pos.xy-uFocus; pos.xy=uFocus+rot(c,q*q*uSwirl*(.6+.8*r.w));
    pos += (sin(vec3(r.y,r.z,r.x)*TAU+pos.yzx*2.3+uPhase*3.))*uTurb*sin(3.1416*e1)*.35;
    eul=mix(e,eul,e1); scl=mix(s,1.,e1); }
  if(!secret && e2>0.){ vec3 f,e; float s; field(uOutField,h,r,f,e,s);
    pos=mix(pos,f,e2); vec2 c=pos.xy-uFocus; pos.xy=uFocus+rot(c,e2*e2*uSwirl*.5*(.6+.8*r.w));
    pos += (sin(vec3(r.y,r.z,r.x)*TAU+pos.yzx*2.3+uPhase*3.))*uTurb*sin(3.1416*e2)*.35;
    eul=mix(eul,e,e2); scl=mix(scl,s,e2); }
  if(secret) pos=vec3(aHome.xy,(aHome.z-.5)*uRelief); else pos.y += uDrift*(r.x-.5)*.006*sin(uPhase*4.+r.y*TAU);

  // Emoji act like halftone dots: brighter spots get bigger ones.
  float half1=kind==1. ? mix(1.,.45+.62*sqrt(tone(maps.r)),uHalftone) : 1.;
  vec2 hs=aSize.xy*scl*(secret?1.:uSize*half1);

  float dist=max(1e-4, -(viewMatrix*vec4(pos,1.)).z);
  float px=uViewH/(2.*uTanFov*dist);              // pixels per world unit here
  float coc=abs(dist-uFocusDist)/dist*uAperture*uViewH; // blur radius in pixels
  if(secret) coc=0.;
  coc=min(coc,uViewH*.06);
  float hpx=hs.y*2.*px;
  vBlur=coc/max(hpx,.5); vTiny=smoothstep(vec2(10.,2.6),vec2(3.,.9),vec2(hpx)); vFly=1.-life;
  // Large prints and 4K films keep the tone of the small preview, though their words are big enough to read.
  vTiny.x=max(vTiny.x,uFloor*.72*smoothstep(12.,4.,hpx*900./uViewH));
  vEase=mix(1.,.3,smoothstep(40.,170.,hpx)); // large type needs no glow around it
  float padK = kind==1.||kind==3. ? uEmojiPad/aUV.w : uPad;
  float grow = padK*2.*hs.y + coc*1.6/px;
  vec2 q=position.xy*(hs+grow);
  vec3 wp=pos+euler(eul)*vec3(q,0.);
  gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);

  vLocal=q/(hs.y*2.);
  vec2 g=q/(hs*2.)+.5;                            // 0..1 across the advance box
  vec4 fine=texelFetch(uFine,ivec2(int(aWord+.5),0),0); vFine=fine.z>0.&&hpx>26.?1.:0.;
  vec4 box=vFine>.5?fine:aUV; float padUV=vFine>.5?uFinePadUV:uPadUV;
  vAtlas=box.xy+vec2(g.x,1.-g.y)*box.zw;
  vRect=vec4(box.xy-((kind==1.||kind==3.)?uEmojiPad:padUV), box.xy+box.zw+((kind==1.||kind==3.)?uEmojiPad:padUV));
  float sel=max(lang==uLangA?1.-uLangMix:0., lang==uLangB?uLangMix:0.), me=float(gl_InstanceID)==uPicked?uPickAmt:0.;
  vShow=vec3((1.-uLit*(1.-sel)*.88)*(1.-.45*uPickAmt*(1.-step(.001,me))), uLit*sel, me); vTint=uTints[int(mod(lang,16.))]; vThin=1.-uInks[int(mod(lang,16.))];
  vKind=kind; vHome=aHome.xy; vCentre=uvp;
  vPhoto=uvp+vec2(q.x/uAspect*.5,-q.y*.5)/max(scl,.05);
  vLod=log2(max(1.,aSize.y*2.*.5*float(textureSize(uMaps,0).y)*.7));

  // Everything that decides whether the letter shows at all.
  float bg=mix(uBackdrop*mix(1.,smoothstep(1.5,.35,length((aHome.xy-uFocus*.6)/vec2(max(uAspect,.7),1.))+(r.y-.5)*.35),.85),1.,smoothstep(.1,.75,mask));
  vec2 b=vec2(1.-abs(aHome.x)/uAspect, 1.-abs(aHome.y))*vec2(uAspect,1.);
  float edge=uEdge<=0.?1.:smoothstep(0.,uEdge,min(b.x,b.y)+(r.z-.5)*uEdge*.9);
  float pres=mix(1.,edge,life)*mix(1.,bg,life);
  if(uInField==5) pres*=smoothstep(0.,.25,p1);
  // Only every nth line of the ribbons is shown, so the running text stays readable.
  if(uInField==4){ float k=max(1.,ceil(uRibbonLines/21.)); if(mod(floor(aInfo.y*uRibbonLines),k)>.5) pres*=smoothstep(.12,.6,e1); }
  if(uOutField==6) pres*=1.-smoothstep(.45,1.,p2);
  if(uOutField==5) pres*=1.-p2;
  // Letters right in front of the lens fade instead of filling the frame.
  pres*=smoothstep(.02,.12,dist/min(1.,uFocusDist));
  if(secret) pres=uSecret; else pres*=1.-uSecret*exp(-pow(length(aHome.xy-uPupil.xy)/.034,4.));
  vPresence=pres/(1.+vBlur*vBlur*3.);
  vFlash=smoothstep(.55,.93,p1)*(1.-smoothstep(.93,1.,p1))+spin*.5;

  vec3 n=normalize(vec3(-aSize.zw*uForm*1.15,1.)), L=normalize(uLight-h), V=normalize(cameraPosition-h);
  vLit=clamp(1.+(dot(n,L)-L.z)*1.5*uRelight*life,.12,mix(1.9,1.22,uFloor));
  vSpec=pow(max(0.,dot(n,normalize(L+V))),26.)*uRelight*life;
  if(vPresence<.004) gl_Position=vec4(2.,2.,2.,1.);
}`;

const COLOUR = /* glsl */ `
uniform vec3 uStops[4]; uniform vec3 uStops2[4];
uniform float uPalette, uBlend, uSaturation, uAngle, uGain, uLightMode;
vec3 ramp(vec3 s[4], float t){ t=sat(t)*3.; return t<1.?mix(s[0],s[1],t):t<2.?mix(s[1],s[2],t-1.):mix(s[2],s[3],t-2.); }
vec3 inkColour(vec3 ph, float l, vec2 h){
  float y=dot(ph,vec3(.299,.587,.114));
  vec3 own=max(vec3(0.),mix(vec3(y),ph,uSaturation));
  own=mix(own, own*(l/max(y,.04)), .8);
  vec2 d=vec2(cos(uAngle),sin(uAngle)); float g=sat(dot(h/vec2(uAspect,1.),d)*.5+.5);
  vec3 pal=mix(ramp(uStops,l),ramp(uStops2,l),g*uBlend);
  return mix(own,pal,uPalette);
}`;

export const GLYPH_FRAG = /* glsl */ `${COMMON}${COLOUR}
precision highp sampler2DArray;
uniform sampler2DArray uSDF, uFineSDF; uniform float uFloor, uTintAmt, uFinePadUV; flat in float vEase, vThin; flat in vec3 vTint; flat in vec3 vShow; flat in float vFine; uniform sampler2D uEmoji, uPhoto, uMaps;
uniform float uPadUV, uInk, uClarity, uWeight, uGlow, uTint, uHalo, uAlpha;
uniform float uSweep, uSweepAmp; uniform vec3 uAccent;
uniform vec3 uSplit; // x in pixels, enabled, side
uniform float uRipple, uRippleAmp, uBeat;
in vec2 vLocal, vAtlas, vHome, vPhoto; flat in vec4 vRect; flat in float vKind, vPresence, vBlur, vFlash, vLit, vSpec, vLod; flat in vec2 vCentre; flat in vec2 vTiny; flat in float vFly;
out vec4 o;
vec3 inked(vec3 ph,float l,vec2 h){ return mix(inkColour(ph,l,h), vTint*(.05+1.15*l), uTintAmt*(uLightMode>.5?.8:1.)); }
void main(){
  if(uSplit.y>.5 && gl_FragCoord.x<uSplit.x) discard;
  vec2 gx=dFdx(vAtlas), gy=dFdy(vAtlas); float pad=vFine>.5?uFinePadUV:uPadUV;
  bool emoji=vKind==1.||vKind==3., secret=vKind>1.5;
  vec3 pc=textureLod(uPhoto,vCentre,vLod).rgb, pf=textureLod(uPhoto,vPhoto,1.).rgb;
  vec4 mc=textureLod(uMaps,vCentre,vLod), mf=textureLod(uMaps,vPhoto,0.);
  vec3 ph=mix(pc,pf,uInk); vec2 m=mix(mc.rb,mf.rb,uInk);
  float raw=sat(m.x+(m.x-m.y)*uClarity), l=tone(raw)*vLit;

  // Language portraits keep their words readable even where the photo is black.
  if(uFloor>0.){ float lift=uFloor*(1.-vTiny.x)*(1.-smoothstep(0.,.35,l)); l+=lift*.17; ph+=mix(uAccent,vec3(1.),.3)*lift*.12; }

  vec2 inside=step(vRect.xy,vAtlas)*step(vAtlas,vRect.zw); float ok=inside.x*inside.y;
  float soft=sat(vBlur*1.3), disc=exp(-dot(vLocal,vLocal)*3.4/(1.+vBlur*vBlur*5.));
  float a, halo=0., fill=0.; vec3 c;
  if(emoji){
    vec4 t=texture(uEmoji,vAtlas,vBlur*2.)*ok; a=t.a; vec3 e=t.rgb/max(t.a,.02);
    float ey=dot(e,vec3(.299,.587,.114));
    vec3 k=inked(ph,l,vHome);
    c=mix(e*mix(1.,.2+1.5*l,.85), k*(.6+1.05*ey), secret?0.:uTint)*uGain;
    a=mix(a,disc,soft); c=mix(c,k,soft*.6);
    if(secret) c=e;
  } else {
    // Tone picks the weight of the letter as well as its colour.
    float want=uLightMode>.5 ? 1.-sat(l) : sat(l);
    float w=secret?1.2:2.*sat(uWeight+(1.-uWeight)*smoothstep(.02,.8,want));
    float k=min(floor(w),1.), f=w-k;
    float d=vFine>.5 ? mix(textureGrad(uFineSDF,vec3(vAtlas,k),gx,gy).r, textureGrad(uFineSDF,vec3(vAtlas,k+1.),gx,gy).r, f)
      : mix(textureGrad(uSDF,vec3(vAtlas,k),gx,gy).r, textureGrad(uSDF,vec3(vAtlas,k+1.),gx,gy).r, f);
    float aa=clamp(fwidth(d)*.75,.004,.5)+vBlur*.35;
    a=smoothstep(.5-aa,.5+aa,d)*ok; halo=(uHalo*vEase+vTiny.x*.45)*smoothstep(.04,.5,d)*ok*(1.-soft); a=mix(a,disc*.8,soft);
    float cover=mix(.20,.56,w*.5);
    if(uLightMode>.5){
      c=inked(ph*.86,l,vHome); float ink=sat(want*uGain*.62/cover); a*=ink; halo*=ink*want*.8;
    } else {
      c=inked(ph,l,vHome)*uGain*mix(.62/cover,1.,.35)*(1.+.22*vTiny.x)*(1.+uFloor*vThin*.55);
    }
    // Too bright for the screen: hold the hue and let only a little spill into glow.
    float mx=max(c.r,max(c.g,c.b)); if(mx>.55) c*=(.55+.5*(1.-exp(-(mx-.55)/.5)))/mx;
    c=mix(c,inked(ph,max(l,.5),vHome)*1.1,vFly*.75*(1.-uLightMode)); // letters in flight stay visible
    // Too small to resolve on screen: draw the tone the letter stands for.
    float tiny=vTiny.y*(1.-soft); vec3 even=inked(ph,l,vHome);
    // Small letters get a backing in their own tone, so a face keeps its brightness at every size.
    vec2 cell=smoothstep(vRect.xy+pad*.6,vRect.xy+pad*1.1,vAtlas)*(1.-smoothstep(vRect.zw-pad*1.1,vRect.zw-pad*.6,vAtlas));
    fill=secret?0.:(vTiny.x*.2+vTiny.x*vTiny.x*.18+uFloor*vTiny.x*(.1+.5*vThin))*max(smoothstep(.02,.3,d),.85*cell.x*cell.y)*ok*(1.-soft)*(1.-vFly)*(uLightMode>.5?want*.7:1.); c=mix(c,even*(uLightMode>.5?1.:.98),tiny); a=mix(a,(uLightMode>.5?sat(want*.9):.86)*ok,tiny); halo*=1.-tiny;
    if(secret) c=mix(uAccent,vec3(1.),.75)*1.25;
  }
  float s=dot(vHome,vec2(.86,.5))-uSweep, sw=exp(-s*s*22.)*uSweepAmp;
  float rp=(length(vHome-uFocus)-uRipple)*7.; sw+=exp(-rp*rp)*uRippleAmp*.5;
  if(!secret){
    vec3 hot=mix(c,uAccent,.55);
    float up=(uLightMode>.5?0.:1.)*mix(1.,.38,vTiny.x);
    c+=up*(hot*(sw*(.25+1.6*l)+vFlash*uGlow*1.5)+mix(vec3(1.),uAccent,.35)*vSpec*(.12+.9*l)*1.1+c*uBeat*.45);
  }
  // Languages take turns in the light, and the word under the pointer stands out.
  if(uLightMode>.5){ a*=vShow.x; halo*=vShow.x; fill*=vShow.x; c=mix(c,uAccent,vShow.z*.85); }
  else { c*=vShow.x*(1.+vShow.y*.3); c=mix(c,max(c*1.5,mix(uAccent,vec3(1.),.55)*.95),vShow.z*.9); }
  a=max(a+halo*(1.-a)*.62, a+fill*(1.-a)); a*=sat(vPresence)*uAlpha;
  if(a<.003) discard;
  o=vec4(c*a,a);
}`;

export const PHOTO_VERT = /* glsl */ `
in vec3 position; uniform mat4 viewMatrix, projectionMatrix; uniform float uAspect; out vec2 vH;
void main(){ vH=position.xy*vec2(uAspect,1.); gl_Position=projectionMatrix*viewMatrix*vec4(vH,-.004,1.); }`;
export const PHOTO_FRAG = /* glsl */ `${COMMON}
uniform sampler2D uPhoto, uMaps; uniform float uShow, uIn, uInWidth, uEdge, uBackdrop, uGlow; uniform int uInOrder; uniform vec3 uSplit, uAccent;
in vec2 vH; out vec4 o;
void main(){
  vec2 uv=vec2(vH.x/uAspect*.5+.5,.5-vH.y*.5); vec4 m=texture(uMaps,uv);
  vec3 c=texture(uPhoto,uv).rgb; float a=uShow;
  if(uSplit.y>.5){ if(gl_FragCoord.x>=uSplit.x) discard; a=1.; }
  else {
    float r=hash(floor(uv*vec2(uAspect,1.)*95.)+.5), d=turn(uInOrder,vH,1.-uv.y,r,m.a);
    float g=gate(sat((uIn-.09)/.91),d,uInWidth*.6); a*=1.-smoothstep(.0,.4,g);
    c+=uAccent*smoothstep(0.,.2,g)*(1.-smoothstep(.2,.4,g))*uGlow*1.4;
    vec2 b=vec2(1.-abs(vH.x)/uAspect,1.-abs(vH.y))*vec2(uAspect,1.); a*=smoothstep(0.,max(uEdge,.002),min(b.x,b.y));
  }
  if(a<.003) discard; o=vec4(c*a,a);
}`;

export const DUST_VERT = /* glsl */ `
precision highp float; const float TAU=6.2831853;
in vec4 aSeed; uniform mat4 viewMatrix, projectionMatrix; uniform float uPhase,uViewH,uTanFov,uFocusDist,uAperture,uBeat; out float vA; flat out float vTw;
void main(){ vec4 s=aSeed; float w=1.+floor(s.w*2.);
  vec3 p=vec3((s.x-.5)*5.,(s.y-.5)*4.,(s.z-.45)*4.);
  p+=vec3(sin(uPhase*w+s.y*TAU),cos(uPhase*w+s.x*TAU),sin(uPhase+s.w*TAU))*.16;
  vec4 v=viewMatrix*vec4(p,1.); float d=max(.05,-v.z); gl_Position=projectionMatrix*v;
  float px=uViewH/(2.*uTanFov*d), core=.0032*(.5+s.w)*px, coc=abs(d-uFocusDist)/d*uAperture*uViewH*.8;
  float R=clamp(core+coc,1.,uViewH*.05); gl_PointSize=R*2.; vA=min(1.,core*core/(R*R)*3.)*smoothstep(.15,.6,d); vTw=.45+.55*sin(uPhase*(3.+floor(s.x*4.))+s.z*TAU)+uBeat; }`;
export const DUST_FRAG = /* glsl */ `
precision highp float; uniform vec3 uAccent; uniform float uDust; in float vA; flat in float vTw; out vec4 o;
void main(){ float r=length(gl_PointCoord*2.-1.); float a=smoothstep(1.,.35,r)*vA*uDust*max(0.,vTw); o=vec4(mix(uAccent,vec3(1.),.35)*a,0.); }`;

export const QUAD_VERT = /* glsl */ `in vec3 position; out vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }`;
export const DOWN_FRAG = /* glsl */ `
precision highp float; uniform sampler2D tex; uniform vec2 px; uniform float uFirst,uThreshold; in vec2 vUv; out vec4 o;
void main(){ vec3 c=texture(tex,vUv).rgb*4.;
  c+=texture(tex,vUv+px*vec2(-1.,-1.)).rgb+texture(tex,vUv+px*vec2(1.,-1.)).rgb+texture(tex,vUv+px*vec2(-1.,1.)).rgb+texture(tex,vUv+px*vec2(1.,1.)).rgb; c/=8.;
  if(uFirst>.5){ c=min(c,vec3(5.)); float y=max(c.r,max(c.g,c.b)); c*=smoothstep(uThreshold*.35,uThreshold*1.25,y); }
  o=vec4(c,1.); }`;
export const UP_FRAG = /* glsl */ `
precision highp float; uniform sampler2D tex; uniform vec2 px; uniform float uAmt; in vec2 vUv; out vec4 o;
void main(){ vec2 d=px; vec3 c=texture(tex,vUv+d*vec2(-1.,0.)).rgb*2.+texture(tex,vUv+d*vec2(1.,0.)).rgb*2.+texture(tex,vUv+d*vec2(0.,1.)).rgb*2.+texture(tex,vUv+d*vec2(0.,-1.)).rgb*2.
  +texture(tex,vUv+d*vec2(-.7,-.7)).rgb+texture(tex,vUv+d*vec2(.7,-.7)).rgb+texture(tex,vUv+d*vec2(-.7,.7)).rgb+texture(tex,vUv+d*vec2(.7,.7)).rgb;
  o=vec4(c/12.*uAmt,1.); }`;
export const COPY_FRAG = /* glsl */ `precision highp float; uniform sampler2D tex; uniform float uAmt; in vec2 vUv; out vec4 o; void main(){ o=texture(tex,vUv)*uAmt; }`;

export const FINAL_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uScene,uBloom,uRaysTex; uniform vec4 uTile,uGate; uniform vec3 uBg0,uBg1,uAccent;
uniform float uBloomAmt,uRays,uVignette,uGrain,uAberration,uFade,uFlashAmt,uSeed,uLightMode,uGateDim,uFrameAspect; uniform vec2 uGlowAt,uOutPx; uniform vec3 uSplit;
in vec2 vUv; out vec4 o;
float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
void main(){
  vec2 uv=uTile.xy+vUv*uTile.zw;            // position in the whole picture
  vec2 f=(uv-uGate.xy)/uGate.zw, c=f-.5;    // position in the exported frame
  bool photo=uSplit.y>.5 && uv.x*uSplit.z<uSplit.x;
  vec2 ab=c*uAberration*.012*min(dot(c,c),.45)*4.*uGate.zw/uTile.zw;
  vec4 s=texture(uScene,vUv); if(uAberration>0.&&!photo){ s.r=texture(uScene,vUv-ab).r; s.b=texture(uScene,vUv+ab).b; }
  vec2 g=(f-uGlowAt)*vec2(uFrameAspect,1.); float gl=exp(-dot(g,g)*2.1);
  vec3 bg=mix(uBg1,uBg0,gl);
  vec3 bloom=texture(uBloom,uv).rgb;
  vec3 col=bg*(1.-s.a)+s.rgb;
  if(!photo){
    if(uLightMode<.5) col+=bloom*uBloomAmt;
    if(uRays>0.){ vec3 r=vec3(0.); vec2 to=(uGlowAt*uGate.zw+uGate.xy-uv)*.055, q=uv; float w=1.; q+=to*h(gl_FragCoord.xy+uSeed);
      for(int i=0;i<12;i++){ r+=texture(uRaysTex,q).rgb*w; q+=to; w*=.88; } col+=r/7.*uRays*mix(vec3(1.),uAccent,.35); }
    col+=uFlashAmt*mix(vec3(1.),uAccent,.3)*(.35+.65*gl);
    // Filmic shoulder: leaves mid-tones alone and rolls highlights off.
    if(uLightMode<.5) col=mix(col,1.-exp(-(col-.62)/.38)*.38,step(.62,col));
    col*=1.-uVignette*smoothstep(.25,1.05,length(c*vec2(mix(1.,uFrameAspect,.35),1.))*1.35);
    float y=dot(col,vec3(.3,.6,.1)); col+=(h(gl_FragCoord.xy+uSeed*61.)-.5)*uGrain*.13*(1.-.55*y);
    col*=uFade;
  }
  col+=(h(gl_FragCoord.xy+uSeed*17.+7.)-.5)/255.;
  if(uGateDim>0.){ vec2 e=abs(c)-.5; vec2 pe=e*uGate.zw*uOutPx; float d=max(pe.x,pe.y); col*=1.-uGateDim*smoothstep(-.5,.5,d); }
  o=vec4(clamp(col,0.,1.),1.);
}`;

/** Lower third of a film. It rises into place behind a soft shade, so it reads on any picture. */
export const CAPTION_VERT = /* glsl */ `in vec3 position; uniform vec4 uBox; out vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(uBox.xy+vUv*uBox.zw,0.,1.); }`;
export const CAPTION_FRAG = /* glsl */ `
precision highp float; uniform sampler2D tex; uniform float uA,uT; uniform vec3 uShade; in vec2 vUv; out vec4 o;
void main(){ float e=1.-pow(1.-clamp(uT,0.,1.),3.); vec2 q=vec2(vUv.x,1.-vUv.y-(1.-e)*.12);
  float wipe=smoothstep(0.,.18,e*1.2-vUv.x*.9), y=vUv.y; vec4 t=q.y>=0.&&q.y<=1.?texture(tex,q):vec4(0.); t*=wipe*uA;
  float s=pow(1.-y,1.15)*.9*uA*mix(1.,smoothstep(1.1,.35,vUv.x),.55); o=t+vec4(uShade*s,s)*(1.-t.a); }`;
