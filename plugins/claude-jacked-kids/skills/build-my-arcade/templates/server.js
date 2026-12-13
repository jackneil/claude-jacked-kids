// ===========================================================================
//  server.js  —  minimal zero-dependency static server for DEPLOYING the arcade
//  (e.g. to Railway). Serves files only: NO live-reload, NO file watching —
//  that's dev-server.js, which is build-time only. Reads PORT from the env.
//
//  Before deploying, run the deploy scrub: never ship .jacked-kids/, and
//  overwrite assets/brain-wall.js with its null stub (it carries the first name).
// ===========================================================================
const http = require("http");
const fs = require("fs");
const path = require("path");

const publicFile = require('./public-file.js');
const PORT = parseInt(process.env.PORT, 10) || 8080;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".gif": "image/gif", ".svg": "image/svg+xml", ".webp": "image/webp",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ico": "image/x-icon"
};

const server = http.createServer(function (req, res) {
  const target = publicFile(req.url);
  if (!target) { res.writeHead(404); res.end("Not found"); return; }
  fs.readFile(target, function (err, data) {
    if (err) { res.writeHead(404); res.end("Not found"); return; }
    const type = MIME[path.extname(target).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": type }); res.end(data);
  });
});

server.listen(PORT, function () {
  console.log("Arcade serving on port " + PORT);
});
