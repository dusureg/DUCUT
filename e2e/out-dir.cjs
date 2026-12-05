// Where the browser checks write downloads, PDFs, screenshots and fixtures. Override with E2E_OUT.
const fs = require('node:fs');
const path = require('node:path');
const dir = process.env.E2E_OUT || path.join(__dirname, 'out');
fs.mkdirSync(path.join(dir, 'fx'), { recursive: true });
module.exports = dir;
