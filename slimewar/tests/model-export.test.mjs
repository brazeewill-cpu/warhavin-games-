import assert from 'node:assert/strict';
import test from 'node:test';
import { createModelSurface } from '../src/model-renderer.js';
import { TOWER_TYPES } from '../src/engine.js';
import { builder, MODEL_NAMES, modelFor } from '../src/models.js';
import { modelGlb } from '../scripts/export-models.mjs';

const types = Object.keys(MODEL_NAMES);
test('every defense, unit, landmark and terrain mesh is grounded and has finite normals', () => {
  assert.deepEqual(types.slice().sort(), [
    ...Object.keys(TOWER_TYPES), 'home', 'neutral', 'flood', 'soldier', 'slime', 'rock', 'grass', 'water',
  ].sort());
  assert.throws(() => modelGlb('constructor'), RangeError);
  for (const type of types) {
    const model = modelFor(type);
    assert.equal(model.base, 0, type);
    assert.ok(model.radius > 0 && model.height > 0 && model.triangles.length > 0, type);
    for (const { a, b, c, normal, color } of model.triangles) {
      assert.match(color, /^#[a-f0-9]{6}$/i);
      assert.ok(Math.abs(Math.hypot(...normal) - 1) < 1e-6, type);
      const [x, y, z] = b.map((n, i) => n - a[i]), [u, v, w] = c.map((n, i) => n - a[i]);
      const cross = [y * w - z * v, z * u - x * w, x * v - y * u];
      assert.ok(cross.every((n, i) => Math.abs(n / Math.hypot(...cross) - normal[i]) < 1e-6), type);
    }
  }
});

function decode(buffer) {
  assert.equal(buffer.toString('ascii', 0, 4), 'glTF');
  assert.equal(buffer.readUInt32LE(4), 2);
  assert.equal(buffer.readUInt32LE(8), buffer.length);
  const end = 20 + buffer.readUInt32LE(12);
  assert.equal(end % 4, 0);
  assert.equal(buffer.toString('ascii', 16, 20), 'JSON');
  const doc = JSON.parse(buffer.toString('utf8', 20, end));
  assert.equal(buffer.toString('ascii', end + 4, end + 8), 'BIN\0');
  const data = buffer.subarray(end + 8);
  assert.equal(buffer.readUInt32LE(end), data.length);
  assert.equal(data.length % 4, 0);
  return { doc, data };
}

test('GLBs are deterministic, self-contained and have aligned, bounded buffers', () => {
  for (const type of types) {
    const glb = modelGlb(type);
    assert.deepEqual(modelGlb(type), glb);
    const { doc, data } = decode(glb);
    assert.equal(doc.asset.version, '2.0');
    assert.equal(doc.nodes[doc.scenes[doc.scene].nodes[0]].name, MODEL_NAMES[type]);
    assert.equal(doc.buffers.length, 1);
    assert.equal(doc.buffers[0].uri, undefined);
    const bytes = doc.buffers[0].byteLength;
    assert.ok(bytes <= data.length && data.length - bytes < 4);
    for (const view of doc.bufferViews) {
      assert.equal(view.buffer, 0);
      assert.equal((view.byteOffset ?? 0) % 4, 0);
      assert.ok((view.byteOffset ?? 0) + view.byteLength <= bytes);
    }
    const positions = doc.accessors[0];
    assert.equal(positions.min[1], 0);
    assert.equal(positions.max[1], Math.fround(modelFor(type).height));
  }
});

function srgb(value) {
  return Math.round(255 * (value <= .0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - .055));
}

test('indexed triangles preserve game coordinates, winding, shading normals and palette in Y-up space', () => {
  for (const type of types) {
    const { doc, data } = decode(modelGlb(type));
    const triangles = modelFor(type).triangles;
    let total = 0;
    for (const primitive of doc.meshes[0].primitives) {
      const pbr = doc.materials[primitive.material].pbrMetallicRoughness;
      assert.equal(pbr.baseColorFactor[3], 1);
      const color = '#' + Buffer.from(pbr.baseColorFactor.slice(0, 3).map(srgb)).toString('hex');
      const expected = triangles.filter(t => t.color.toLowerCase() === color);
      const indices = doc.accessors[primitive.indices], view = doc.bufferViews[indices.bufferView];
      assert.equal(indices.componentType, 5123);
      assert.equal(indices.count, expected.length * 3);
      assert.ok(indices.count > 0 && indices.byteOffset + indices.count * 2 <= view.byteLength);
      const offset = view.byteOffset + indices.byteOffset;
      let i = 0;
      for (const { a, b, c, normal, normals } of expected) {
        for (const [index, point] of [a, b, c].entries()) {
          const id = data.readUInt16LE(offset + 2 * i++);
          for (const [attribute, vector] of [['POSITION', point], ['NORMAL', normals?.[index] ?? normal]]) {
            const accessor = doc.accessors[primitive.attributes[attribute]];
            assert.equal(accessor.componentType, 5126);
            assert.ok(id < accessor.count);
            const vertices = doc.bufferViews[accessor.bufferView];
            const start = (vertices.byteOffset ?? 0) + (accessor.byteOffset ?? 0) + id * vertices.byteStride;
            const [x, y, z] = vector;
            assert.ok([x, z, -y].every((n, k) => data.readFloatLE(start + 4 * k) === Math.fround(n)), type);
          }
        }
      }
      total += expected.length;
    }
    assert.equal(total, triangles.length);
  }
});

test('gel has continuous outward normals while brass and stone retain hard edges and distinct finishes', () => {
  const gel = modelFor('slime').triangles.filter(t => t.color === '#a7e643');
  assert.ok(gel.length);
  const seen = new Map();
  for (const { a, b, c, normals, normal } of gel) {
    for (const [i, point] of [a, b, c].entries()) {
      const n = normals[i];
      assert.ok(Math.abs(Math.hypot(...n) - 1) < 1e-6);
      assert.ok(n.reduce((sum, value, j) => sum + value * normal[j], 0) > 0);
      if (seen.has(point)) assert.deepEqual(n, seen.get(point));
      seen.set(point, n);
    }
  }
  assert.ok(seen.size < gel.length);
  const finish = (type, color) => decode(modelGlb(type)).doc.materials.find(m => m.name === color).pbrMetallicRoughness;
  const brass = finish('home', '#d89643'), stone = finish('home', '#e8dbb9');
  assert.ok(brass.metallicFactor > stone.metallicFactor);
  assert.ok(finish('slime', '#a7e643').roughnessFactor < stone.roughnessFactor);
  assert.ok(modelFor('home').triangles.every(t => !t.normals));
});

test('shared Flood lighting matches independent normals after orbit and reset', () => {
  const mesh = modelFor('slime');
  const independent = { triangles: mesh.triangles.map(t => ({
    ...t, normals: t.normals?.map(n => [...n]),
  })) };
  let frame;
  const surface = createModelSurface({ width: 128, getContext: () => ({
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: image => { frame = image.data.slice(); },
  }) });
  function render(model, yaw) {
    const instances = [-1, 1].map(x => ({ mesh: model, origin: [x, 0, 0], scale: 1 }));
    surface({ ...mesh, radius: 2, triangles: [], instances }, yaw, .46);
    return frame;
  }
  const front = render(mesh, .2);
  assert.ok(front.some(Boolean));
  assert.deepEqual(front, render(independent, .2));
  const back = render(mesh, 3.4);
  assert.notDeepEqual(front, back);
  assert.deepEqual(back, render(independent, 3.4));
  assert.deepEqual(front, render(mesh, .2));
});

test('recessed barrel is closed with outward rim and inward bore normals', () => {
  const faces = [];
  builder(faces).lathe([0,0,0], [0,0,1], [
    [0,0], [0,1,'base'], [2,1,'outer'], [2,.7,'lip'], [1,.7,'bore'], [1,0,'floor'],
  ], 12);
  const edges = new Map();
  for (const {a,b,c,normal:[x,y,z],color} of faces) {
    if (color === 'outer') assert.ok(x*a[0]+y*a[1] > 0);
    if (color === 'bore') assert.ok(x*a[0]+y*a[1] < 0);
    if (color === 'lip' || color === 'floor') assert.ok(z > .99);
    for (const [p,q] of [[a,b],[b,c],[c,a]]) {
      const key = [p,q].sort().join('|');
      edges.set(key,(edges.get(key) ?? 0)+1);
    }
  }
  assert.equal(faces.length,96);
  for (const count of edges.values()) assert.equal(count,2);
});

test('engineering silhouettes fit one tile and mirrored receivers face outwards', () => {
  for (const type of ['relay','foundry','medic','terraform']) {
    assert.ok(modelFor(type).radius <= 1, type);
  }
  const arc = modelFor('relay').triangles.filter(t => t.color === '#e3ffff');
  for (const side of [-1,1]) {
    const half = arc.filter(t => Math.sign(t.a[0]) === side);
    assert.ok(half.length > 0);
    for (const {a,b,c,normal} of half) {
      // The two broad faces of each receiver must show from front and back.
      if (a[1] === b[1] && b[1] === c[1]) assert.ok(a[1] * normal[1] > 0);
    }
    for (const sign of [-1,1]) assert.ok(half.some(t => sign*t.normal[1] > .99));
  }
});

test('map corners and regional terrain remain deterministic without mutating the battle', async () => {
  const { createLevel } = await import('../src/engine.js');
  const { battlefieldScene, sectorPalette } = await import('../src/diorama.js');
  const state = createLevel(90, 'campaign', 4);
  const before = JSON.stringify(state);
  const sector = battlefieldScene(state, {x:199, y:99});
  assert.equal(sector.col,196);
  assert.equal(sector.row,96);
  assert.deepEqual(sector.triangles,battlefieldScene(state,{x:196,y:96}).triangles);
  assert.notDeepEqual(sectorPalette(state),sectorPalette(createLevel(1,'campaign',4)));
  assert.equal(JSON.stringify(state),before);
});

test('terrain omits buried walls and connects unequal Flood depths with a single step', async () => {
  const { battlefieldScene } = await import('../src/diorama.js');
  const tiles = Array.from({length:49},(_,i)=>({
    x:i%7, y:Math.floor(i/7), terrain:'grass', elevation:0, slime:0, slow:0,
  }));
  const state = {width:7,height:7,tiles,towers:[],soldiers:[],flood:{x:0,y:0,hp:0,depths:{24:25,25:60}}};
  const atEdge = scene=>scene.triangles.filter(t=>[t.a,t.b,t.c].every(([x,y])=>x===1 && Math.abs(y)<=1));
  assert.equal(atEdge(battlefieldScene(state,tiles[24])).length,0);
  tiles[24].slime=tiles[25].slime=1;
  tiles[25].slow=1;
  const scene=battlefieldScene(state,tiles[24]);
  assert.match(scene.description,/2 Flood tiles/);
  const faces=atEdge(scene);
  assert.equal(faces.length,2);
  assert.ok(faces.every(t=>t.normal[0]<-.99));
  assert.deepEqual(new Set(faces.flatMap(t=>[t.a[2],t.b[2],t.c[2]])),new Set([.25,.6]));
  tiles[25].elevation=100;
  const cliff=atEdge(battlefieldScene(state,tiles[24]));
  assert.ok(cliff.some(t=>t.a[2]===0 && t.normal[0]<-.99));
});

test('map GLBs retain camera-independent geometry and share repeated instances', async () => {
  const {sampleSectors}=await import('../scripts/export-maps.mjs');
  const {sectorGlb}=await import('../scripts/export-models.mjs');
  for(const scene of Object.values(sampleSectors())) {
    const {doc,data}=decode(sectorGlb(scene));
    assert.equal(doc.nodes.length,scene.instances.length+1);
    assert.equal(doc.meshes.length,1+new Set(scene.instances.map(i=>i.mesh.type)).size);
    for(const [i,item] of scene.instances.entries()) {
      const node=doc.nodes[i+1], [x,y,z]=item.origin;
      assert.deepEqual(node.translation,[x,z,-y].map(n=>Math.fround(n)||0));
      assert.equal(doc.meshes[node.mesh].name,MODEL_NAMES[item.mesh.type]);
    }
    for(const view of doc.bufferViews) {
      assert.equal((view.byteOffset??0)%4,0);
      assert.ok((view.byteOffset??0)+view.byteLength<=data.length);
    }
    for(const mesh of doc.meshes)for(const p of mesh.primitives) {
      assert.ok(doc.materials[p.material]);
      assert.equal(doc.accessors[p.indices].type,'SCALAR');
      assert.equal(doc.accessors[p.attributes.NORMAL].count,doc.accessors[p.attributes.POSITION].count);
    }
  }
});

test('full relief covers every cell once and merges flat and fully flooded maps', async()=>{
  const {createLevel}=await import('../src/engine.js');
  const {battlefieldOverview,sectorPalette}=await import('../src/diorama.js');
  const s=createLevel(1);
  for(const t of s.tiles)Object.assign(t,{terrain:'grass',slime:0,elevation:0});
  const grass=sectorPalette(s).grass[0];
  const flat=battlefieldOverview(s);
  const tops=flat.triangles.filter(t=>t.color===grass);
  assert.equal(tops.length,2);
  assert.deepEqual(tops[0].a,[-200,-100,0]);
  assert.deepEqual(tops[0].c,[200,100,0]);
  for(const t of s.tiles)t.slime=1;
  for(let i=0;i<s.tiles.length;i++)s.flood.depths[i]=100;
  const snapshot=JSON.stringify(s);
  const wet=battlefieldOverview(s);
  assert.match(wet.description,/20000 Flood tiles/);
  assert.equal(wet.triangles.filter(t=>t.color==='#b9ef37').length,2);
  assert.equal(JSON.stringify(s),snapshot);
});

test('full map exposes both cliff axes toward lower ground and marks edge defenses',async()=>{
  const {createLevel}=await import('../src/engine.js');
  const {battlefieldOverview}=await import('../src/diorama.js');
  const s=createLevel(100);
  for(const t of s.tiles)Object.assign(t,{terrain:'grass',slime:0,elevation:-1000});
  s.tiles[201].elevation=1000;
  s.towers.push({x:199,y:99});
  const scene=battlefieldOverview(s);
  const sides=scene.triangles.filter(t=>t.color==='#557050');
  assert.equal(sides.length,8);
  for(const {a,b,c,normal:[nx,ny]} of sides){
    assert.ok(nx*(a[0]+197)+ny*(a[1]-97)>0);
    assert.deepEqual([...new Set([a[2],b[2],c[2]])].sort((x,y)=>x-y),[-20,20]);
  }
  assert.equal(scene.triangles.filter(t=>t.color==='#15394d').length,2);
});

test('large relief exports preserve vertex references past the reserved 16-bit index',async()=>{
  const {sectorGlb}=await import('../scripts/export-models.mjs');
  const triangles=[];
  for(let x=0;x<21846;x++)triangles.push({a:[x,0,0],b:[x,1,0],c:[x,0,1],normal:[1,0,0],color:'#116633'});
  const {doc,data}=decode(sectorGlb({triangles,instances:[],description:'Large relief'}));
  const indices=doc.accessors[2];
  assert.equal(indices.componentType,5125);
  assert.equal(data.readUInt32LE(doc.bufferViews[1].byteOffset+4*(indices.count-1)),65537);
});

test('relief normals match geometric winding and independent lighting across opposite headings',async()=>{
  const {createLevel}=await import('../src/engine.js');
  const {battlefieldOverview}=await import('../src/diorama.js');
  const state=createLevel(15);
  for(const t of state.tiles){
    t.elevation=10*((t.x%4)-(t.y%3));
    if(t.x%7===0)t.elevation=-1000;
  }
  const scene=battlefieldOverview(state);
  const triangles=[],reference=builder(triangles);
  for(const {a,b,c,color} of scene.triangles)reference.face([a,b,c],color);
  for(let i=0;i<triangles.length;i++){
    const t=triangles[i];
    assert.deepEqual(scene.triangles[i].normal,t.normal);
    // Independent per-vertex normals bypass the flat lighting cache.
    t.normals=[t.normal.slice(),t.normal.slice(),t.normal.slice()];
  }
  let frame;
  const paint=createModelSurface({width:128,getContext:()=>({
    createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
    putImageData:image=>{frame=image.data.slice();},
  })});
  for(const yaw of [.42,3.5,.42]){
    paint(scene,yaw,.8);
    const actual=frame;
    paint({...scene,triangles},yaw,.8);
    assert.ok(actual.some(Boolean));
    assert.deepEqual(actual,frame);
  }
});
