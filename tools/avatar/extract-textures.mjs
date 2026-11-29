// usage: node glbinfo.mjs <file.glb> [dumpDir]
import fs from 'node:fs'; import path from 'node:path';
const [file, dump] = process.argv.slice(2);
const b = fs.readFileSync(file); const jl = b.readUInt32LE(12); const j = JSON.parse(b.subarray(20, 20 + jl).toString()); const bin = b.subarray(20 + jl + 8);
console.log('size MB', (b.length / 1048576).toFixed(2), '| extensions', j.extensionsUsed ?? [], '| nodes', j.nodes.length, 'skins', j.skins?.length, 'joints', j.skins?.[0]?.joints.length);
let total = 0;
for (const m of j.meshes) { let tris = 0; for (const p of m.primitives) tris += j.accessors[p.indices].count / 3; total += tris; console.log(`mesh ${m.name}: tris ${tris} prims ${m.primitives.length} morphs ${m.primitives[0].targets?.length ?? 0} mat ${m.primitives.map(p => j.materials[p.material]?.name)}`); }
console.log('total tris', total);
for (const m of j.materials) console.log('mat', m.name, JSON.stringify({ alphaMode: m.alphaMode, cutoff: m.alphaCutoff, ds: m.doubleSided, base: m.pbrMetallicRoughness?.baseColorFactor, rough: m.pbrMetallicRoughness?.roughnessFactor, tex: m.pbrMetallicRoughness?.baseColorTexture?.index, mr: m.pbrMetallicRoughness?.metallicRoughnessTexture?.index, n: m.normalTexture?.index, ext: Object.keys(m.extensions ?? {}) }));
(j.images ?? []).forEach((im, i) => { const v = j.bufferViews[im.bufferView]; const data = bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength); console.log('image', i, im.name, im.mimeType, (v.byteLength / 1024).toFixed(0) + ' KB'); if (dump) fs.writeFileSync(path.join(dump, `${i}-${(im.name ?? 'img').replace(/[^\w.-]/g, '_')}.${im.mimeType.split('/')[1]}`), data); });
const names = j.meshes[0].extras?.targetNames; if (names) console.log('targetNames on mesh0:', names.length);
