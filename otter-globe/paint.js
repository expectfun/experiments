import * as T from './three.module.js';
let seed=742;
const rand=()=> (seed=seed*16807%2147483647)/2147483647;
function draw(w,h){const el=document.createElement('canvas');el.width=w;el.height=h;return el.getContext('2d')}
function stops(g,colors){colors.forEach((s,i)=>Array.isArray(s)?g.addColorStop(...s):g.addColorStop(i/(colors.length-1),s));return g}
function oval(c,x,y,w,h,color,a=0){c.beginPath();c.ellipse(x,y,w,h,a,0,Math.PI*2);c.fillStyle=color;c.fill()}
function radial(c,x,y,r,...colors){return stops(c.createRadialGradient(x,y,0,x,y,r),colors)}
function soft(c,n){let s=draw(c.canvas.width,c.canvas.height);s.drawImage(c.canvas,0,0);s.filter=`blur(${n}px)`;s.drawImage(c.canvas,0,0);return new T.CanvasTexture(s.canvas)}
export function coast(){
 const c=draw(1536,1536);
 c.fillStyle=stops(c.createLinearGradient(0,0,0,1536),['#0a132c',[.21,'#192c56'],[.34,'#565b8c'],[.445,'#c18192'],[.495,'#ffbc8e'],[.501,'#ffe1b1'],[.504,'#697594'],[.55,'#515e84'],[.67,'#1c3859'],[.86,'#0d1c36'],'#050e1e']);c.fillRect(0,0,1536,1536);
 for(let i=0;i<240;i++)oval(c,rand()*1536,380+rand()*375,10+rand()*110,1+rand()*8,rand()<.63?'#ffede518':'#32295f17',-.03);
 for(let i=0;i<700;i++)oval(c,rand()*1536,rand()*580,rand()*2,rand()*2,'#fff5eb9d');
 c.fillStyle=radial(c,1030,723,337,'#fffbd8','#ffb36692','#f8ab6100');c.fillRect(0,0,1536,769);oval(c,1030,723,35,35,'#fffedf');
 for(let j=0;j<2;j++){c.beginPath();c.moveTo(0,770);for(let x=0;x<=1540;x+=10)c.lineTo(x,769-Math.max(0,(Math.sin(x*.014+j)+.45*Math.cos(x*.039)+rand()*.25)*19+14-60*Math.exp(-(((x-1040)/170)**2))));c.lineTo(1540,770);c.fillStyle=['#72678db0','#484f78ac'][j];c.fill()}
 for(let i=0;i<3000;i++){let x=rand()*1536,y=768+rand()**2*768;oval(c,x,y,5+rand()*105,rand()*3+1,rand()<.6?'#182e521b':'#c5f4ff1f')}
 for(let i=0;i<400;i++){let d=rand()**3;oval(c,1030+(rand()-.5)*(95+340*d),771+d*510,rand()*22+1,rand()*5+1,`rgba(255,203,136,${rand()*.8*(1-d)})`)}
 return soft(c,6);
}
export function shore(){
 const c=draw(1024,1024);c.fillStyle=stops(c.createLinearGradient(0,0,0,1024),['#173d5f','#33bdb6','#6ad9ce']);c.fillRect(0,0,1024,1024);
 for(let i=0;i<630;i++)oval(c,rand()*1024,rand()*1024,rand()*37,rand()*4,'#dafbf518');
 for(const [dy,color] of [[-56,'#abfff42a'],[-31,'#ffffff7a'],[-27,'#63c5bd'],[-14,'#d9f9ed'],[-8,'#e2ba93'],[0,'#ffe1ad']]){c.beginPath();c.moveTo(0,1024);for(let x=0;x<=1024;x+=4)c.lineTo(x,364+dy+44*Math.cos(x*.012)+15*Math.sin(x*.034)+rand()*6);c.lineTo(1024,1024);c.fillStyle=color;c.fill()}
 for(let i=0;i<3600;i++)oval(c,rand()*1024,380+rand()*660,rand()*3,rand()*2,rand()<.5?'#93585335':'#ffffff59');
 for(let j=0;j<25;j++){
  let x=rand()*1024,y=405+rand()*620;
  for(let k=0;k<6;k++){
   let a=x+rand()*90,b=y+rand()*54,r=7+rand()*34;
   oval(c,a+3,b+8,r*1.2,r*.87,'#6e463c44');oval(c,a,b,r,r*.8,radial(c,a-r*.38,b-r*.5,r*1.4,'#b8a7a1','#766b75','#3b4259'),rand());
  }
  for(let k=0;k<32;k++)oval(c,x+rand()*68,y+rand()*38,2+rand()*5,6+rand()*21,['#509164','#275458','#9fbc60'][k%3],rand()*3);
 }
 return soft(c,3);
}
export function collar(c){
 c.width=1200;c.height=220;const b=c.getContext('2d');b.scale(2,2);
 const band=(y,h,pad,colors)=>{let x=pad,w=600-pad*2;b.beginPath();b.moveTo(x,y);b.bezierCurveTo(x,y+58,x+w,y+58,x+w,y);b.lineTo(x+w,y+h);b.bezierCurveTo(x+w,y+h+58,x,y+h+58,x,y+h);b.closePath();b.fillStyle=stops(b.createLinearGradient(x,0,x+w,0),colors);b.fill()};
 const gold=['#713d2a','#ffbd66','#fff5b2','#cc782d','#edac51','#fff1b4','#f7b756','#ffd889','#844325'];
 band(3,52,6,['#2c151c','#834020','#4e2019','#733521','#4b221b','#25141d']);
 for(let i=0;i<130;i++)band(6+rand()*46,.2+rand()*.7,6,[rand()<.5?'#e8934328':'#15041c35','#ffd38816','#13031c33']);
 band(51,4,6,gold);band(1,6,6,gold);band(6,1,6,['#643020','#ef9d64','#783424']);
 b.translate(300,72);b.beginPath();b.roundRect(-159,-24,318,48,13);b.fillStyle='#411923';b.fill();b.translate(0,-2);b.fillStyle=stops(b.createLinearGradient(-160,0,160,0),gold);b.fill();b.strokeStyle='#ffdf86';b.stroke();
 b.fillStyle='#471e15';b.textAlign='center';b.font='bold 29px Georgia,serif';b.fillText('do not disturb',0,10);
 for(let x of [-137,137]) oval(b,x,0,5,5,radial(b,x-2,-2,7,'#fffbbe','#da933d','#633120'));
}
export function cloud(){
 const c=draw(512,320);
 for(let [x,y,r] of [[87,174,48],[418,178,45],[142,139,70],[342,136,84],[250,118,104],[149,190,55],[353,185,60],[208,163,77],[275,182,67]]){
  oval(c,x,y,r,r*.94,radial(c,x+r*.28,y-r*.79,r*1.7,'#d8cddd','#848aa8','#4a5479','#373657','#625068'));
 }
 c.globalCompositeOperation='source-atop';c.fillStyle=radial(c,260,285,150,'#ffdb8a','#e5875011','#e08b5100');c.fillRect(0,0,512,320);return new T.CanvasTexture(c.canvas)
}
export function bolt(){const c=draw(160,200);c.shadowColor='#ffb234';c.shadowBlur=22;c.fillStyle='#fffbd7';const p=new Path2D('M86 24L49 111L79 103L58 180L118 78L83 85L116 24Z');for(let i=0;i<3;i++)c.fill(p);return new T.CanvasTexture(c.canvas)}
