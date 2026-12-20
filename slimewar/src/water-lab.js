import { createWaterState, stepWater } from './water.js';

const $=selector=>document.querySelector(selector),canvas=$('#lab-canvas'),context=canvas.getContext('2d');
let state,running=false,last=0,readoutAt=0;
function sample(){
  const density=Number($('#lab-density').value),current=Number($('#lab-current').value),drag=Number($('#lab-drag').value);
  if(!Number.isFinite(density)||density<.2||density>3||!Number.isFinite(current)||Math.abs(current)>3||!Number.isFinite(drag)||drag<0||drag>10)throw new Error('Use density 0.2–3, current −3–3, and drag 0–10.');
  const scenario=$('#lab-scenario').value;
  const body={x:3,y:.5,width:.8,height:.8,vx:0,vy:0,mass:density*.64,restitution:0,airDrag:.03};
  const world={bounds:{left:0,top:0,right:12,bottom:8},gravity:9.81,water:{left:2,right:10,surface:3,bottom:8,density:1,drag,currentX:current,currentY:0},solids:[]};
  if(scenario==='sink')body.y=3.2;
  if(scenario==='current'){body.y=4.5;body.x=3;}
  if(scenario==='exit'){body.y=3.2;body.vy=-8;}
  if(scenario==='collision'){body.x=5.5;world.solids=[{x:5,y:6,width:3,height:.4}];}
  return createWaterState({body,world});
}
function pause(){running=false;last=0;$('#lab-run').textContent='Run simulation';}
function reset(){
  pause();try{state=sample();$('#lab-run').disabled=false;$('#lab-step').disabled=false;$('#lab-status').textContent='Paused. Use Step or Run simulation.';render(true);}catch(error){$('#lab-run').disabled=true;$('#lab-step').disabled=true;$('#lab-status').textContent=error.message;}
}
function advance(seconds){
  try{
    state=stepWater(state,seconds);
    const event=state.events.at(-1);
    if(event)$('#lab-status').textContent=`Water transition: ${event.type}. ${Math.round(state.submergedFraction*100)}% submerged.`;
  }catch(error){pause();$('#lab-status').textContent=error.message;}
}
function render(readings=false){
  if(!state)return;
  const bounds=canvas.getBoundingClientRect(),ratio=Math.min(2,devicePixelRatio||1);
  const width=Math.max(1,Math.round(bounds.width*ratio)),height=Math.max(1,Math.round(bounds.height*ratio));
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
  context.setTransform(width/12,0,0,height/8,0,0);context.clearRect(0,0,12,8);
  const water=state.world.water;context.fillStyle='#244f69';context.fillRect(water.left,water.surface,water.right-water.left,water.bottom-water.surface);
  context.strokeStyle='#95d8ed';context.lineWidth=.035;context.beginPath();context.moveTo(water.left,water.surface);context.lineTo(water.right,water.surface);context.stroke();
  context.fillStyle='#a8b097';for(const solid of state.world.solids)context.fillRect(solid.x,solid.y,solid.width,solid.height);
  const body=state.body;context.fillStyle='#d4ee8a';context.fillRect(body.x,body.y,body.width,body.height);context.strokeStyle='#102019';context.strokeRect(body.x,body.y,body.width,body.height);
  if(readings){
    $('#lab-time').textContent=`${state.time.toFixed(2)} seconds`;$('#lab-submerged').textContent=`${(state.submergedFraction*100).toFixed(1)}%`;
    $('#lab-position').textContent=`x ${body.x.toFixed(2)}, y ${body.y.toFixed(2)}`;$('#lab-velocity').textContent=`x ${body.vx.toFixed(2)}, y ${body.vy.toFixed(2)} units/second`;
    canvas.setAttribute('aria-label',`Water test body at x ${body.x.toFixed(1)}, y ${body.y.toFixed(1)}, ${Math.round(state.submergedFraction*100)} percent submerged. Water surface y 3.`);
  }
}
$('#lab-run').addEventListener('click',()=>{running=!running;last=0;$('#lab-run').textContent=running?'Pause simulation':'Run simulation';$('#lab-status').textContent=running?'Simulation running.':'Simulation paused.';});
$('#lab-step').addEventListener('click',()=>{pause();advance(.25);render(true);});$('#lab-reset').addEventListener('click',reset);
for(const control of document.querySelectorAll('fieldset input,fieldset select'))control.addEventListener('change',reset);
$('#lab-scenario').addEventListener('change',()=>{$('#lab-density').value=$('#lab-scenario').value==='sink'?'2':$('#lab-scenario').value==='current'?'1':'0.5';reset();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});window.addEventListener('slimewar:native-pause',pause);window.addEventListener('pagehide',pause);
window.addEventListener('slimewar:native-back',()=>location.assign('./index.html'));
function frame(now){const dt=last?Math.min(.05,(now-last)/1000):0;last=now;if(running&&dt>0)advance(dt);const update=now-readoutAt>=200;if(update)readoutAt=now;render(update);requestAnimationFrame(frame);}
reset();requestAnimationFrame(frame);
export function getWaterLabState(){return structuredClone(state);}
