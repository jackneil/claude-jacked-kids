// Only the arcade's static files belong on HTTP. Never serve the project tree.
const fs = require('node:fs');
const path = require('node:path');

module.exports = function publicFile(url) {
  try {
    const pathname = decodeURIComponent(url.split('?')[0]);
    const parts = pathname.slice(1).split('/');
    if (parts.at(-1) === '') parts[parts.length - 1] = 'index.html';
    if (!pathname.startsWith('/') || parts.some(part =>
      !part || part.startsWith('.') || /[\\:\0]|[. ]$/.test(part))) return null;
    if (parts.length === 1) {
      if (!['index.html', 'arcade.config.js'].includes(parts[0])) return null;
    } else if (!['assets', 'apps', 'games', 'vendor'].includes(parts[0])) {
      return null;
    }
    let file = __dirname;
    for (const part of parts) {
      file = path.join(file, part);
      if (fs.lstatSync(file).isSymbolicLink()) return null;
    }
    if (fs.lstatSync(file).isDirectory()) file = path.join(file, 'index.html');
    return fs.lstatSync(file).isFile() ? file : null;
  } catch {
    return null; // Invalid encoding, missing file or unreadable path.
  }
};
