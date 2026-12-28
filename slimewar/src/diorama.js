import { builder, modelFor } from './models.js';
import { getFloodDepth } from './flood.js';
import { shotPosition, TILE_METRES } from './physics.js';
import { CAMPAIGN_REGIONS } from './campaign.js';

const meadow = ['#80b85f','#85bc64','#78b264','#8cbe61','#80b86a'];
// Carry the campaign palette into the cutaway with stronger saturation.
const palettes = new Map(CAMPAIGN_REGIONS.map(({id,colors},index)=>{
  const shade=(rgb,delta)=>'#'+rgb.map((value,i)=>
    Math.max(0,Math.min(255,value+delta[i])).toString(16).padStart(2,'0')).join('');
  return [id,{
    grass:index ? [-7,0,6,-3,3].map(n=>shade(colors.grass,[n-30,n-13,n-40])) : meadow,
    rock:shade(colors.rock,[12,12,8]), water:shade(colors.water,[-42,6,14]),
  }];
}));
export function sectorPalette(state){
  return palettes.get(state.mission?.regionId) ?? palettes.get('first-meadow');
}
const corners = [[-1,-1],[1,-1],[1,1],[-1,1]];
const edges = [[0,1],[1,0],[0,-1],[-1,0]];

// Only draw exposed cliff faces. Adjacent cells share exact boundaries,
// including the cut through a terrace made by Terrain works.
function tileSurface(m, tile, x, y, z, floor, neighbors, variant, occupied, palette) {
  const water = tile.terrain === 'water', stone = tile.terrain === 'rock';
  const color = water ? palette.water : stone ? palette.rock : palette.grass[variant % 5];
  const rim = corners.map(([u,v]) => [x+u,y+v,z]);
  for (let i=0; i<4; i++) {
    const a=rim[i], b=rim[(i+1)%4], neighbor=neighbors[i];
    const bottom=neighbor ? neighbor.elevation*.01 : floor;
    let top=z;
    for (const [height,shade] of [[z-.13,color],[z-.23,stone?'#566972':'#597044'],
      [z-.54,variant%2?'#b18355':'#b78959'],[z-.64,'#d4a568'],[bottom,'#78593f']]) {
      if (top<=bottom) break;
      const h=Math.max(height,bottom);
      m.face([[a[0],a[1],h],[b[0],b[1],h],[b[0],b[1],top],[a[0],a[1],top]],shade);
      top=h;
    }
  }
  m.face(rim,color);
  if (occupied || tile.slime>0) return;
  if (water) {
    // Border only the exposed bank, leaving neighboring water continuous.
    for (let i=0;i<4;i++) {
      const n=neighbors[i];
      if (!n || (n.terrain==='water' && n.elevation===tile.elevation)) continue;
      const [dx,dy]=edges[i];
      const bank=(t,d)=>[x+dx*d+dy*t,y-dy*d+dx*t,z+.012];
      m.face([bank(-1,1),bank(1,1),bank(.86,.86),bank(-.86,.86)],'#89e0ce');
      m.face([bank(-.86,.86),bank(.86,.86),bank(.73,.73),bank(-.73,.73)],'#54c5c9');
    }
    for (const sign of [-1,1]) {
      const u=x+sign*.36, v=y+sign*(.18+.04*(variant%6));
      m.face([[u-.28,v,z+.022],[u,v-.035,z+.022],[u+.3,v,z+.022],[u,v+.035,z+.022]],'#bcfbec');
    }
    return;
  }
  // Asymmetric patches, stones and tufts are anchored in map coordinates.
  const u=x+((variant*7)%11-5)*.12, v=y+((variant*3)%13-6)*.09;
  const patch=[[.37,0],[.14,.23],[-.31,.18],[-.39,-.04],[-.1,-.21],[.29,-.15]];
  m.face(patch.map(([a,b])=>[u+a,v+b,z+.005]),stone?'#697d75':'#6ca559');
  if (stone || variant%5===0) {
    m.post(u,v,z,z+.105,.17,.114,stone?'#b2bbb2':'#a1ab85',5);
    m.post(u+.212,v-.09,z,z+.067,.097,.06,'#c3c69e',5);
  } else {
    for (const side of [-1,0,1]) {
      const a=u+side*.096, tip=[a+side*.096,v+.05,z+(side ? .226 : .36)];
      const blade=[[a-.06,v,z],[a+.04,v-.057,z],[a+.06,v+.054,z]];
      for(let k=0;k<3;k++)m.face([blade[k],blade[(k+1)%3],tip],['#4a8743','#b5d855','#75ad3a'][k]);
    }
  }
}

// Round exposed corners, join wet neighbors and taper the outer lip.
// The film stays inside the occupied cells even across elevation changes.
function floodSurface(m,tile,x,y,z,depth,neighbors,variant,surface) {
  const cold=tile.slow>0;
  const linked=neighbors.map(n=>n?.slime>0 && n.elevation===tile.elevation);
  // Shared corners use a single exact grid vertex, even at T-junctions.
  // A dry corner instead gets a pair of points to round off the bank.
  const outline=[];
  for(let i=0;i<4;i++){
    const [u,v]=corners[i];
    if(linked[(i+3)%4] || linked[i]) outline.push([u,v,i]);
    else if(i%2) outline.push([u*.68,v,null],[u,v*.68,i]);
    else outline.push([u,v*.68,null],[u*.68,v,i]);
  }
  const ring=(h,inset)=>outline.map(([u,v])=>{
    const factor=Math.abs(u*v)===1 ? 1 : 1-inset;
    return [x+u*factor,y+v*factor,z+h];
  });
  const foot=ring(0,0), lip=ring(depth*.66,0), top=ring(depth,.13);
  const wall=cold?'#42a9ca':'#4c8c42';
  for(let i=0;i<outline.length;i++) {
    const j=(i+1)%outline.length, edge=outline[i][2];
    if (edge!==null && linked[edge]) {
      const h=surface(neighbors[edge]);
      if (h<depth) m.face([[foot[i][0],foot[i][1],z+h],[foot[j][0],foot[j][1],z+h],top[j],top[i]],wall);
      continue;
    }
    m.face([foot[i],foot[j],lip[j],lip[i]],wall);
    m.face([lip[i],lip[j],top[j],top[i]],cold?'#b9ffff':'#c5ec57');
  }
  m.face(top,cold?'#7dd7e0':variant%2?'#90cc36':'#88c835');
  if (variant%2) {
    m.ball([x-.46,y+.29,z+depth],[.146,.129,.087],cold?'#bcfbff':'#c4f65c',6,3);
    m.ball([x-.2,y+.44,z+depth],[.064,.064,.054],'#edffae',5,3);
  }
}

// Clamp each input before applying the next, even between rendered frames.
export function sectorCenter(state,x,y){
  return {x:Math.min(state.width-4,Math.max(3,Math.round(x))),
    y:Math.min(state.height-4,Math.max(3,Math.round(y)))};
}

// A seven-tile cutaway limits the cost of orbiting even on a full 20,000-tile
// battlefield. Terrain and actors are read from the paused simulation.
export function battlefieldScene(state, focus){
  const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
  const surface=t=>clamp(getFloodDepth(state,t)*.01,.04,.85);
  const {x:col,y:row}=sectorCenter(state,focus.x,focus.y);
  const inside=p=>p&&Math.abs(p.x-col)<=3.5&&Math.abs(p.y-row)<=3.5;
  const tileAt=p=>state.tiles[Math.round(p.y)*state.width+Math.round(p.x)];
  const level=tile=>tile.elevation*.01;
  const triangles=[],instances=[],ground=builder(triangles);
  const local=p=>[(p.x-col)*TILE_METRES,(row-p.y)*TILE_METRES];
  const units=new Map();
  let low=Infinity,high=-Infinity,wet=0;
  const key=p=>p.y*state.width+p.x;
  function instance(type,p,z,scale){
    const mesh=modelFor(type);
    instances.push({mesh,origin:[...local(p),z],scale});
    high=Math.max(high,z+mesh.height*scale);
  }
  for(const t of state.towers)if(inside(t))units.set(key(t),t.type);
  for(const [type,p] of [['home',state.core],['neutral',state.neutral],['flood',state.flood]]){
    if(inside(p)&&p.hp!==0)units.set(key(p),type);
  }
  const palette=sectorPalette(state);
  const cells=[];
  for(let y=row-3;y<=row+3;y++)for(let x=col-3;x<=col+3;x++){
    const tile=state.tiles[y*state.width+x];
    low=Math.min(low,level(tile));cells.push(tile);
  }
  const base=low-1.3;
  ground.box([0,0,base+.11],[14.08,14.08,.22],'#1c3944');
  ground.box([0,0,base+.26],[14,14,.08],'#ce944e');
  for(const tile of cells){
    const [x,y]=local(tile),z=level(tile);
    high=Math.max(high,z+.36);
    const variant=(tile.x*179+tile.y*457+tile.x*tile.y*13)%31;
    const type=units.get(key(tile));
    const neighbors=edges.map(([dx,dy])=>{
      const nx=tile.x+dx,ny=tile.y+dy;
      return Math.abs(nx-col)<=3 && Math.abs(ny-row)<=3 ? state.tiles[ny*state.width+nx] : null;
    });
    tileSurface(ground,tile,x,y,z,base+.3,neighbors,variant,type,palette);
    if(tile.slime>0){
      wet++;
      // A shallow visible film for nearly dry cells and a display cap
      // keep the source and defenses readable even at extreme depths.
      const liquid=surface(tile);
      floodSurface(ground,tile,x,y,z,liquid,neighbors,variant,surface);
      high=Math.max(high,z+liquid+.087);
      if(!type&&variant%3===0)instance('slime',tile,z+liquid,.7);
    }
    if(type){
      const lift=type==='flood'?surface(tile):.01;
      ground.post(x,y,z+lift,z+lift+.028,.99,.97,type==='flood'?'#548936':'#486249',12);
      instance(type,tile,z+lift+.028,1);
    }else if(!tile.slime){
      if(tile.terrain==='rock')instance('rock',tile,z,.9);
      else if(tile.terrain==='water'&&variant%3===0)instance('water',tile,z,.86);
      else if(tile.terrain==='grass'&&variant%4===0)instance('grass',tile,z,.54);
    }
  }
  const positions=new Set();
  for(const s of state.soldiers){
    if(!s.alive||!inside(s))continue;
    const tile=tileAt(s);
    // Co-located guards share one miniature, as they do on the map.
    if(!tile||positions.has(key(tile)))continue;
    positions.add(key(tile));instance('soldier',s,level(tile),.64);
  }
  for(const shot of state.physics?.shots||[]){
    const p=shotPosition(shot);
    if(!inside(p))continue;
    ground.ball([...local(p),p.z],[.15,.15,.15],'#ffb232',6,4);
    high=Math.max(high,p.z+.15);
  }
  return {col,row,base,height:high,radius:10.5,triangles,instances,
    description:`Columns ${col-2}–${col+4} · Rows ${row-2}–${row+4} · ${wet} Flood tiles`};
}

// Strategic relief uses one surface per tile, without instantiating props.
// Merge equal runs on all three axes so a flat expanse costs one top quad.
export function battlefieldOverview(state) {
  const {width:w,height:h,tiles}=state, palette=sectorPalette(state);
  const triangles=[], mesh=builder(triangles), unit=TILE_METRES;
  const heights=new Float32Array(tiles.length), colors=new Array(tiles.length);
  let low=Infinity,high=-Infinity,wet=0;
  for(let i=0;i<tiles.length;i++){
    const t=tiles[i], flooded=t.slime>0;
    if(flooded)wet++;
    const lift=flooded ? Math.min(4,1+Math.floor(getFloodDepth(state,t)/100)) :
      t.terrain==='rock'?1.5:t.terrain==='water'?-.5:0;
    // Magnify relief at map scale and quantize liquid into readable bands.
    const z=heights[i]=t.elevation*.02+lift;
    low=Math.min(low,z);high=Math.max(high,z);
    colors[i]=flooded ? (t.slow>0?'#88eafa':'#b9ef37') :
      t.terrain==='grass'?palette.grass[0]:palette[t.terrain];
  }
  for(const t of state.towers)colors[t.y*w+t.x]='#15394d';
  const left=-w*unit/2, north=h*unit/2, floor=low-5;
  // These quads are axis aligned by construction. Reuse their five
  // directions instead of normalizing two cross products per rectangle.
  // Preserve the first north-facing triangle's signed zero for GLB parity.
  const up=[0,0,1],south=[0,-1,0],northA=[-0,1,0],northB=[0,1,0];
  const east=[1,0,0],west=[-1,0,0];
  function quad(a,b,c,d,color,normal){
    triangles.push({a,b,c,normal,color},{a,b:c,c:d,normal:normal===northA?northB:normal,color});
  }
  const used=new Uint8Array(tiles.length);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x;
    if(used[i])continue;
    const z=heights[i], color=colors[i];
    const matching=k=>!used[k] && heights[k]===z && colors[k]===color;
    let end=x+1, bottom=y+1;
    while(end<w && matching(y*w+end))end++;
    rows:while(bottom<h){
      for(let u=x;u<end;u++)if(!matching(bottom*w+u))break rows;
      bottom++;
    }
    for(let v=y;v<bottom;v++)used.fill(1,v*w+x,v*w+end);
    const a=left+x*unit,b=left+end*unit,c=north-y*unit,d=north-bottom*unit;
    quad([a,d,z],[b,d,z],[b,c,z],[a,c,z],color,up);
  }
  // Visit each grid boundary once. Winding faces the lower neighbor.
  for(const horizontal of [true,false]){
    const lines=horizontal?h:w, length=horizontal?w:h;
    const stride=horizontal?w:1, step=horizontal?1:w;
    for(let line=0;line<=lines;line++){
      for(let start=0;start<length;){
        const index=line*stride+start*step;
        const before=line?heights[index-stride]:floor;
        const after=line<lines?heights[index]:floor;
        if(before===after){start++;continue;}
        let end=start+1;
        for(;end<length;end++){
          const k=line*stride+end*step;
          if((line && heights[k-stride]!==before)||(line<lines && heights[k]!==after))break;
        }
        const point=(p,z)=>[left+unit*(horizontal?p:line),north-unit*(horizontal?line:p),z];
        const color=line===0||line===lines?'#865839':'#557050';
        if(horizontal)quad(point(start,after),point(end,after),point(end,before),point(start,before),
          color,before>after?south:northA);
        else quad(point(start,before),point(end,before),point(end,after),point(start,after),
          color,before>after?east:west);
        start=end;
      }
    }
  }
  const base=floor-2;
  mesh.box([0,0,floor-1],[w*unit+1,h*unit+1,2],'#193b4a');
  // Tall survey pins keep all objectives visible above raised terrain.
  const cap=high+20;
  for(const [p,color] of [[state.core,'#009ea3'],[state.neutral,'#ffaa1c'],[state.flood,'#ce2356']]){
    if(!p||p.hp===0)continue;
    const x=left+(p.x+.5)*unit,y=north-(p.y+.5)*unit;
    mesh.post(x,y,heights[p.y*w+p.x],cap-8,1,1.3,'#203b4b',6);
    mesh.post(x,y,cap-8,cap-3,1.3,5,color,8);
    mesh.post(x,y,cap-3,cap-2,5,5,'#ffffff',8);
    mesh.post(x,y,cap-2,cap,5,3,color,8);
  }
  return {base,height:cap,radius:Math.hypot(left,north)+6,triangles,instances:[],
    description:`Full map · ${w} × ${h} · ${wet} Flood tiles · ${state.towers.length} defenses`};
}
