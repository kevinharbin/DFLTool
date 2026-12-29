import { StrikeTracker, applyHomography, brightLevel, cameraToScreen, captureCorners, scoreSuite, EARLY_MS } from '@dfl/detector';
import { applyExposure, canSetExposure, darkenCamera } from '../laser/exposure.ts';
import { captureZoomed, describeZoom, setZoom } from '../laser/zoom.ts';
import { SUITES, drawBackground, drawScreen, makeGame, rng } from './suite.ts';
import { drawShotMarks } from '../laser/zero-target.ts';

const $=id=>document.getElementById(id);
const video=$('v'),ov=$('ov'),oc=ov.getContext('2d'),scr=$('scr');
const DOTS=[[.1,.1],[.5,.1],[.9,.1],[.1,.5],[.5,.5],[.9,.5],[.1,.9],[.5,.9],[.9,.9]];
let stream=null,track=null,worker=null,running=false,path='-',work=[0,0],inflight=0,drag=-1,ac=null,caps={};
let tracker=new StrikeTracker(),pending=null,prev=0,flash=0,dropped=0,med=0,rec=null,chunks=[],lastHit=null,hitAt=0,dots=null;
const strikes=[],runs=[],timeline=[],ints=[],procs=[],reads=[],dets=[];let tickInts=[],tickProcs=[],tickReads=[],tickDets=[],readPath='',curRun=null,runTimer=null,sessionT0=0;
let quad=[[.1,.1],[.9,.1],[.9,.9],[.1,.9]];
const load=(k,f)=>{try{const v=JSON.parse(localStorage.getItem(k));if(v!=null)f(v)}catch{/* storage unavailable */}},keep=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{/* storage unavailable */}};
load('m0quad',q=>{if(q.length==4)quad=q});
// The exposure Find corners darkened the camera to (white on the screen just under clipping); null: automatic.
let exposure=null;load('m0exposure',v=>{exposure=v});let zoom=null;load('m0zoom',v=>{zoom=v});load('m0pic',v=>{$('pw').value=v[0];$('ph').value=v[1]});
if(!window.isSecureContext)$('sec').hidden=false;
const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0,sd=a=>{if(a.length<2)return 0;const m=mean(a);return Math.sqrt(a.reduce((s,v)=>s+(v-m)**2,0)/(a.length-1))};
const median=a=>{if(!a.length)return 0;const s=[...a].sort((x,y)=>x-y);return s[s.length>>1]};

// Screen mapping: homography from the dragged quad (camera, 0..1) to the picture (0..1).
let Hm=cameraToScreen(quad);
const remap=()=>{try{Hm=cameraToScreen(quad)}catch{/* keep the last good mapping while a corner is dragged across another */}};

function params(){tracker.debounceMs=+$('deb').value;if(worker)worker.postMessage({type:'params',p:{signal:$('sig').value,threshold:+$('thr').value,minArea:+$('mina').value,maxArea:+$('maxa').value,color:$('col').value,motion:$('mot').checked?1:0,quad},debug:$('dbg').checked})}

// One message per camera frame from the worker. Strike, pulse and debounce logic run here on frame timestamps.
function onMsg(e){const r=e.data;
if(r.type=='error'){$('act').textContent+=' | Detector stream stopped: '+r.msg;return}
if(r.type=='grab'){if(grabWait){const f=grabWait;grabWait=null;f(r)}return}
if(r.type!='frame'||!running)return;
if(path.includes('callback'))inflight=Math.max(0,inflight-1);
const now=r.ts;
if(prev){const dt=now-prev;if(dt>0){ints.push(dt);tickInts.push(dt);if(ints.length>240)ints.shift();if(ints.length>20&&med&&dt>1.5*med)dropped+=Math.round(dt/med)-1}}
prev=now;procs.push(r.proc);tickProcs.push(r.proc);if(procs.length>240)procs.shift();
reads.push(r.read);dets.push(r.det);tickReads.push(r.read);tickDets.push(r.det);if(reads.length>240){reads.shift();dets.shift()}readPath=r.readPath;
if(r.flash)flash++;dots=r.litSample||null;
const c=r.spot;if(c){lastHit=c;hitAt=performance.now()}
const u=tracker.push(now,c);
if(u.started){const k=u.started,s=applyHomography(Hm,k.x,k.y);
const rec={n:strikes.length+1,run:curRun?curRun.id:null,t:Math.round(k.t),ts:+now.toFixed(1),cam:[Math.round(k.x*video.videoWidth),Math.round(k.y*video.videoHeight)],screen:s.map(v=>+v.toFixed(4)),conf:+k.confidence.toFixed(2),area:k.area,peak:k.peak,color:k.color,pulseFrames:null,pulseMs:null};
if(suiteRun)rec.rt=Math.round(performance.now()-suiteRun.recStart);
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
const[w,h,f]=$('mode').value.split('x'),c={video:{width:{ideal:+w},height:{ideal:+h},frameRate:{ideal:+f}},audio:false},id=$('cam').value;if(id)c.video.deviceId={exact:id};else c.video.facingMode={ideal:'environment'};
try{stream=await navigator.mediaDevices.getUserMedia(c)}catch(e){$('act').textContent='Error ('+e.name+'): '+e.message+hint(e);return}
track=stream.getVideoTracks()[0];video.srcObject=stream;await video.play();await applyExposure(track,exposure);await setZoom(track,zoom);
const vw=video.videoWidth,vh=video.videoHeight,ww=+$('wres').value;work=[ww,Math.round(ww*vh/vw)];
$('stage').style.aspectRatio=vw+'/'+vh;ov.width=960;ov.height=Math.round(960*vh/vw);
const s=track.getSettings();$('act').textContent=vw+'x'+vh+' at '+(s.frameRate?Math.round(s.frameRate):'?')+' fps';
caps=track.getCapabilities?track.getCapabilities():{};$('caps').textContent=JSON.stringify({settings:s,capabilities:caps},null,1);
const ds=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind=='videoinput'),cs=$('cam');if(cs.options.length!=ds.length){cs.innerHTML=ds.map((d,i)=>'<option value="'+esc(d.deviceId)+'">'+esc(d.label||'Camera '+(i+1))+'</option>').join('')}
if(s.deviceId)cs.value=s.deviceId;
const ex=caps.exposureTime;$('expo').hidden=!(ex&&caps.exposureMode&&caps.exposureMode.includes('manual'));
if(ex){const sl=$('es');sl.min=ex.min;sl.max=ex.max;sl.step=ex.step||1;sl.value=s.exposureTime||ex.min;expText()}
worker=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});worker.onmessage=onMsg;worker.onerror=e=>{$('act').textContent+=' | Detector error: '+e.message};
worker.postMessage({type:'size',w:work[0],h:work[1]});params();
running=true;tracker=new StrikeTracker({debounceMs:+$('deb').value});pending=null;prev=0;inflight=0;ints.length=0;procs.length=0;reads.length=0;dets.length=0;tickInts=[];tickProcs=[];tickReads=[];tickDets=[];dropped=0;sessionT0=performance.now();
let ok=false;
if('MediaStreamTrackProcessor' in window){try{const pr=new MediaStreamTrackProcessor({track});worker.postMessage({type:'stream',readable:pr.readable},[pr.readable]);ok=true;path='Worker, MediaStreamTrackProcessor'}catch{/* fall back below */}}
if(!ok){path='Worker, video frame callback';pump()}
$('s0').textContent=path+', '+work[0]+'x'+work[1];$('rec').disabled=false;$('runb').disabled=false;$('cal').disabled=false}
function stop(){running=false;if(worker){worker.terminate();worker=null}if(stream)stream.getTracks().forEach(t=>t.stop());stream=null}
// Start camera also makes the page full screen, so the camera sees the picture as it will during play.
$('go').onclick=()=>{if(!document.fullscreenElement)document.documentElement.requestFullscreen?.().catch(()=>{});start()};$('cam').onchange=start;$('mode').onchange=()=>{if(stream)start()};$('wres').onchange=()=>{if(stream)start()};
const expText=()=>$('ev').textContent=$('es').value+' (raw units; if 100 microsecond units, '+($('es').value/10).toFixed(1)+' ms)';
$('ea').onclick=()=>track.applyConstraints({advanced:[{exposureMode:'continuous'}]}).catch(e=>$('ev').textContent=e.message);
$('em').onclick=()=>setExp();$('es').oninput=()=>{expText();setExp()};
function setExp(){track.applyConstraints({advanced:[{exposureMode:'manual',exposureTime:+$('es').value}]}).catch(e=>$('ev').textContent=e.message)}
[['thr','tv'],['deb','dv'],['mina','av'],['maxa','bv']].forEach(([a,b])=>$(a).oninput=()=>{$(b).textContent=$(a).value;params()});
$('col').onchange=params;$('dbg').onchange=params;$('sig').onchange=params;$('mot').onchange=params;
$('rb').onclick=()=>{if(worker)worker.postMessage({type:'reset'})};
$('rec').onclick=()=>{if(rec&&rec.state=='recording'){rec.stop();$('rec').textContent='Record clip';return}chunks=[];rec=recorder();rec.ondataavailable=e=>chunks.push(e.data);rec.onstop=()=>save(new Blob(chunks,{type:rec.mimeType||'video/webm'}),'laser-clip-'+Date.now()+'.webm');rec.start();$('rec').textContent='Stop recording'};
// A higher bitrate than the default keeps small, faint laser spots from being smoothed away.
function recorder(){try{return new MediaRecorder(stream,{videoBitsPerSecond:8e6})}catch{return new MediaRecorder(stream)}}
function save(b,n){const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=n;a.click()}
[$('pw'),$('ph')].forEach(i=>i.onchange=()=>{keep('m0pic',[+$('pw').value,+$('ph').value]);renderRuns()});

// Test screens: target dots, mid gray, or bright red-heavy game-like content (suite.ts) for false-positive tests.
DOTS.forEach(([x,y])=>{const i=document.createElement('i');i.style.left=x*100+'%';i.style.top=y*100+'%';scr.appendChild(i)});
let game=null;
function openScreen(mode){scr.dataset.mode=mode;scr.style.display='block';if(mode=='game')game=startGame();if(scr.requestFullscreen)scr.requestFullscreen().catch(()=>{})}
function closeScreen(){if(scr.style.display=='none')return;scr.style.display='none';if(game){game();game=null}if(document.fullscreenElement===scr)document.exitFullscreen().catch(()=>{})}
function leaveScreen(){if(suiteRun){suiteRun.aborted=true;return}if(curRun&&curRun.screen!='none')endRun();else if(calibrating)stopCorners();else closeScreen()}
scr.onclick=leaveScreen;addEventListener('keydown',e=>{if(e.key=='Escape'&&scr.style.display!='none')leaveScreen()});
// A test screen is full screen on its own; leaving it (Back, Escape) ends it, and the page stays full screen if it was.
document.addEventListener('fullscreenchange',()=>{if(document.fullscreenElement!==scr&&scr.style.display!='none')leaveScreen()});
$('tgb').onclick=()=>openScreen('target');
function startGame(){const c=$('gc'),x=c.getContext('2d'),g=makeGame();let raf=0;
function f(ms){if(c.width!=innerWidth||c.height!=innerHeight){c.width=innerWidth;c.height=innerHeight}g(x,c.width,c.height,ms/1000);raf=requestAnimationFrame(f)}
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
const SCRN={none:'This page',target:'Target dots',gray:'Mid gray',game:'Game-like',suite:'Suite screens'};
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function renderRuns(){$('runs').innerHTML=runs.map(R=>{const s=summary(R);return'<tr><td>'+R.id+'</td><td>'+R.test+'</td><td>'+esc(R.label)+'</td><td>'+SCRN[R.screen]+'</td><td>'+Math.round(s.seconds)+' s'+(R.dur==null?' (running)':'')+'</td><td>'+s.strikes+'</td><td><input type="number" min="0" data-run="'+R.id+'" value="'+(R.shots??'')+'" aria-label="Shots fired in run '+R.id+'"></td><td>'+(s.detectedPct!=null?s.detectedPct+'%':'')+'</td><td>'+(s.falsePer5min??'')+'</td><td>'+(s.pulseFrames!=null?s.pulseFrames+' fr, '+s.pulseMs+' ms':'')+'</td><td>'+(s.spreadMm?s.spreadMm.join(', '):'')+'</td><td>'+(s.offsetMm??'')+'</td></tr>'}).join('')}
$('runs').addEventListener('change',e=>{const id=+e.target.dataset.run;if(!id)return;const R=runs.find(r=>r.id==id);R.shots=e.target.value===''?null:+e.target.value;renderRuns()});

$('exp').onclick=()=>save(new Blob([JSON.stringify({when:new Date().toISOString(),version:$('ver').textContent.replace(/^Version /,''),ua:navigator.userAgent,detectorPath:path,detectorSize:work,video:track?[video.videoWidth,video.videoHeight]:null,settings:track&&track.getSettings(),capabilities:caps,
params:{signal:$('sig').value,thr:+$('thr').value,deb:+$('deb').value,mina:+$('mina').value,maxa:+$('maxa').value,color:$('col').value,motion:$('mot').checked?1:0},quad,suites,pictureMm:[+$('pw').value,+$('ph').value],targetDots:DOTS,
runs:runs.map(R=>({id:R.id,test:R.test,label:R.label,screen:R.screen,start:R.startIso,seconds:R.dur,shotsFired:R.shots,summary:summary(R)})),strikes,timeline},null,1)],{type:'application/json'}),'laser-log-'+Date.now()+'.json');
$('clr').onclick=()=>{if(curRun)endRun();strikes.length=0;runs.length=0;timeline.length=0;flash=0;dropped=0;suites.length=0;keep('m0suites',suites);renderRuns();renderSuites()};

// Live stats four times a second; one timeline sample per second for the sustained-load test.
setInterval(()=>{if(ints.length>20)med=median(ints);
$('s1').textContent=ints.length?(1000/mean(ints)).toFixed(1)+' fps':'-';$('s7').textContent=ints.length>1?sd(ints).toFixed(1)+' ms SD':'-';
$('s2').textContent=ints.length?Math.max(...ints).toFixed(0)+' ms':'-';$('s8').textContent=dropped;
$('s3').textContent=procs.length?mean(procs).toFixed(1)+' ms avg, '+Math.max(...procs).toFixed(1)+' max (read '+mean(reads).toFixed(1)+' by '+readPath+', detect '+mean(dets).toFixed(1)+')':'-';
$('s4').textContent=strikes.length;$('s5').textContent=flash;const l=strikes[strikes.length-1];$('s6').textContent=l&&l.pulseFrames?l.pulseFrames+' frames, about '+l.pulseMs+' ms':'-';
$('s9').textContent=running?Math.round((performance.now()-sessionT0)/1000)+' s':'-';
if(curRun)$('runst').textContent='Run '+curRun.id+': '+Math.round((performance.now()-curRun.start)/1000)+' s, '+strikes.filter(s=>s.run==curRun.id).length+' strikes';
$('log').innerHTML=strikes.slice(-8).reverse().map(s=>'<tr><td>'+s.n+'</td><td>'+(s.run??'')+'</td><td>'+s.screen[0].toFixed(3)+', '+s.screen[1].toFixed(3)+'</td><td>'+s.conf+'</td><td>'+s.area+'</td><td>'+s.peak+'</td><td>'+s.color+'</td><td>'+(s.pulseFrames??'')+'</td><td>'+(s.pulseMs??'')+'</td></tr>').join('')},250);
setInterval(()=>{if(!running)return;timeline.push({t:Math.round((performance.now()-sessionT0)/1000),run:curRun?curRun.id:null,fps:tickInts.length?+(1000/mean(tickInts)).toFixed(1):0,jitterMs:+sd(tickInts).toFixed(2),procMs:+mean(tickProcs).toFixed(2),procMaxMs:tickProcs.length?+Math.max(...tickProcs).toFixed(2):0,readMs:+mean(tickReads).toFixed(2),detMs:+mean(tickDets).toFixed(2),readPath,dropped,flash});tickInts=[];tickProcs=[];tickReads=[];tickDets=[]},1000);
draw();

// Recorded test suites (suite.ts): record the camera while a fixed series of screens with three
// targets each runs full screen. The suite record (screen times from the start of the recording, and
// target positions) goes into the JSON export, so the clip can be replayed and scored offline.
const suites=[];let suiteRun=null;
load('m0suites',v=>{if(Array.isArray(v))suites.push(...v)});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const hasManualExposure=()=>!!(caps.exposureTime&&caps.exposureMode&&caps.exposureMode.includes('manual'));
function setExposureMs(e){if(!track)return Promise.resolve();
if(e=='auto')return track.applyConstraints({advanced:[{exposureMode:'continuous'}]}).catch(()=>{});
const ex=caps.exposureTime,v=Math.min(ex.max,Math.max(ex.min,e*10));// exposureTime is in 100 microsecond units
return track.applyConstraints({advanced:[{exposureMode:'manual',exposureTime:v}]}).catch(()=>{})}
function suiteButtons(){if(running)$('runb').disabled=!!suiteRun;SUITES.forEach(S=>{const b=$('suite'+S.id);b.disabled=!running||!!suiteRun||!!curRun||(S.needsExposure&&!hasManualExposure())});
$('suiteB-note').hidden=!running||hasManualExposure()}

async function runSuite(S){if(!running||suiteRun||curRun)return;
const secs=S.seconds||Math.max(1,+$('ssec').value||4),countdown=Math.max(0,+$('scnt').value||0)*1000,settle=800;
const name='laser-suite-'+S.id+'-'+Date.now()+'.webm';
const run={id:runs.length+1,test:'Suite '+S.id,label:$('lab').value,screen:'suite',startIso:new Date().toISOString(),start:performance.now(),dur:null,shots:S.screens.reduce((a,sc)=>a+sc.targets.length,0)};
runs.push(run);curRun=run;renderRuns();
const R={suite:S.id,clip:name,startedAt:run.startIso,screens:[],pictureMm:[+$('pw').value,+$('ph').value],secondsPerScreen:secs,countdownMs:countdown,label:run.label,
detector:{signal:$('sig').value,thr:+$('thr').value,mina:+$('mina').value,maxa:+$('maxa').value,deb:+$('deb').value,width:work[0]}};
const st=suiteRun={recStart:0,aborted:false,phase:'countdown',screen:null,showTargets:false,left:0};
const c=$('gc'),x=c.getContext('2d'),game=makeGame(rng(7));let raf;
function frame(ms){if(c.width!=innerWidth||c.height!=innerHeight){c.width=innerWidth;c.height=innerHeight}const w=c.width,h=c.height,m=Math.min(w,h);
if(st.phase=='countdown'){x.fillStyle='#808080';x.fillRect(0,0,w,h);x.fillStyle='#2a2a2a';x.textAlign='center';
x.font='600 '+Math.round(m*.05)+'px system-ui';x.fillText(S.title,w/2,h*.3);
x.font='600 '+Math.round(m*.25)+'px system-ui';x.fillText(String(Math.max(1,Math.ceil(st.left/1000))),w/2,h*.62);
x.font=Math.round(m*.035)+'px system-ui';x.fillText((S.hint||'Hit each target once.')+' A new screen every '+secs+' s.',w/2,h*.8)}
else if(st.screen){const sc=st.screen;if(sc.bg.kind=='game')game(x,w,h,ms/1000);else drawBackground(x,w,h,sc.bg);
if(st.showTargets){drawScreen(x,w,h,sc);if(S.marks)drawShotMarks(x,strikes.filter(k=>k.run===run.id&&k.rt!==undefined&&k.rt>=st.screenMs-EARLY_MS).map(k=>k.screen),p=>[p[0]*w,p[1]*h],h/100)}}
else{x.fillStyle='#808080';x.fillRect(0,0,w,h)}
raf=requestAnimationFrame(frame)}
const chunksS=[],mr=recorder();mr.ondataavailable=e=>{if(e.data.size)chunksS.push(e.data)};
const stopped=new Promise(r=>mr.onstop=r);
await new Promise(r=>{mr.onstart=()=>{st.recStart=performance.now();r()};mr.start()});
$('suitest').textContent='Recording suite '+S.id+'.';suiteButtons();
scr.dataset.mode='suite';scr.style.display='block';raf=requestAnimationFrame(frame);
if(scr.requestFullscreen)await scr.requestFullscreen().catch(()=>{});
const t0=performance.now();while(!st.aborted&&(st.left=countdown-(performance.now()-t0))>0)await sleep(100);
let changedExposure=false;
for(let i=0;i<S.screens.length&&!st.aborted;i++){const sc=S.screens[i];st.phase='screens';st.screen=sc;st.showTargets=false;st.screenMs=Infinity;
if(sc.exposureMs!==undefined){await setExposureMs(sc.exposureMs);changedExposure=true;await sleep(settle)}
st.showTargets=true;await new Promise(r=>requestAnimationFrame(r));
const startMs=Math.round(performance.now()-st.recStart);st.screenMs=startMs;const camera=track&&track.getSettings?track.getSettings():{};
const exp={};if(sc.exposureMs!==undefined)exp.exposureMs=sc.exposureMs;
const rec={n:i+1,name:sc.name,startMs,endMs:startMs,targets:sc.targets,...exp,camera:{exposureMode:camera.exposureMode,exposureTime:camera.exposureTime,iso:camera.iso,frameRate:camera.frameRate,width:camera.width,height:camera.height}};
R.screens.push(rec);
const end=performance.now()+secs*1000;while(!st.aborted&&performance.now()<end)await sleep(50);
rec.endMs=Math.round(performance.now()-st.recStart)}
st.phase='done';st.screen=null;await sleep(300);
if(changedExposure){await setExposureMs('auto');await applyExposure(track,exposure)}
R.aborted=st.aborted||undefined;mr.stop();await stopped;cancelAnimationFrame(raf);
suiteRun=null;closeScreen();
save(new Blob(chunksS,{type:mr.mimeType||'video/webm'}),name);
R.live=liveScore(R,run.id);suites.push(R);keep('m0suites',suites);
endRun();suiteButtons();renderSuites();
$('suitest').textContent='Suite '+S.id+(R.aborted?' stopped early':' done')+'. The clip is downloading. Press Export JSON afterwards: the export holds the suite timing that replay needs.'}

// Score the live detector's strikes from the suite run, on the page's clock (ms from the recording start).
function liveScore(R,runId){const S=strikes.filter(s=>s.run==runId&&s.rt!=null).map(s=>({t:s.rt,screen:s.screen}));
const sc=scoreSuite(S,R,video.videoWidth&&video.videoHeight?video.videoWidth/video.videoHeight:16/9);
return{found:sc.found,targets:sc.targets,extra:sc.extra,outside:sc.outside,screens:sc.screens.map(s=>[s.found,s.extra])}}
function renderSuites(){$('suites').innerHTML=suites.map((R,i)=>{const l=R.live;
return'<tr><td>'+(i+1)+'</td><td>'+R.suite+'</td><td>'+esc(R.clip)+'</td><td>'+R.screens.length+(R.aborted?' (stopped)':'')+'</td><td>'+(l?l.found+' of '+l.targets:'')+'</td><td>'+(l?l.extra:'')+'</td></tr>'}).join('')}
SUITES.forEach(S=>{$('suite'+S.id).onclick=()=>runSuite(S)});
setInterval(suiteButtons,500);renderSuites();

// Find corners: flash the screen dark and light gray, faster than the camera's auto-exposure can follow,
// average camera frames of each, and fit the picture's outline in the difference (captureCorners).
// Find corners can always be pressed: pressing it again, or leaving its screen (tap, Escape), stops the run
// under way (calGen moves on: its frames are refused and it touches nothing more).
let grabWait=null,calGen=0,calibrating=false,calSet=false,quadBefore=null,zoomBefore=null;
function grabFrames(n,gen){if(gen!==undefined&&gen!==calGen)return Promise.reject(new Error('stopped'));const w=640,h=Math.round(640*video.videoHeight/video.videoWidth);
return new Promise((res,rej)=>{grabWait=res;worker.postMessage({type:'grab',n,w,h});setTimeout(()=>{if(grabWait===res){grabWait=null;rej(new Error('no camera frames'))}},5000)})}
function stopCorners(){if(!calibrating)return;calGen++;calibrating=false;scr.style.background='';closeScreen();$('calst').textContent='Find corners stopped.'+(calSet?' The new corners were kept (Undo puts the old ones back); the camera was not darkened.':' The corners were not changed.');if(calSet)$('calundo').hidden=false}
async function findCorners(){if(!running||curRun||suiteRun)return;if(calibrating)stopCorners();const g=++calGen;calibrating=true;calSet=false;const live=()=>g===calGen;
const st=$('calst');st.textContent='Finding corners: keep the camera still. Tap the screen or press Escape to stop.';$('calundo').hidden=true;
scr.dataset.mode='cal';scr.style.background='#000';scr.style.display='block';
try{if(scr.requestFullscreen)await scr.requestFullscreen().catch(()=>{});
// Zoomed so the picture fills the camera's view: laser dots come out bigger (captureZoomed).
const zr=await captureZoomed(track,()=>captureCorners({show:p=>{if(live())scr.style.background=p=='dark'?'#000':'#c0c0c0'},wait:sleep,grab:n=>grabFrames(n,g)}));if(!live())return;const r=zr.corners;if(r.ok&&zr.zoom){zoomBefore=zoom;zoom=zr.zoom.zoom;keep('m0zoom',zoom)}
let ex=null;
if(r.ok){calSet=true;quadBefore=quad.map(p=>[...p]);quad=r.quad.map(p=>[+Math.min(1,Math.max(0,p[0])).toFixed(4),+Math.min(1,Math.max(0,p[1])).toFixed(4)]);keep('m0quad',quad);remap();params();draw();
// White on the screen: darken the camera until white reads about 80, so laser dots show on light screens.
if(canSetExposure(track)){scr.style.background='#fff';st.textContent='Corners found. Darkening the camera: keep it still.';
try{ex=await darkenCamera(track,async()=>{const f=await grabFrames(3,g);return brightLevel(f.luma,f.w,f.h,quad)})}catch{ex=null}if(!live())return;if(ex){exposure=ex.exposure;keep('m0exposure',exposure)}}}
scr.style.background='';closeScreen();
if(r.ok){const exText=!ex?'':!ex.steps?' The camera is already dark enough: white reads '+Math.round(ex.level)+' (aim about 80).':ex.ok?' Camera darkened: white went from '+Math.round(ex.before)+' to '+Math.round(ex.level)+' (aim about 80 of 255).':' Camera darkened as far as it goes: white reads '+Math.round(ex.level)+' (aim about 80).';
st.textContent='Corners found. The picture covers '+Math.round(r.coverage*100)+'% of the camera view; '+(r.warning?r.warning:'its edges are straight to within '+r.residualPx.toFixed(1)+' px. Check the outline on the preview.')+(zr.zoom?' '+describeZoom(zr.zoom):'')+exText;$('calundo').hidden=false}
else st.textContent='Corners not found: '+r.reason+' The corners were not changed.'}
catch(e){if(live())st.textContent='Corners not found: '+e.message}
finally{if(live()){scr.style.background='';closeScreen();calibrating=false}}}
$('cal').onclick=findCorners;
$('calundo').onclick=()=>{if(!quadBefore)return;quad=quadBefore;quadBefore=null;if(zoomBefore!=null||zoom!=null){zoom=zoomBefore;keep('m0zoom',zoom);setZoom(track,zoom||1)}keep('m0quad',quad);remap();params();draw();$('calundo').hidden=true;$('calst').textContent='Corners put back.'};
