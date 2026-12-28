// Export the live meshes as independent, self-contained glTF 2.0 binaries.
import { lstat, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { MODEL_NAMES, modelFor, materialFor } from '../src/models.js';

const yUp = ([x, y, z]) => [x, z, -y].map(Math.fround);
const stride = 24; // Interleaved position and shading normal, six Float32 values.

function material(color) {
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error('Expected an sRGB model color');
  const linear = [1, 3, 5].map(offset => {
    const v = parseInt(color.slice(offset, offset + 2), 16) / 255;
    return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  });
  return { name: color, pbrMetallicRoughness: {
    baseColorFactor: [...linear, 1], ...materialFor(color),
  } };
}

function chunk(tag, data, padding = 0) {
  const length = Math.ceil(data.length / 4) * 4;
  const out = Buffer.alloc(8 + length, padding);
  out.writeUInt32LE(length);
  out.write(tag, 4, 4, 'ascii');
  data.copy(out, 8);
  return out;
}

export function modelGlb(type) {
  const {json,data} = meshData(modelFor(type).triangles, MODEL_NAMES[type]);
  return encodeGlb(json,data);
}

function meshData(triangles,name) {
  const groups = new Map(), ids = new Map(), vertices = [];
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const { a, b, c, normal, normals, color } of triangles) {
    if (!groups.has(color)) groups.set(color, []);
    for (const [index, point] of [a, b, c].entries()) {
      const n = yUp(normals?.[index] ?? normal);
      if (!(Math.abs(Math.hypot(...n) - 1) < 1e-5)) throw new Error('Invalid shading normal');
      const vertex = [...yUp(point), ...n], key = vertex.join(',');
      if (!ids.has(key)) {
        if (!vertex.every(Number.isFinite)) throw new Error('Invalid vertex');
        ids.set(key, vertices.length);
        vertices.push(vertex);
        for (let i = 0; i < 3; i++) {
          min[i] = Math.min(min[i], vertex[i]);
          max[i] = Math.max(max[i], vertex[i]);
        }
      }
      groups.get(color).push(ids.get(key));
    }
  }
  const count = vertices.length;
  // glTF reserves index 65535 for primitive restart.
  if (!count) throw new Error('Empty mesh');
  const indexWidth=count>65535 ? 4 : 2;
  const vertexBytes = count * stride, indexBytes = triangles.length * 3 * indexWidth;
  const data = Buffer.alloc(vertexBytes + indexBytes);
  let offset = 0;
  for (const vertex of vertices) for (const value of vertex) offset = data.writeFloatLE(value, offset);
  const accessors = [
    { bufferView: 0, componentType: 5126, count, type: 'VEC3', min, max },
    { bufferView: 0, byteOffset: 12, componentType: 5126, count, type: 'VEC3' },
  ];
  const materials = [], primitives = [];
  for (const [color, indices] of groups) {
    primitives.push({ attributes: { POSITION: 0, NORMAL: 1 }, indices: accessors.length, material: materials.length });
    materials.push(material(color));
    accessors.push({ bufferView: 1, byteOffset: offset - vertexBytes, componentType: indexWidth===4 ? 5125 : 5123,
      count: indices.length, type: 'SCALAR' });
    for (const id of indices) offset = data.writeUIntLE(id, offset, indexWidth);
  }
  const json = {
    asset: { version: '2.0', generator: 'Slimewar' },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name, mesh: 0 }], meshes: [{ name, primitives }],
    materials, accessors, buffers: [{ byteLength: data.length }],
    bufferViews: [
      { buffer: 0, byteLength: vertexBytes, byteStride: stride, target: 34962 },
      { buffer: 0, byteOffset: vertexBytes, byteLength: indexBytes, target: 34963 },
    ],
  };
  return {json,data};
}

// Preserve the cutaway as an editable mesh and share one mesh per
// instance type. Each block retains its own local index space.
export function sectorGlb(scene) {
  const {json,data}=meshData(scene.triangles,scene.description);
  const chunks=[data], meshes=new Map();
  let offset=data.length;
  for(const {mesh,origin,scale} of scene.instances) {
    if(!meshes.has(mesh.type)) {
      const part=meshData(mesh.triangles,MODEL_NAMES[mesh.type]);
      const padding=(4-offset%4)%4;
      chunks.push(Buffer.alloc(padding),part.data);
      offset+=padding;
      const viewBase=json.bufferViews.length, attrBase=json.accessors.length;
      const materialBase=json.materials.length;
      for(const view of part.json.bufferViews)
        json.bufferViews.push({...view,byteOffset:offset+(view.byteOffset??0)});
      for(const accessor of part.json.accessors)
        json.accessors.push({...accessor,bufferView:accessor.bufferView+viewBase});
      json.materials.push(...part.json.materials);
      const [model]=part.json.meshes;
      for(const p of model.primitives) {
        p.attributes.POSITION+=attrBase;
        p.attributes.NORMAL+=attrBase;
        p.indices+=attrBase;
        p.material+=materialBase;
      }
      meshes.set(mesh.type,json.meshes.length);
      json.meshes.push(model);
      offset+=part.data.length;
    }
    json.scenes[0].nodes.push(json.nodes.length);
    json.nodes.push({name:MODEL_NAMES[mesh.type],mesh:meshes.get(mesh.type),
      translation:yUp(origin),scale:[scale,scale,scale]});
  }
  json.buffers[0].byteLength=offset;
  return encodeGlb(json,Buffer.concat(chunks));
}

function encodeGlb(json,data) {
  const header = Buffer.alloc(12), description = chunk('JSON', Buffer.from(JSON.stringify(json)), 32);
  const binary = chunk('BIN\0', data);
  header.write('glTF');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + description.length + binary.length, 8);
  return Buffer.concat([header, description, binary]);
}

if (import.meta.main) {
  const release = path.resolve(import.meta.dirname, '../release');
  const output = path.join(release, 'models');
  for (const dir of [release, output]) {
    await mkdir(dir, { recursive: true });
    if (!(await lstat(dir)).isDirectory()) throw new Error('Expected a regular output directory');
  }
  const stage = await mkdtemp(path.join(output, '.export-'));
  const types = Object.keys(MODEL_NAMES);
  let bytes = 0;
  try {
    for (const type of types) {
      if (!/^[a-z0-9-]+$/.test(type)) throw new Error('Invalid model name');
      const glb = modelGlb(type);
      await writeFile(path.join(stage, type + '.glb'), glb);
      bytes += glb.length;
    }
    for (const type of types) await rename(path.join(stage, type + '.glb'), path.join(output, type + '.glb'));
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
  console.log(`Exported ${types.length} models, ${bytes} bytes in release/models.`);
}
