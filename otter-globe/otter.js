import * as T from './three.module.js';

// Happy-Otter is a static, indexed GLB. Split connected islands once so we can
// animate the character without shipping a second, rigged copy of the asset.
export async function otter(uniforms){
 const data=await (await fetch(new URL('./Happy-Otter.glb',import.meta.url))).arrayBuffer();
 const end=new DataView(data).getUint32(12,true)+20;
 const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(data,20,end-20)));
 function read(n,C){const a=doc.accessors[n], v=doc.bufferViews[a.bufferView];return new C(data,end+8+(v.byteOffset||0),v.byteLength/4)}
 const parts={};
 for(const [m,mesh] of doc.meshes.entries()){
  if([1,2,15,16].includes(m))continue;
  const p=mesh.primitives[0],pos=read(p.attributes.POSITION,Float32Array),tri=read(p.indices,Uint32Array),ids=Array.from({length:pos.length/3},(_,i)=>i);
  function root(i){while(ids[i]!=i)i=ids[i]=ids[ids[i]];return i}
  for(let t=0;t<tri.length;t+=3){const a=root(tri[t]);ids[root(tri[t+1])]=a;ids[root(tri[t+2])]=a}
  const islands=new Map();
  for(let i=0;i<ids.length;i++){
   const key=root(i);if(!islands.has(key))islands.set(key,{vs:[],ts:[]});islands.get(key).vs.push(i);
  }
  for(const i of tri)islands.get(root(i)).ts.push(i);
  for(const {vs,ts} of islands.values()){
   const center=d=>vs.reduce((s,i)=>s+pos[i*3+d],0)*1000/vs.length;
   const x=center(0),y=center(1),z=center(2);
   // Remove the original static code strips. All the keys travel with the lid.
   if(vs.length==72 && (m===4||m===6||m===14||m===12&&z>12))continue;
   let part='body';
   if((m==3&&y>26)||(m==4&&z<0)||(m==5&&z<0&&y>24)||(m==6&&z<0)||(m>=7&&m<=11))part='head';
   if(m==3&&z>-18&&y<26&&Math.abs(x)>7)part=x<0?'left':'right';
   if(m==0&&vs.length>800)part='tail';
   if((m==5&&(vs.length==72||vs.length==8&&z>0))||(m>5&&vs.length==72))part='computer';
   const outline= (m==0||m==3)&&vs.length>250;
   const group=parts[part]??={verts:[],colors:[],edges:[],indices:[]};
   const remap=new Map();
   const rgb=({3:[1,.49,.13],4:[1,.81,.37],5:[.052,.102,.214],0:[.53,.23,.36]})[m]||mesh.name.slice(6).match(/../g).map(n=>parseInt(n,16)/255);
   for(const i of vs){remap.set(i,group.verts.length/3);group.verts.push(...pos.subarray(i*3,i*3+3));group.colors.push(...rgb);group.edges.push(outline?1:0)}
   for(const i of ts)group.indices.push(remap.get(i));
  }
 }
 const root=new T.Group(),rig={},base=new T.Group();root.add(base);base.scale.setScalar(12.1);base.rotation.y=.975;
 const toon=new T.ShaderMaterial({uniforms,vertexShader:`attribute vec3 paint; varying vec3 c,n;void main(){c=paint;n=normalMatrix*normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
 fragmentShader:`varying vec3 c,n;uniform float flash; uniform vec3 skyUp;
 void main(){vec3 N=normalize(n);float l=dot(N,normalize(skyUp+vec3(-.38,0.,.75)));
 vec3 col=c*(.81+.11*l+.16*smoothstep(.14,.22,l)+.045*smoothstep(.78,.83,l));
 col+=vec3(.08,-.02,.018)*smoothstep(.55,1.,c.r)*(1.-smoothstep(.13,.21,l));
 col+=vec3(.34,.24,.12)*smoothstep(.55,.95,l)*pow(1.-max(N.z,0.),2.);
 col+=vec3(.37,.22,.08)*max(dot(N,skyUp),0.)*flash;gl_FragColor=vec4(col,1.);}`});
 const ink=new T.ShaderMaterial({side:T.BackSide,vertexShader:`attribute float edge; varying float k; void main(){k=edge;gl_Position=projectionMatrix*modelViewMatrix*vec4(position+normal*.00092*edge,1.);}`,
 fragmentShader:`varying float k;void main(){if(k<.5)discard;gl_FragColor=vec4(.038,.073,.172,1.);}`});
 for(const [name,g] of Object.entries(parts)){
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(g.verts,3));geo.setAttribute('paint',new T.Float32BufferAttribute(g.colors,3));geo.setAttribute('edge',new T.Float32BufferAttribute(g.edges,1));geo.setIndex(g.indices);geo.computeVertexNormals();
  const pivot=rig[name]=new T.Group();base.add(pivot);
  const v=pivot.position;
  if(name=='head')v.set(0,.028,-.032);else if(name=='tail')v.set(0,.006,.031);else if(name=='left'||name=='right')v.set(0,.012,-.015);
  geo.translate(-v.x,-v.y,-v.z);pivot.add(new T.Mesh(geo,toon));if(g.edges.includes(1))pivot.add(new T.Mesh(geo,ink));
 }
 const laptop=rig.computer,grip=new T.Vector3(0,.023,.007);
 const display=new T.Group();laptop.add(display);display.position.set(0,.0348,.0201);display.rotation.x=.221;
 function screen(mode,frame=0){
  const done=mode==='merged';
  const canvas=document.createElement('canvas');canvas.width=512;canvas.height=288;const c=canvas.getContext('2d');
  const grad=c.createRadialGradient(250,135,10,250,135,278);grad.addColorStop(0,done?'#3ba675':'#057584');grad.addColorStop(1,'#05243e');c.fillStyle=grad;c.beginPath();c.roundRect(0,0,512,288,34);c.fill();
  if(done){c.textAlign='center';c.fillStyle='#caff9d';c.shadowBlur=18;c.shadowColor='#87ff66';c.font='bold 112px sans-serif';c.fillText('✓',256,130);c.font='bold 96px sans-serif';c.fillText('Merged',256,231)}
  else if(mode==='voice'){
   c.lineCap='round';c.lineWidth=22;
   for(let i=-5;i<=5;i++){
    const h=8+Math.cos(i*.246)*(50+43*Math.sin(frame*Math.PI/5+i*1.9));
    c.strokeStyle=i%3?'#7fffe0':'#f6fff4';c.beginPath();c.moveTo(256+36*i,144-h);c.lineTo(256+36*i,144+h);c.stroke();
   }
  }
  else{c.lineWidth=18;c.lineCap='round';for(let i=0;i<4;i++){c.strokeStyle=['#94fff1','#ffcf7b','#39dbff','#89ff94'][i];let x=i%2?132:72;c.beginPath();c.moveTo(x,68+i*51);c.lineTo(x+[223,263,154,92][i],68+i*51);c.stroke()}}
  return new T.CanvasTexture(canvas)
 }
 const code=screen('code'),merged=screen('merged');
 const voice=Array.from({length:10},(_,f)=>screen('voice',f));
 const panel=new T.Mesh(new T.PlaneGeometry(.0315,.0183),new T.MeshBasicMaterial({map:code,alphaTest:.35}));
 panel.rotation.y=Math.PI;panel.position.z=-.00195;display.add(panel);
 const emblem=document.createElement('canvas');emblem.width=emblem.height=96;
 const pen=emblem.getContext('2d');pen.fillStyle='#073457';
 for(let i=0;i<9;i++)if(i!==1&&i!==7){pen.beginPath();pen.roundRect(i%3*32+1,Math.floor(i/3)*32+1,30,30,4);pen.fill()}
 const logo=new T.Mesh(new T.PlaneGeometry(.009,.009),new T.MeshBasicMaterial({map:new T.CanvasTexture(emblem),alphaTest:.4}));
 logo.position.z=.00172;display.add(logo);
 const inv=new T.Quaternion(),target=new T.Quaternion(),pose=new T.Euler(),offset=new T.Vector3();
 const atRest=new T.Quaternion();
 // Lift the hands from the shoulders, keeping the fingertips on the keyboard.
 for(const p of [rig.left,rig.right]){
  const geo=p.children[0].geometry,attr=geo.attributes.position;
  p.userData.rest=attr.clone();attr.setUsage(T.DynamicDrawUsage);
 }
 const hand=new T.Vector3(),headPos=new T.Vector3(),lift=new T.Vector3();
 function present(turn,roll){
  base.getWorldQuaternion(inv).invert();
  // Compose in camera coordinates so the screen reads upright at any yaw.
  target.setFromEuler(pose.set(-display.rotation.x,Math.PI,roll,'ZYX')).premultiply(inv);
  laptop.quaternion.copy(atRest).slerp(target,turn);
  laptop.scale.setScalar(1+.25*turn);
  offset.copy(grip).applyQuaternion(laptop.quaternion).multiplyScalar(laptop.scale.x);
  laptop.position.copy(grip).sub(offset);
  // Bring the keyboard forward just enough to clear the otter's face and tail.
  headPos.set(0,.03,-.033).sub(grip).applyQuaternion(base.quaternion);
  headPos.applyQuaternion(root.quaternion).applyQuaternion(root.parent.quaternion);
  const forward=Math.max(.031,headPos.z+.034);
  const side=-.009*Math.tanh(80*(headPos.x*Math.cos(roll)+headPos.y*Math.sin(roll)));
  const up=.011;
  offset.set(side*Math.cos(roll)-Math.sin(roll)*up,side*Math.sin(roll)+Math.cos(roll)*up,forward).applyQuaternion(inv);
  laptop.position.addScaledVector(offset,turn);
  lift.set(.003*Math.sin(roll),-.003*Math.cos(roll),-.015).applyQuaternion(inv).add(offset);
  for(const p of [rig.left,rig.right]){
   const a=p.children[0].geometry.attributes.position,rest=p.userData.rest;
   for(let i=0;i<a.count;i++){
    hand.fromBufferAttribute(rest,i).add(p.position);
    const weight=T.MathUtils.smoothstep(hand.z,-.023,.002);
    // Paws slide under the base during the turn.
    hand.addScaledVector(lift,turn*weight).sub(p.position);
    a.setXYZ(i,hand.x,hand.y,hand.z);
   }
   a.needsUpdate=true;p.children[0].geometry.computeVertexNormals();
  }
 }
 let lastTurn=0;
 return {root,animate(t,s,look,done,turn,roll){
  rig.head.rotation.set(.028*Math.sin(2.1*t)-look.y*.33,look.x*.48,.025*Math.cos(t*2)+.12*s*Math.sin(t*7));
  rig.left.rotation.x=.062*Math.sin(t*13)*(1-s)+s*.12;rig.right.rotation.x=.05*Math.cos(t*15)*(1-s)+s*.12;
  rig.tail.rotation.x=.075*Math.cos(t*1.85)+s*.2*Math.sin(t*4)+turn*.96;
  panel.material.map=done?merged:t%7>4.4?voice[Math.floor(t*11)%voice.length]:code;
  if(turn||lastTurn)present(turn,roll);lastTurn=turn;
 }}
}
