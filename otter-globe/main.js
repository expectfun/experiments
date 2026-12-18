import {sea} from './sea.js';
import {collar} from './paint.js';
const $=id=>document.getElementById(id),canvas=$('toy'),band=$('band'),sound=$('sound');
collar(band);
const motion=window.DeviceMotionEvent,orientation=window.DeviceOrientationEvent;
const phone=navigator.maxTouchPoints>0&&!!(motion||orientation);
$('wake').hidden=!phone;$('help').hidden=phone;
const view=await sea(canvas);
let r;
function resize(){const w=innerWidth,h=innerHeight;r=Math.min(.46*w,(h<490?.36:.389)*h);view.resize(w,h,r);band.style.width=1.14*r+'px';band.style.top=`calc(50% + ${.823*r}px)`}
resize();addEventListener('resize',resize);
let t=0,last=performance.now(),angle=0,pitch=0,roll=0,lean=0,rSpeed=0,pSpeed=0,goal=0,dip=0,swell=0,stormAt=-20,completed=true,look={x:0,y:0},tapAt=-5;
let audio,bus,noise,muted=false,awake=false,lastSplash=-1;
function power(){
 if(!audio&&window.AudioContext){audio=new AudioContext();bus=audio.createGain();bus.connect(audio.destination);noise=audio.createBuffer(1,audio.sampleRate*3,audio.sampleRate);const arr=noise.getChannelData(0);for(let i=0;i<arr.length;i++)arr[i]=Math.random()*2-1}
 if(audio){audio.resume().catch(()=>{});bus.gain.setTargetAtTime(+!muted,audio.currentTime,.014)}
 sound.classList.toggle('silent',muted);sound.setAttribute('aria-label',muted?'Turn on sound':'Mute sound');
}
function note(freq,peak,duration,delay=0,rumble=false){if(!audio||muted)return;
 const start=audio.currentTime+delay,g=audio.createGain();g.connect(bus);g.gain.setValueAtTime(.0001,start);g.gain.linearRampToValueAtTime(peak,start+duration*.115);g.gain.exponentialRampToValueAtTime(.0001,start+duration);
 const src=rumble?audio.createBufferSource():audio.createOscillator();
 if(rumble){const filter=audio.createBiquadFilter();filter.frequency.setValueAtTime(freq,start);filter.frequency.exponentialRampToValueAtTime(freq*.33,start+duration);src.buffer=noise;src.connect(filter);filter.connect(g)}else{src.frequency.value=freq;src.connect(g)}src.start(start);src.stop(start+duration)
}
function splash(){if(t-lastSplash>.38){lastSplash=t;note(950,.104,.68,0,true)}}
function storm(){if(t-stormAt<1.1)return;stormAt=t;completed=false;rSpeed+=2.1;swell=1;note(196,.67,2.65,.09,true);note(118,.5,1.62,.45,true);splash()}
let spin=0,velocity=0,drag,lastMotion=-1000,hasGravity=false;
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n)),delta=a=>Math.atan2(Math.sin(a),Math.cos(a));
function gravity(x,y,z){

 if(!hasGravity){hasGravity=true;$('tilt').textContent='Tilt to slosh';$('shake').textContent='Shake for a storm'}
 const h=Math.hypot(x,y);if(h>.075)goal=Math.atan2(-x,y)+(screen.orientation?.angle??window.orientation??0)*Math.PI/180;
 dip=Math.atan2(z,h)
}
const apple=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
let prev;
function device(e){const g=e.accelerationIncludingGravity;if(!g||g.x==null)return;
 const {x,y,z}=g,k=apple?-1:1,l=Math.hypot(x,y,z),a=e.acceleration;
 if(prev&&(Math.hypot(x-prev.x,y-prev.y,z-prev.z)>11||Math.hypot(a?.x||0,a?.y||0,a?.z||0)>12))storm();prev={x,y,z};
 if(l<6||l>14)return;lastMotion=performance.now();gravity(k*x/l,k*y/l,k*z/l)
}
function orient(e){if(e.beta==null||performance.now()-lastMotion<380)return;let b=e.beta*Math.PI/180,g=e.gamma*Math.PI/180;gravity(-Math.sin(g)*Math.cos(b),Math.sin(b),Math.cos(g)*Math.cos(b))}
function wake(){if(awake)return;awake=true;
 for(const [api,event,fn] of [[motion,'devicemotion',device],[orientation,'deviceorientation',orient]]){
  if(!phone||!api)continue;
  try{const p=api.requestPermission?.()??'granted';Promise.resolve(p).then(grant=>{if(grant==='granted')addEventListener(event,fn)}).catch(()=>{})}catch{}
 }
 $('wake').hidden=true;$('help').hidden=false;power()
}
$('wake').onclick=wake;sound.onclick=()=>{if(!awake)wake();else{muted=!muted;power()}};
canvas.onpointerdown=e=>{
 if(drag)return;
 wake();canvas.setPointerCapture(e.pointerId);
 drag={id:e.pointerId,x:e.clientX,y:e.clientY,dip,spin,last:e.timeStamp,px:e.clientX,py:e.clientY,speed:0,axis:null};
};
function move(e){
 if(!drag||drag.id!==e.pointerId)return;
 const d=drag,x=e.clientX,y=e.clientY,dx=x-d.x,dy=y-d.y;
 if(!d.axis&&Math.hypot(dx,dy)>=8){
  d.axis=Math.abs(dx)>Math.abs(dy)?'spin':'pitch';
  if(d.axis==='spin')velocity=0;
 }
 if(!d.axis||x===d.px&&y===d.py)return;
 const horizontal=d.axis==='spin',distance=horizontal?x-d.px:y-d.py;
 const duration=Math.max(7,e.timeStamp-d.last);
 d.speed=(duration>85?0:.32*d.speed)+.68*distance/duration;
 if(horizontal)spin=d.spin+dx/r*2.09;
 else if(!hasGravity)dip=clamp(d.dip+dy/r*1.27,-.74,Math.PI/2);
 d.px=x;d.py=y;d.last=e.timeStamp;
}
canvas.onpointermove=move;
canvas.onpointercancel=()=>drag=null;
canvas.onpointerup=e=>{
 if(!drag||drag.id!==e.pointerId)return;
 move(e);const d=drag;drag=null;
 if(!d.axis){
  let x=(e.clientX-innerWidth/2)/r,y=(innerHeight/2-e.clientY)/r,f=Math.max(1,Math.hypot(x,y)/.94);
  view.tap(x/f,y/f,t);tapAt=t;look.x=clamp(x*Math.cos(angle)+y*Math.sin(angle)+.33,-1,1);look.y=clamp(y*Math.cos(angle)-x*Math.sin(angle),-.85,.85);swell=Math.max(swell,.27);splash();
 }else if(e.timeStamp-d.last<105){
  if(d.axis==='spin')velocity=clamp(d.speed*800/r,-4.6,4.6);
  else if(!hasGravity&&Math.abs(e.clientY-d.y)>Math.min(r*.22,50)&&Math.abs(d.speed)>.75){dip=d.dip;storm()}
 }
};
function frame(now){const dt=Math.min(.085,(now-last)/1000);last=now;t+=dt;
 const elapsed=t-stormAt,storm=clamp(elapsed*4,0,1)*clamp((5.1-elapsed)/2.65,0,1);
 const flash=Math.max(...[.47,.75,1.93,3.12].map(t=>Math.exp(-Math.abs(elapsed-t)*11)))*Math.min(storm*2,1);
 if(!completed&&elapsed>5.46){completed=true;note(880,.045,.7);note(1318.5,.037,1,.128)}
 for(let left=dt;left>0;left-=1/120){const h=Math.min(left,1/120),k=1-Math.exp(-16*h);
  angle+=k*delta(goal-angle);pitch+=k*(dip-pitch);
  rSpeed+=(95*delta(angle-roll)-7.45*rSpeed)*h;pSpeed+=(103*(pitch-lean)-9.5*pSpeed)*h;roll+=rSpeed*h;lean+=pSpeed*h;
 }
 swell=Math.max(Math.min(1,.13*Math.hypot(rSpeed,pSpeed)),swell*Math.exp(-dt*1.91));if(swell>.41)splash();
 if(t-tapAt>.42){look.x*=Math.exp(-dt*5);look.y*=Math.exp(-dt*5)}
 const damping=Math.exp(-1.46*dt);
 spin+=velocity*(1-damping)/1.46;
 velocity=Math.abs(velocity)<.008?0:velocity*damping;
 const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x)};
 const show=smooth((elapsed-5.25)/.71)*smooth((8.67-elapsed)/.78);
 view.frame(t,dt,angle,pitch,roll+.155*storm*Math.sin(6.3*elapsed),lean,storm,swell,flash,look,completed&&elapsed<9.4,spin,show);
 requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
