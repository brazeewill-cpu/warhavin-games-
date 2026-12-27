import { battlefieldScene } from './diorama.js';
import { MODEL_NAMES, modelFor } from './models.js';
import { createModelSurface } from './model-renderer.js';

// The turntable only draws on input. No animation loop survives a menu change.
export function mountGallery(content, {node, menuButton, isCurrent},battle=null){
  const names=battle?{home:'Home base',flood:'Flood core'}:MODEL_NAMES;
  if(battle?.state.neutral)names.neutral='Capture flag';
  if(battle)names.map='Map position';
  const types=Object.keys(names);
  const gallery=node('div',undefined,{class:'model-gallery'});
  const select=node('select',undefined,{'aria-label':battle?'Battlefield sector':'3D model'});
  for(const type of types)select.append(node('option',names[type],{value:type}));
  const stage=node('div',undefined,{class:'model-stage'});
  const canvas=node('canvas',undefined,{width:480,height:480,id:'model-turntable',tabindex:0,role:'img','aria-describedby':'orbit-help'});
  const info=node('output',undefined,{'aria-live':'polite'});
  const draw=createModelSurface(canvas);
  let scene=null;
  let yaw=.42,pitch=.53,pointer=null,scheduled=false;
  function render(){
    scheduled=false;
    if(!isCurrent())return;
    draw(scene??select.value,yaw,pitch);
  }
  function rotate(dx,dy){
    yaw=(yaw+dx)%(2*Math.PI);
    pitch=Math.max(battle ? .18 : -1.46,Math.min(1.46,pitch+dy));
    if(!scheduled){scheduled=true;requestAnimationFrame(render);}
  }
  function reset(){
    pointer=null;yaw=.42;pitch=battle ? .72 : .53;
    const type=select.value;
    canvas.setAttribute('aria-label',names[type]+' in 3D');
    if(battle){
      const point=type==='map'?battle.map:type==='home'?battle.state.core:battle.state[type];
      scene=battlefieldScene(battle.state,point);
    }
    info.textContent=scene?.description??String(select.selectedIndex+1).padStart(2,'0')+' / '+types.length+' · '+modelFor(type).triangles.length+' triangles';
    render();
  }
  function step(direction){
    select.selectedIndex=(types.length+select.selectedIndex+direction)%types.length;
    reset();
  }
  select.addEventListener('change',()=>{if(isCurrent())reset();});
  canvas.addEventListener('pointerdown',event=>{
    if(!isCurrent()||pointer||!event.isPrimary||event.button!==0)return;
    canvas.setPointerCapture(event.pointerId);
    pointer=event;
  });
  canvas.addEventListener('pointermove',event=>{
    if(!isCurrent()||pointer?.pointerId!==event.pointerId)return;
    rotate((event.clientX-pointer.clientX)*.015,(event.clientY-pointer.clientY)*.012);
    pointer=event;
  });
  for(const name of ['pointercancel','pointerup','lostpointercapture'])canvas.addEventListener(name,event=>{
    if(pointer?.pointerId===event.pointerId)pointer=null;
  });
  canvas.addEventListener('keydown',event=>{
    if(!isCurrent())return;
    const actions=new Map([['ArrowLeft',[-.25,0]],['ArrowRight',[.25,0]],['ArrowUp',[0,.2]],['ArrowDown',[0,-.2]]]);
    if(!actions.has(event.key))return;
    event.preventDefault();rotate(...actions.get(event.key));
  });
  const picker=node('div',undefined,{class:'model-picker'});
  picker.append(menuButton('Previous',()=>step(-1)),select,menuButton('Next',()=>step(1)));
  stage.append(canvas,info);
  const controls=node('div',undefined,{class:'model-controls'});
  controls.append(menuButton('Left',()=>rotate(-.45,0)),menuButton('Right',()=>rotate(.45,0)),
    menuButton('Up',()=>rotate(0,.25)),menuButton('Down',()=>rotate(0,-.25)),menuButton('Reset',reset));
  gallery.append(picker,stage,controls,node('p','Drag or use the arrow keys to rotate and tilt.',{id:'orbit-help'}));
  content.append(gallery);reset();
}
