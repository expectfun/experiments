import * as T from './three.module.js';
import {coast,shore,cloud,bolt} from './paint.js';
import {otter} from './otter.js';
const wave=`uniform float time,storm,swell;
float heightAt(vec2 p){float x=p.x,z=p.y,t=time;
 return -.011+(.017+swell*.096+storm*.134)*sin(4.9*x-3.1*t+1.6*z)+(.012+storm*.079)*sin(7.4*x+3.9*t-3.*z)+(.009+.046*storm)*cos(12.*z+5.6*t+4.*x)+.006*sin(23.*x+16.*z+3.2*t);}`;
const vert=`varying vec2 v;void main(){v=position.xy;gl_Position=vec4(v,0.,1.);}`;
const atmosphere=`uniform sampler2D coast,island; uniform mat2 horizon;uniform float pitch,bgScale;uniform vec3 skyUp;
// Gravity rotates the view ray. Its elevation samples the sky dome and
// its intersection with the ocean plane gives a fixed point on the island.
vec3 sky(vec2 p){
 vec2 q=horizon*p*bgScale;
 float s=sin(pitch),c=cos(pitch);
 vec3 ray=normalize(vec3(q.x,c*q.y-s,c+s*q.y));
 float depth=max(.001,-ray.y);
 vec2 ground=ray.xz/depth;
 vec2 dome=vec2(.5+.41*ray.x,.5+.476*ray.y);
 vec3 farField=texture2D(coast,dome).rgb;
 vec2 point=vec2(.5,.57)+ground/6.;
 vec4 land=texture2D(island,clamp(point,0.,1.));
 float distanceOut=length(ground);
 vec3 ocean=mix(vec3(.07,.39,.51),farField,smoothstep(1.25,4.8,distanceOut));
 ocean=mix(ocean,land.rgb,land.a*(1.-smoothstep(2.65,3.,distanceOut)));
 return mix(farField,ocean,smoothstep(.01,.21,-ray.y));
}`;
const behind=atmosphere+wave+`varying vec2 v;uniform mat3 toSea;uniform float flash;
void main(){float r=length(v);vec3 p=toSea*vec3(v,-sqrt(max(0.,1.-r*r)));float d=heightAt(p.xz)-p.y;
 vec3 skyColor=sky(v*.88)*vec3(.82,.85,.96)+.024;
 vec3 water=mix(vec3(.008,.13,.29),vec3(.01,.72,.74),smoothstep(.14,1.,d));
 water+=vec3(.14,.61,.56)*exp(-d*d*28.);
 float f=sin(19.*p.x+4.*sin(p.y*5.+time))+cos(12.*p.y+3.*sin(p.x*7.+time*.6))+sin(p.z*21.+time);
 water+=vec3(.5,.98,.81)*pow(max(0.,1.-abs(f)*1.1),5.)*smoothstep(.44,1.,d);
 vec3 c=mix(skyColor,water,smoothstep(-.01,.012,d));c+=flash*vec3(.49,.31,.13)*smoothstep(.0,.85,p.y);gl_FragColor=vec4(c,1.);}`;
const composite=atmosphere+wave+`uniform vec2 scale;uniform sampler2D globe;uniform mat3 toSea;uniform vec3 taps[3];varying vec2 v;
float band(float d,float w){return 1.-smoothstep(.0,w,abs(d));}
float gleam(vec2 p){p=abs(p);return exp(-length(p)*29.)*.5+exp(-min(p.x,p.y)*475.-max(p.x,p.y)*15.);}
void main(){vec2 a=v*scale;float r=length(a);vec3 bg=sky(a);bg*=1.-.24*dot(v,v);
 if(r>1.004){gl_FragColor=vec4(bg,1.);return;}
 float z=sqrt(max(0.,1.-r*r));vec2 b=a*(.934+.066*r*r*r*r);
 vec3 p=toSea*vec3(b,sqrt(max(0.,1.-dot(b,b))));float d=heightAt(p.xz)-p.y;
 float wet=smoothstep(-.006,.007,d);float lens=.01*exp(-d*d*120.);
 vec2 uv=.5+.5*b+vec2(.002*sin(time*3.+b.y*27.),lens)*wet;
 vec3 c=texture2D(globe,uv).rgb;
 c=mix(c,c*vec3(.66,.94,1.)+vec3(.0,.086,.128),wet);
 float bottom=smoothstep(.38,1.,d);
 float glint=sin(p.z*16.+1.7*sin(11.*p.x+time)+time)+sin(19.*p.x+4.*sin(p.z*4.+time*.73))+cos(18.*p.y-time);
 c+=bottom*vec3(.59,1.,.89)*pow(max(0.,1.-abs(glint)),4.)*.57;
 c+=vec3(.63,1.,1.)*(.65*band(d,.012)+.32*band(d-.021,.009)+.17*band(d,.06));
 float edge=pow(1.-z,2.);vec2 n=a/max(.001,r);
 float sun=pow(max(0.,dot(n,vec2(.63,.777))),17.);
 c=mix(c,sky(a*1.44)*1.12,.52*edge);
 vec3 shine=vec3(.5,.81,.99)+sun*vec3(1.,.32,-.42);
 float l=.5+.5*sin(24.*n.x-10.*n.y+z*18.);
 c+=shine*(.22*edge+(.28+.64*l)*band(r-.992,.009)+.35*band(r-.963,.012)*l+.22*band(r-.937,.009)*l*l);
 c+=vec3(1.,.54,.12)*(.4*band(r-.981,.008)+sun*(.16+band(r-.951,.023)));
 // Reflected panes bend with the sphere. The collar and the panes stay fixed in hand.
 vec2 w=vec2(dot(a,vec2(.659,.752)),r-.824);
 float windowLight=(1.-smoothstep(.202,.226,abs(w.x)))*(1.-smoothstep(.071,.09,abs(w.y)))*smoothstep(.008,.018,abs(w.x))*smoothstep(.005,.012,abs(w.y));
 if(a.x<-.36&&a.y>.14)c=mix(c,vec3(.97,.99,1.),windowLight*(.43-.98*w.x)+.16*exp(-dot(w,w)*21.));
 c+=shine*.34*band(r-.893,.026)*smoothstep(.64,.98,n.x)*band(n.y-.12,.44);
 c+=vec3(1.,.81,.47)*gleam(a-vec2(.635,.752))+vec3(.79,.95,1.)*gleam(a-vec2(-.901,-.341));
 for(int i=0;i<3;i++){vec3 t=taps[i];float h=time-t.z;if(h<1.4){float dist=length((a-t.xy)*vec2(1.,1.45))-.42*h;c+=vec3(.72,1.,1.)*(band(dist,.017)+.5*band(dist+.07,.012))*(1.-h/1.4);}}
 gl_FragColor=vec4(mix(c,bg,smoothstep(.996,1.003,r)),1.);}`;
export async function sea(el){
 const renderer=new T.WebGLRenderer({canvas:el,alpha:false,powerPreference:'high-performance'});
 const target=new T.WebGLRenderTarget(512,512),cam=new T.OrthographicCamera(-1,1,1,-1,.1,10);cam.position.z=3;
 const scene=new T.Scene(),world=new T.Group(),finish=new T.Scene();scene.add(world);
 const u={};for(const [k,value] of Object.entries({time:0,storm:0,swell:0,pitch:0,flash:0,scale:new T.Vector2(),bgScale:1,horizon:new T.Matrix2(),skyUp:new T.Vector3(),toSea:new T.Matrix3(),coast:coast(),island:shore(),globe:target.texture,taps:Array.from({length:3},()=>new T.Vector3(0,0,-5))}))u[k]={value};
 const model=await otter(u);world.add(model.root);
 function quad(parent,fragmentShader){let mesh=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({uniforms:u,vertexShader:vert,fragmentShader,depthWrite:false,depthTest:false}));mesh.renderOrder=-20;parent.add(mesh)}
 quad(scene,behind);quad(finish,composite);
 const water=new T.Mesh(new T.PlaneGeometry(2,2,86,70),new T.ShaderMaterial({side:T.DoubleSide,transparent:true,depthWrite:false,forceSinglePass:true,uniforms:u,vertexShader:wave+`varying vec3 p;void main(){p=vec3(position.x,heightAt(position.xy),position.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`,
 fragmentShader:`varying vec3 p; uniform float time;void main(){float r=dot(p,p);if(r>1.)discard;
 vec3 N=normalize(cross(dFdx(p),dFdy(p)));float k=1.-abs(N.y);float f=sin(27.*p.x+4.*sin(p.z*8.+time))+sin(p.z*28.-time*1.4);
 float light=smoothstep(.014,.123,k)+.5*smoothstep(1.7,1.99,f)+.58*smoothstep(.93,1.,r);
 vec3 c=mix(vec3(.01,.46,.56),vec3(.18,.94,.91),.5+p.z*.44)+vec3(.58,.63,.8)*light;
 c*=1.-.48*exp(-dot(p.xz*vec2(1.,2.),p.xz*vec2(1.,2.))*3.);
 gl_FragColor=vec4(c,.5+.39*light);}`}));world.add(water);water.renderOrder=1;
 const count=215,geo=new T.BufferGeometry(),dots=new T.BufferAttribute(new Float32Array(count*3),3),sizes=new T.BufferAttribute(new Float32Array(count),1);geo.setAttribute('position',dots);geo.setAttribute('size',sizes);u.diameter={value:512};
 const foam=new T.Points(geo,new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:u,vertexShader:`attribute float size;uniform float diameter;varying float k;void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_PointSize=max(1.,diameter*size);k=min(size*310.,1.);}`,fragmentShader:`varying float k;void main(){vec2 a=2.*gl_PointCoord-1.;float r=length(a);if(r>1.)discard;float l=smoothstep(.64,.97,r);float h=1.-smoothstep(.1,.44,length(a+vec2(.25,.44)));gl_FragColor=vec4(mix(vec3(.05,.38,.5),vec3(.92,1.,1.),l+h),(.22+.62*l+h)*k);}`}));world.add(foam);foam.renderOrder=2;foam.frustumCulled=false;
 const particles=Array.from({length:count},()=>({x:Math.random()*2-1,y:-Math.random(),z:Math.random()*2-1,s:.003+Math.random()**2*.017}));
 function icon(tex,w,h){const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false}));scene.add(m);m.renderOrder=3;return m}
 const cloudlet=icon(cloud(),.85,.53),lightning=icon(bolt(),.29,.37);
 const rot=new T.Matrix4();
 return {tap(x,y,t){const a=u.taps.value;a.push(a.shift().set(x,y,t))},resize(w,h,r){const ratio=Math.min(2,devicePixelRatio,1500/Math.max(w,h));renderer.setPixelRatio(ratio);renderer.setSize(w,h,false);u.scale.value.set(w/(2*r),h/(2*r));u.bgScale.value=Math.min(.57,1.02/Math.max(u.scale.value.x,u.scale.value.y));const d=Math.min(1170,Math.ceil(2.5*r*ratio));target.setSize(d,d);u.diameter.value=d},
 frame(t,dt,angle,pitch,roll,lean,storm,swell,flash,look,done,spin,show){
  u.time.value=t;u.storm.value=storm;u.flash.value=flash;u.swell.value=swell;u.pitch.value=pitch;
  const c=Math.cos(angle),s=Math.sin(angle);u.horizon.value.set(c,s,-s,c);
  world.rotation.set(lean+.117*Math.cos(lean),spin,roll,'ZXY');world.updateMatrix();u.toSea.value.setFromMatrix4(rot.copy(world.matrix).invert());u.skyUp.value.set(0,1,0).applyQuaternion(world.quaternion);
  const bob=.013*Math.sin(t*2.3)+storm*.095*Math.sin(t*5.7);
  model.root.position.set(-.079+.022*Math.sin(t*1.17),-.162+bob,-.008);model.root.rotation.z=.025*Math.sin(t*1.8)+(.15*storm+.04*swell)*Math.sin(t*5.1);
  model.animate(t,storm,look,done,show,angle);
  for(let i=0;i<count;i++){
   const b=particles[i],old=i<53;
   const a=storm*dt*(1.6+b.s*42),x=b.x;
   b.x+=-a*b.y+Math.sin(i*7+t*2.2)*dt*(.027+.24*storm);b.y+=a*x+dt*(old?.055:-.36)*(1-storm);b.z+=dt*.24*storm*Math.sin(t*5+i);
   if(old&&b.y>.01&&storm<.03)b.y=-.91;
   const len=Math.hypot(b.x,b.y,b.z);if(len>.955){const k=.951/len;b.x*=k;b.y*=k;b.z*=k;if(!old&&b.y<-.65&&storm<.01){b.y=-.46*Math.random();b.x=Math.random()*1.64-.82}}
   dots.setXYZ(i,b.x,b.y,b.z);sizes.setX(i,old?b.s:b.s*Math.min(storm*3,1));
  }
  dots.needsUpdate=sizes.needsUpdate=true;
  for(const [m,h] of [[cloudlet,.666],[lightning,.408]]){let x=.18+.048*Math.sin(t*2.5);m.position.set(c*x-s*h,s*x+c*h,1.12);m.rotation.z=angle;m.material.opacity=Math.min(1,storm*2)*(m===lightning?flash:1);m.visible=m.material.opacity>.002}
  renderer.setRenderTarget(target);renderer.render(scene,cam);renderer.setRenderTarget(null);renderer.render(finish,cam);
 }}
}
