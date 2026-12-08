// Concatenates src/*.js parts into the single-file no-reflection.html (inline module script).
import fs from 'node:fs';
const parts = fs.readdirSync('src').filter(f => /^\d\d_.*\.js$/.test(f)).sort();
let out = fs.readFileSync('src/head.html', 'utf8');
// timeline.mjs is the single shared source (also imported by the node audio/render tools); inline it as a namespace
const tl = fs.readFileSync('timeline.mjs', 'utf8');
const names = [...tl.matchAll(/^export\s+(?:const|let|function)\s+([A-Za-z_$][\w$]*)/gm)].map(m => m[1]);
const tlInline = `const TL = (() => {\n${tl.replace(/^export\s+/gm, '')}\nreturn Object.freeze({ ${names.join(', ')} });\n})();\n`;
for (const p of parts) {
  let src = fs.readFileSync('src/' + p, 'utf8');
  if (src.includes("import * as TL from './timeline.mjs';")) src = src.replace("import * as TL from './timeline.mjs';", '// ===== timeline.mjs (inlined) =====\n' + tlInline);
  out += `\n// ===== ${p} =====\n` + src;
}
if (/from '\.\/timeline\.mjs'/.test(out)) throw new Error('timeline.mjs import left in the page');
out += '\n' + fs.readFileSync('src/tail.html', 'utf8');
fs.writeFileSync('no-reflection.html', out);
console.log('built no-reflection.html from', parts.join(', '), (out.length / 1024).toFixed(0) + ' KB');
