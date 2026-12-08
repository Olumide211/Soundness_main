import fs from 'node:fs';
for (const f of process.argv.slice(2)) {
  const b = fs.readFileSync(f); const len = b.readUInt32LE(12); const j = JSON.parse(b.slice(20, 20 + len).toString());
  console.log('==', f);
  console.log(' meshes:', j.meshes.map(m => m.name + '[' + m.primitives.map(p => (j.materials[p.material]||{}).name).join(',') + ']').join(' | '));
  console.log(' nodes:', j.nodes.length, j.nodes.filter(n=>n.mesh!==undefined).map(n => n.name + (n.scale?' s'+n.scale.map(v=>v.toFixed(2)):'') + (n.translation?' t'+n.translation.map(v=>v.toFixed(2)):'')).slice(0,20).join(' ; '));
  if (j.animations) console.log(' anims:', j.animations.map(a => a.name).join(', '));
  if (j.skins) console.log(' skins:', j.skins.length, 'joints', j.skins[0].joints.length);
  console.log(' materials:', j.materials.map(m=>m.name + (m.alphaMode?'('+m.alphaMode+')':'') + (m.extensions?Object.keys(m.extensions).join('+'):'')).join(', '));
  console.log(' images:', (j.images||[]).length, (j.images||[]).map(i=>i.name||i.mimeType).slice(0,6).join(','));
}
