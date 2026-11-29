const fs = require('fs');
const path = require('path');
const repo = path.join(__dirname, '..');
for (const f of fs.readdirSync(path.join(repo, 'out/screenshots'))) {
  const s = fs.statSync(path.join(repo, 'out/screenshots', f)).size;
  console.log(f, (s / 1024).toFixed(0) + 'KiB', s >= 300 * 1024 && s <= 512 * 1024 ? '(target band)' : s < 300 * 1024 ? '(under 300KiB)' : '(over cap!)');
}
const src = ['index.html', 'app.css', 'app.js'].reduce((a, f) => a + fs.statSync(path.join(repo, 'dashboard', f)).size, 0);
console.log('dashboard source:', src, 'bytes', src < 65536 ? 'OK (<64K)' : 'OVER 64K');
const dz = fs.statSync(path.join(repo, 'out/dossier.json')).size;
console.log('dossier:', (dz / 1024).toFixed(0) + 'KiB', dz < 1.5 * 1024 * 1024 ? 'OK' : 'OVER 1.5MiB');
