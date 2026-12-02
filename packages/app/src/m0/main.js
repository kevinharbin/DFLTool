import { StrikeTracker, applyHomography, cameraToScreen } from '@dfl/detector';

const $=id=>document.getElementById(id);
const video=$('v'),ov=$('ov'),oc=ov.getContext('2d'),scr=$('scr');
const DOTS=[[.1,.1],[.5,.1],[.9,.1],[.1,.5],[.5,.5],[.9,.5],[.1,.9],[.5,.9],[.9,.9]];
let stream=null,track=null,worker=null,running=false,path='-',work=[0,0],inflight=0,drag=-1,ac=null,caps={};
let tracker=new StrikeTracker(),pending=null,prev=0,flash=0,dropped=0,med=0,rec=null,chunks=[],lastHit=null,hitAt=0,dots=null;
const strikes=[],runs=[],timeline=[],ints=[],procs=[];let tickInts=[],tickProcs=[],curRun=null,runTimer=null,sessionT0=0;
let quad=[[.1,.1],[.9,.1],[.9,.9],[.1,.9]];
const load=(k,f)=>{try{const v=JSON.parse(localStorage.getItem(k));if(v!=null)f(v)}catch{/* storage unavailable */}},keep=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{/* storage unavailable */}};
load('m0quad',q=>{if(q.length==4)quad=q});load('m0pic',v=>{$('pw').value=v[0];$('ph').value=v[1]});
if(!window.isSecureContext)$('sec').hidden=false;
const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0,sd=a=>{if(a.length<2)return 0;const m=mean(a);return Math.sqrt(a.reduce((s,v)=>s+(v-m)**2,0)/(a.length-1))};
const median=a=>{if(!a.length)return 0;const s=[...a].sort((x,y)=>x-y);return s[s.length>>1]};

// Screen mapping: homography from the dragged quad (camera, 0..1) to the picture (0..1).
let Hm=cameraToScreen(quad);
const remap=()=>{try{Hm=cameraToScreen(quad)}catch{/* keep the last good mapping while a corner is dragged across another */}};

function params(){tracker.debounceMs=+$('deb').value;if(worker)worker.postMessage({type:'params',p:{threshold:+$('thr').value,minArea:+$('mina').value,maxArea:+$('maxa').value,color:$('col').value,quad},debug:$('dbg').checked})}

// One message per camera frame from the worker. Strike, pulse and debounce logic run here on frame timestamps.
function onMsg(e){const r=e.data;
if(r.type=='error'){$('act').textContent+=' | Detector stream stopped: '+r.msg;return}
if(r.type!='frame'||!running)return;
if(path.includes('callback'))inflight=Math.max(0,inflight-1);
const now=r.ts;
if(prev){const dt=now-prev;if(dt>0){ints.push(dt);tickInts.push(dt);if(ints.length>240)ints.shift();if(ints.length>20&&med&&dt>1.5*med)dropped+=Math.round(dt/med)-1}}
prev=now;procs.push(r.proc);tickProcs.push(r.proc);if(procs.length>240)procs.shift();
if(r.flash)flash++;dots=r.litSample||null;
const c=r.spot;if(c){lastHit=c;hitAt=performance.now()}
const u=tracker.push(now,c);
if(u.started){const k=u.started,s=applyHomography(Hm,k.x,k.y);
const rec={n:strikes.length+1,run:curRun?curRun.id:null,t:Math.round(k.t),ts:+now.toFixed(1),cam:[Math.round(k.x*video.videoWidth),Math.round(k.y*video.videoHeight)],screen:s.map(v=>+v.toFixed(4)),conf:+k.confidence.toFixed(2),area:k.area,peak:k.peak,color:k.color,pulseFrames:null,pulseMs:null};
strikes.push(rec);pending={k,rec};beep()}
if(u.ended&&pending&&pending.k===u.ended){pending.rec.pulseFrames=u.ended.pulseFrames;pending.rec.pulseMs=u.ended.pulseMs;pending=null}
draw()}

// Fallback when MediaStreamTrackProcessor is missing: copy each video frame to the worker as an ImageBitmap.
function pump(){if(!running)return;const cb=(now,meta)=>{if(!running)return;
if(inflight<2){inflight++;createImageBitmap(video).then(b=>{if(worker&&running)worker.postMessage({type:'bitmap',bmp:b,ts:(meta&&meta.captureTime)||now},[b]);else{b.close();inflight--}}).catch(()=>{inflight--})}
pump()};
if(video.requestVideoFrameCallback)video.requestVideoFrameCallback(cb);else requestAnimationFrame(t=>cb(t,null))}

function beep(){try{if(!ac)return;const o=ac.createOscillator(),g=ac.createGain();o.frequency.value=660;g.gain.value=.05;o.connect(g);g.connect(ac.destination);o.start();o.stop(ac.currentTime+.06)}catch{/* audio unavailable */}}
function draw(){const w=ov.width,h=ov.height;oc.clearRect(0,0,w,h);
if(dots&&$('dbg').checked){oc.fillStyle='#e3b66b';for(let i=0;i<dots.length;i+=2)oc.fillRect(dots[i]*w-1.5,dots[i+1]*h-1.5,3,3)}
oc.lineWidth=2;oc.strokeStyle='#7fc4cf';oc.beginPath();quad.forEach((q,i)=>i?oc.lineTo(q[0]*w,q[1]*h):oc.moveTo(q[0]*w,q[1]*h));oc.closePath();oc.stroke();
quad.forEach((q,i)=>{oc.fillStyle=i==drag?'#7fc4cf':'rgba(18,22,26,.85)';oc.beginPath();oc.arc(q[0]*w,q[1]*h,13,0,7);oc.fill();oc.stroke();oc.fillStyle=i==drag?'#0b1114':'#dfe4e8';oc.font='13px system-ui';oc.textAlign='center';oc.fillText(i+1,q[0]*w,q[1]*h+5)});
if(lastHit&&performance.now()-hitAt<500){oc.strokeStyle='#e3b66b';oc.beginPath();oc.arc(lastHit.x*w,lastHit.y*h,16,0,7);oc.stroke()}}
function pos(e){const r=ov.getBoundingClientRect();return[(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height,r]}
ov.addEventListener('pointerdown',e=>{const[x,y,r]=pos(e);let bd=1e9;quad.forEach((q,i)=>{const d=Math.hypot((q[0]-x)*r.width,(q[1]-y)*r.height);if(d<bd&&d<34){bd=d;drag=i}});if(drag>=0)ov.setPointerCapture(e.pointerId)});
ov.addEventListener('pointermove',e=>{if(drag<0)return;const[x,y]=pos(e);quad[drag]=[Math.min(1,Math.max(0,x)),Math.min(1,Math.max(0,y))];remap();if(!running)draw()});
ov.addEventListener('pointerup',()=>{if(drag>=0){drag=-1;keep('m0quad',quad);params();if(!running)draw()}});

function hint(e){return e.name=='NotAllowedError'?' Allow the camera for this page (lock icon, Site settings). If this page is inside a preview or an app, open it in a normal browser tab from the HTTPS or localhost address.':e.name=='NotFoundError'?' No camera found.':e.name=='NotReadableError'?' Another app is using the camera. Close it and try again.':e.name=='OverconstrainedError'?' This camera does not support that mode. Pick another mode.':''}
async function start(){
stop();if(!ac){try{ac=new(window.AudioContext||window.webkitAudioContext)()}catch{/* no audio */}}
const[w,h,f]=$('mode').value.split('x'),c={video:{width:{ideal:+w},height:{ideal:+h},frameRate:{ideal:+f}},audio:false},id=$('cam').value;if(id)c.video.deviceId={exact:id};
try{stream=await navigator.mediaDevices.getUserMedia(c)}catch(e){$('act').textContent='Error ('+e.name+'): '+e.message+hint(e);return}
track=stream.getVideoTracks()[0];video.srcObject=stream;await video.play();
const vw=video.videoWidth,vh=video.videoHeight,ww=+$('wres').value;work=[ww,Math.round(ww*vh/vw)];
$('stage').style.aspectRatio=vw+'/'+vh;ov.width=960;ov.height=Math.round(960*vh/vw);
const s=track.getSettings();$('act').textContent=vw+'x'+vh+' at '+(s.frameRate?Math.round(s.frameRate):'?')+' fps';
caps=track.getCapabilities?track.getCapabilities():{};$('caps').textContent=JSON.stringify({settings:s,capabilities:caps},null,1);
const ds=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind=='videoinput'),cs=$('cam');if(cs.options.length!=ds.length){cs.innerHTML=ds.map((d,i)=>'<option value="'+d.deviceId+'">'+(d.label||'Camera '+(i+1))+'</option>').join('')}
if(s.deviceId)cs.value=s.deviceId;
const ex=caps.exposureTime;$('expo').hidden=!(ex&&caps.exposureMode&&caps.exposureMode.includes('manual'));
if(ex){const sl=$('es');sl.min=ex.min;sl.max=ex.max;sl.step=ex.step||1;sl.value=s.exposureTime||ex.min;expText()}
worker=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});worker.onmessage=onMsg;worker.onerror=e=>{$('act').textContent+=' | Detector error: '+e.message};
worker.postMessage({type:'size',w:work[0],h:work[1]});params();
running=true;tracker=new StrikeTracker({debounceMs:+$('deb').value});pending=null;prev=0;inflight=0;ints.length=0;procs.length=0;tickInts=[];tickProcs=[];dropped=0;sessionT0=performance.now();
let ok=false;
if('MediaStreamTrackProcessor' in window){try{const pr=new MediaStreamTrackProcessor({track});worker.postMessage({type:'stream',readable:pr.readable},[pr.readable]);ok=true;path='Worker, MediaStreamTrackProcessor'}catch{/* fall back below */}}
if(!ok){path='Worker, video frame callback';pump()}
$('s0').textContent=path+', '+work[0]+'x'+work[1];$('rec').disabled=false;$('runb').disabled=false}
function stop(){running=false;if(worker){worker.terminate();worker=null}if(stream)stream.getTracks().forEach(t=>t.stop());stream=null}
$('go').onclick=start;$('cam').onchange=start;$('mode').onchange=()=>{if(stream)start()};$('wres').onchange=()=>{if(stream)start()};
const expText=()=>$('ev').textContent=$('es').value+' (raw units; if 100 microsecond units, '+($('es').value/10).toFixed(1)+' ms)';
$('ea').onclick=()=>track.applyConstraints({advanced:[{exposureMode:'continuous'}]}).catch(e=>$('ev').textContent=e.message);
$('em').onclick=()=>setExp();$('es').oninput=()=>{expText();setExp()};
function setExp(){track.applyConstraints({advanced:[{exposureMode:'manual',exposureTime:+$('es').value}]}).catch(e=>$('ev').textContent=e.message)}
[['thr','tv'],['deb','dv'],['mina','av'],['maxa','bv']].forEach(([a,b])=>$(a).oninput=()=>{$(b).textContent=$(a).value;params()});
$('col').onchange=params;$('dbg').onchange=params;
$('rb').onclick=()=>{if(worker)worker.postMessage({type:'reset'})};
$('rec').onclick=()=>{if(rec&&rec.state=='recording'){rec.stop();$('rec').textContent='Record clip';return}chunks=[];rec=new MediaRecorder(stream);rec.ondataavailable=e=>chunks.push(e.data);rec.onstop=()=>save(new Blob(chunks,{type:rec.mimeType||'video/webm'}),'laser-clip-'+Date.now()+'.webm');rec.start();$('rec').textContent='Stop recording'};
function save(b,n){const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=n;a.click()}
[$('pw'),$('ph')].forEach(i=>i.onchange=()=>{keep('m0pic',[+$('pw').value,+$('ph').value]);renderRuns()});

// Test screens: target dots, mid gray, or bright red-heavy game-like content for false-positive tests.
DOTS.forEach(([x,y])=>{const i=document.createElement('i');i.style.left=x*100+'%';i.style.top=y*100+'%';scr.appendChild(i)});
let game=null;
function openScreen(mode){scr.dataset.mode=mode;scr.style.display='block';if(mode=='game')game=startGame();if(scr.requestFullscreen)scr.requestFullscreen().catch(()=>{})}
function closeScreen(){if(scr.style.display=='none')return;scr.style.display='none';if(game){game();game=null}if(document.fullscreenElement)document.exitFullscreen().catch(()=>{})}
function leaveScreen(){if(curRun&&curRun.screen!='none')endRun();else closeScreen()}
scr.onclick=leaveScreen;addEventListener('keydown',e=>{if(e.key=='Escape'&&scr.style.display!='none')leaveScreen()});
document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement&&scr.style.display!='none')leaveScreen()});
$('tgb').onclick=()=>openScreen('target');
function startGame(){const c=$('gc'),x=c.getContext('2d');let raf=0,last=0,nextBoom=.5,nextBig=4;const booms=[],muz=[],R=Math.random;
const foes=Array.from({length:10},()=>({x:R(),y:.25+.5*R(),v:(R()-.5)*.15,s:.05+.08*R(),c:R()<.6?'#c8262b':'#e8641c'}));
function f(ms){const t=ms/1000,dt=last?Math.min(.05,t-last):0;last=t;
if(c.width!=innerWidth||c.height!=innerHeight){c.width=innerWidth;c.height=innerHeight}
const w=c.width,h=c.height,m=Math.min(w,h);
x.fillStyle='#1a1410';x.fillRect(0,0,w,h);x.fillStyle='#2b2018';for(let k=0;k<12;k++){const X=((k*w/6-t*120)%(w*2)+w*2)%(w*2)-w/6;x.fillRect(X,h*.68,w/10,h*.32)}
for(const o of foes){o.x+=o.v*dt;if(o.x<-.1||o.x>1.1)o.v=-o.v;const r=o.s*m;x.fillStyle=o.c;x.beginPath();x.arc(o.x*w,o.y*h,r*.45,0,7);x.fill();x.fillRect(o.x*w-r*.4,o.y*h+r*.4,r*.8,r*1.1)}
if(R()<dt*3){const o=foes[(R()*foes.length)|0];muz.push({x:o.x*w+o.s*m*.6,y:o.y*h+o.s*m*.7,l:.07})}
x.fillStyle='#fff7d8';for(let i=muz.length-1;i>=0;i--){const q=muz[i];x.beginPath();x.arc(q.x,q.y,m*.012,0,7);x.fill();q.l-=dt;if(q.l<=0)muz.splice(i,1)}
if(t>nextBoom){booms.push({x:R()*w,y:(.2+.6*R())*h,a:0});nextBoom=t+.8+R()*1.4}
for(let i=booms.length-1;i>=0;i--){const b=booms[i];b.a+=dt;const k=b.a/.5,r=m*(.05+.2*k);if(k>=1){booms.splice(i,1);continue}
const g=x.createRadialGradient(b.x,b.y,0,b.x,b.y,r);g.addColorStop(0,'rgba(255,255,240,'+(1-k)+')');g.addColorStop(.4,'rgba(255,200,60,'+(1-k)*.9+')');g.addColorStop(1,'rgba(220,60,20,0)');x.fillStyle=g;x.fillRect(b.x-r,b.y-r,2*r,2*r)}
if(t>nextBig){x.fillStyle='rgba(255,246,208,.85)';x.fillRect(w*.2,h*.2,w*.5,h*.6);if(t>nextBig+.1)nextBig=t+6+R()*4}
x.fillStyle='#b01e23';x.fillRect(0,h*.93,w*.35,h*.07);x.fillStyle='#f0f0f0';for(let i=0;i<10;i++)x.fillRect(w*.62+i*w*.03,h*.95,w*.015,h*.03);
x.fillStyle='#e23b3b';x.font='bold '+Math.round(m*.05)+'px system-ui';x.fillText('12450',w*.04,h*.08);
raf=requestAnimationFrame(f)}
raf=requestAnimationFrame(f);return()=>cancelAnimationFrame(raf)}

// Runs tag strikes with a test name and work out the M0 measures for each one.
const TESTDEF={E3:['gray',0],E5:['target',0],E6:['game',300],E8:['none',1200],E10:['gray',0]};
$('exn').onchange=()=>{const d=TESTDEF[$('exn').value];if(d){$('scrm').value=d[0];$('dur').value=d[1]}};
$('runb').onclick=()=>curRun?endRun():startRun();
function startRun(){const sm=$('scrm').value;curRun={id:runs.length+1,test:$('exn').value,label:$('lab').value,screen:sm,startIso:new Date().toISOString(),start:performance.now(),dur:null,shots:null};runs.push(curRun);
$('runb').textContent='Stop run';const d=+$('dur').value;if(d>0)runTimer=setTimeout(endRun,d*1000);renderRuns();if(sm!='none')openScreen(sm)}
function endRun(){if(!curRun)return;clearTimeout(runTimer);curRun.dur=+((performance.now()-curRun.start)/1000).toFixed(1);curRun=null;$('runb').textContent='Start run';$('runst').textContent='';closeScreen();renderRuns()}
function summary(R){const S=strikes.filter(s=>s.run==R.id),dur=R.dur!=null?R.dur:(performance.now()-R.start)/1000,o={strikes:S.length,seconds:+dur.toFixed(1)};
if(R.shots>0)o.detectedPct=+(S.length/R.shots*100).toFixed(1);
if(R.test=='E6'&&dur>0)o.falsePer5min=+(S.length/dur*300).toFixed(2);
const pf=S.filter(s=>s.pulseFrames);if(pf.length){o.pulseFrames=+mean(pf.map(s=>s.pulseFrames)).toFixed(2);o.pulseMs=Math.round(mean(pf.map(s=>s.pulseMs)));o.area=+mean(pf.map(s=>s.area)).toFixed(1);o.peak=Math.round(mean(pf.map(s=>s.peak)))}
if(R.screen=='target'&&S.length){const pw=+$('pw').value,ph=+$('ph').value,g=DOTS.map(()=>[]);
S.forEach(s=>{let b=0,bd=1e9;DOTS.forEach((d,i)=>{const e=Math.hypot((s.screen[0]-d[0])*pw,(s.screen[1]-d[1])*ph);if(e<bd){bd=e;b=i}});g[b].push([(s.screen[0]-DOTS[b][0])*pw,(s.screen[1]-DOTS[b][1])*ph])});
let nx=0,vx=0,vy=0,off=[];o.dots=g.map((a,i)=>{if(!a.length)return null;const X=a.map(v=>v[0]),Y=a.map(v=>v[1]),mx=mean(X),my=mean(Y);off.push(Math.hypot(mx,my));
if(a.length>1){nx+=a.length-1;vx+=sd(X)**2*(a.length-1);vy+=sd(Y)**2*(a.length-1)}
return{dot:DOTS[i],n:a.length,meanMm:[+mx.toFixed(2),+my.toFixed(2)],sdMm:[+sd(X).toFixed(2),+sd(Y).toFixed(2)]}}).filter(Boolean);
if(nx)o.spreadMm=[+Math.sqrt(vx/nx).toFixed(2),+Math.sqrt(vy/nx).toFixed(2)];o.offsetMm=+mean(off).toFixed(2)}
return o}
const SCRN={none:'This page',target:'Target dots',gray:'Mid gray',game:'Game-like'};
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function renderRuns(){$('runs').innerHTML=runs.map(R=>{const s=summary(R);return'<tr><td>'+R.id+'</td><td>'+R.test+'</td><td>'+esc(R.label)+'</td><td>'+SCRN[R.screen]+'</td><td>'+Math.round(s.seconds)+' s'+(R.dur==null?' (running)':'')+'</td><td>'+s.strikes+'</td><td><input type="number" min="0" data-run="'+R.id+'" value="'+(R.shots??'')+'" aria-label="Shots fired in run '+R.id+'"></td><td>'+(s.detectedPct!=null?s.detectedPct+'%':'')+'</td><td>'+(s.falsePer5min??'')+'</td><td>'+(s.pulseFrames!=null?s.pulseFrames+' fr, '+s.pulseMs+' ms':'')+'</td><td>'+(s.spreadMm?s.spreadMm.join(', '):'')+'</td><td>'+(s.offsetMm??'')+'</td></tr>'}).join('')}
$('runs').addEventListener('change',e=>{const id=+e.target.dataset.run;if(!id)return;const R=runs.find(r=>r.id==id);R.shots=e.target.value===''?null:+e.target.value;renderRuns()});

$('exp').onclick=()=>save(new Blob([JSON.stringify({when:new Date().toISOString(),ua:navigator.userAgent,detectorPath:path,detectorSize:work,video:track?[video.videoWidth,video.videoHeight]:null,settings:track&&track.getSettings(),capabilities:caps,
params:{thr:+$('thr').value,deb:+$('deb').value,mina:+$('mina').value,maxa:+$('maxa').value,color:$('col').value},quad,pictureMm:[+$('pw').value,+$('ph').value],targetDots:DOTS,
runs:runs.map(R=>({id:R.id,test:R.test,label:R.label,screen:R.screen,start:R.startIso,seconds:R.dur,shotsFired:R.shots,summary:summary(R)})),strikes,timeline},null,1)],{type:'application/json'}),'laser-log-'+Date.now()+'.json');
$('clr').onclick=()=>{if(curRun)endRun();strikes.length=0;runs.length=0;timeline.length=0;flash=0;dropped=0;renderRuns()};

// Live stats four times a second; one timeline sample per second for the sustained-load test.
setInterval(()=>{if(ints.length>20)med=median(ints);
$('s1').textContent=ints.length?(1000/mean(ints)).toFixed(1)+' fps':'-';$('s7').textContent=ints.length>1?sd(ints).toFixed(1)+' ms SD':'-';
$('s2').textContent=ints.length?Math.max(...ints).toFixed(0)+' ms':'-';$('s8').textContent=dropped;
$('s3').textContent=procs.length?mean(procs).toFixed(1)+' ms avg, '+Math.max(...procs).toFixed(1)+' max':'-';
$('s4').textContent=strikes.length;$('s5').textContent=flash;const l=strikes[strikes.length-1];$('s6').textContent=l&&l.pulseFrames?l.pulseFrames+' frames, about '+l.pulseMs+' ms':'-';
$('s9').textContent=running?Math.round((performance.now()-sessionT0)/1000)+' s':'-';
if(curRun)$('runst').textContent='Run '+curRun.id+': '+Math.round((performance.now()-curRun.start)/1000)+' s, '+strikes.filter(s=>s.run==curRun.id).length+' strikes';
$('log').innerHTML=strikes.slice(-8).reverse().map(s=>'<tr><td>'+s.n+'</td><td>'+(s.run??'')+'</td><td>'+s.screen[0].toFixed(3)+', '+s.screen[1].toFixed(3)+'</td><td>'+s.conf+'</td><td>'+s.area+'</td><td>'+s.peak+'</td><td>'+s.color+'</td><td>'+(s.pulseFrames??'')+'</td><td>'+(s.pulseMs??'')+'</td></tr>').join('')},250);
setInterval(()=>{if(!running)return;timeline.push({t:Math.round((performance.now()-sessionT0)/1000),run:curRun?curRun.id:null,fps:tickInts.length?+(1000/mean(tickInts)).toFixed(1):0,jitterMs:+sd(tickInts).toFixed(2),procMs:+mean(tickProcs).toFixed(2),procMaxMs:tickProcs.length?+Math.max(...tickProcs).toFixed(2):0,dropped,flash});tickInts=[];tickProcs=[]},1000);
draw();
