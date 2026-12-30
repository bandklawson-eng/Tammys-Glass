// Loads the browser scripts into Node for testing.
globalThis.ClipperLib = require('../lib/clipper.js');
for (const f of ['geom', 'colors', 'patterns', 'photo', 'design', 'pdf', 'print']) {
  const p = require('path').join(__dirname, '..', 'js', f + '.js');
  if (require('fs').existsSync(p)) require(p);
}
module.exports = globalThis.SG;
