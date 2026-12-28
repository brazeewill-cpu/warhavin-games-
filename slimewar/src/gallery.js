import { battlefieldOverview, battlefieldScene, sectorCenter, sectorPalette } from './diorama.js';
import { MODEL_NAMES, modelFor } from './models.js';
import { createModelSurface } from './model-renderer.js';

// The turntable only draws on input. No animation loop survives a menu change.
export function mountGallery(content, {node, menuButton, isCurrent},battle=null){
  const names=battle?{home:'Home base',flood:'Flood core'}:MODEL_NAMES;
  if(battle?.state.neutral)names.neutral='Capture flag';
  if(battle){names.map='Map position';names.full='Full map';}
  const types=Object.keys(names);
  const gallery=node('div',undefined,{class:'model-gallery'});
  const select=node('select',undefined,{'aria-label':battle?'Battlefield sector':'3D model'});
  for(const type of types)select.append(node('option',names[type],{value:type}));
  const stage=node('div',undefined,{class:'model-stage'});
  const canvas=node('canvas',undefined,{width:480,height:480,id:'model-turntable',tabindex:0,role:'img','aria-describedby':'orbit-help'});
  const info=node('output',undefined,{'aria-live':'polite'});
  const draw=createModelSurface(canvas);
  let scene=null,locator=null,overview=null;
  let yaw=.42,pitch=.53,pointer=null,scheduled=null,pending=null;
  function schedule(){
    if(scheduled===null)scheduled=requestAnimationFrame(render);
  }
  function visit(position){
    if(!isCurrent())return;
    if(select.value!=='map'){
      select.value='map';
      canvas.setAttribute('aria-label','Map position in 3D');
    }
    if(!pending && scene.col===position.x && scene.row===position.y)return;
    pending=position;
    schedule();
  }
  function render(){
    scheduled=null;
    if(!isCurrent())return;
    if(pending){
      if(scene.col!==pending.x || scene.row!==pending.y){
        scene=battlefieldScene(battle.state,pending);
        info.textContent=scene.description;
        locator.update(scene);
      }
      pending=null;
    }
    draw(scene??select.value,yaw,pitch);
  }
  function rotate(dx,dy){
    yaw=(yaw+dx)%(2*Math.PI);
    pitch=Math.max(battle ? .18 : -1.46,Math.min(1.46,pitch+dy));
    schedule();
  }
  function reset(keepPosition=false){
    if(scheduled!==null)cancelAnimationFrame(scheduled);
    pointer=null;
    const type=select.value;
    yaw=type==='full' ? .14 : .42;
    pitch=type==='full' ? 1.05 : battle ? .72 : .53;
    if(keepPosition){render();return;}
    pending=null;
    canvas.setAttribute('aria-label',names[type]+' in 3D');
    if(battle){
      const point=type==='map'?battle.map:type==='home'?battle.state.core:battle.state[type];
      if(type==='full'){
        overview??=battlefieldOverview(battle.state);
        scene=overview;
      }else scene=battlefieldScene(battle.state,point);
      locator.update(scene);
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
    menuButton('Up',()=>rotate(0,.25)),menuButton('Down',()=>rotate(0,-.25)),menuButton('Reset',()=>reset(true)));
  gallery.append(picker,stage,controls,node('p','Drag or use the arrow keys to rotate and tilt.',{id:'orbit-help'}));
  if(battle){
    locator=mapLocator(battle.state,node,menuButton,visit);
    gallery.append(locator.panel);
  }
  content.append(gallery);reset();
}

// The locator owns a snapshot of the paused map. Moving its frame never
// moves the live camera or queues a gameplay command.
function mapLocator(state,node,menuButton,onVisit){
  const {width,height}=state;
  const panel=node('div',undefined,{class:'sector-locator'});
  const caption=node('p','Tap the map or use its arrow keys to explore. Shift moves seven tiles. Select Full map for the overview. Teal marks home, gold the flag and red the Flood core.',{id:'sector-help'});
  const map=node('canvas',undefined,{width:width*3,height:height*3,tabindex:0,
    role:'application','aria-label':'Battlefield locator','aria-describedby':'sector-help'});
  const ctx=map.getContext('2d'), colors=sectorPalette(state);
  for(const t of state.tiles){
    ctx.fillStyle=t.slime>0 ? (t.slow>0?'#88eafa':'#b9ef37') :
      t.terrain==='grass'?colors.grass[(t.x+t.y)%5]:colors[t.terrain];
    ctx.fillRect(t.x*3,t.y*3,3,3);
  }
  ctx.fillStyle='#11394b';
  for(const t of state.towers)ctx.fillRect(t.x*3,t.y*3,3,3);
  for(const [target,color] of [[state.core,'#005e58'],[state.neutral,'#ffb42a'],[state.flood,'#8b224a']]){
    if(!target || target.hp===0)continue;
    ctx.fillStyle='#ffffff';
    ctx.fillRect(target.x*3-3,target.y*3-3,9,9);
    ctx.fillStyle=color;
    ctx.fillRect(target.x*3-2,target.y*3-2,7,7);
  }
  const background=ctx.getImageData(0,0,map.width,map.height);
  let col,row;
  function visit(x,y){
    const position=sectorCenter(state,x,y);
    col=position.x;row=position.y;
    onVisit(position);
  }
  function update(scene){
    ctx.putImageData(background,0,0);
    if(scene.col===undefined){
      col=Math.floor(width/2);row=Math.floor(height/2);
      map.setAttribute('aria-label','Battlefield locator, full map. Arrows inspect from center.');
      return;
    }
    ({col,row}=scene);
    ctx.setLineDash([]);
    ctx.lineWidth=5;ctx.strokeStyle='#11394b';ctx.strokeRect((col-3)*3,(row-3)*3,21,21);
    ctx.lineWidth=2;ctx.strokeStyle='#ffffff';ctx.strokeRect((col-3)*3,(row-3)*3,21,21);
    map.setAttribute('aria-label','Battlefield locator, column '+(col+1)+', row '+(row+1));
  }
  map.addEventListener('click',event=>{
    const bounds=map.getBoundingClientRect();
    if(bounds.width && bounds.height)visit(Math.floor((event.clientX-bounds.left)*width/bounds.width),
      Math.floor((event.clientY-bounds.top)*height/bounds.height));
  });
  const directions=[['West',-1,0,'ArrowLeft'],['North',0,-1,'ArrowUp'],['South',0,1,'ArrowDown'],['East',1,0,'ArrowRight']];
  map.addEventListener('keydown',event=>{
    const dir=directions.find(d=>d[3]===event.key);
    if(!dir)return;
    event.preventDefault();
    const step=event.shiftKey?7:1;
    visit(col+dir[1]*step,row+dir[2]*step);
  });
  const moves=node('div',undefined,{class:'model-controls'});
  for(const [label,dx,dy] of directions)moves.append(menuButton(label,()=>visit(col+dx*7,row+dy*7)));
  panel.append(map,moves,caption);
  return {panel,update};
}
