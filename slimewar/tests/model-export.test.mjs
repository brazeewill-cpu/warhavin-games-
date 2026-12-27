import assert from 'node:assert/strict';
import test from 'node:test';
import { TOWER_TYPES } from '../src/engine.js';
import { MODEL_NAMES, modelFor } from '../src/models.js';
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

test('indexed triangles preserve game coordinates, winding, flat normals and palette in Y-up space', () => {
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
      for (const { a, b, c, normal } of expected) {
        for (const point of [a, b, c]) {
          const id = data.readUInt16LE(offset + 2 * i++);
          for (const [attribute, vector] of [['POSITION', point], ['NORMAL', normal]]) {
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
