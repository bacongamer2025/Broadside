// Serves the game to friends' browsers and passes match data between everyone. Same ports and rules as the Mac app.
const http = require('http'), crypto = require('crypto'), fs = require('fs'), path = require('path'), os = require('os');
const PORT = 8792, WS = 8793, TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
function file(root, p) { // a file of the game, or null. Nothing outside the game folder
  try { p = decodeURIComponent(p); } catch { return null; } if (p === '/' || p === '') p = '/index.html'; const f = path.resolve(root, '.' + path.posix.normalize('/' + p.replace(/\\/g, '/'))); if (!f.startsWith(path.resolve(root) + path.sep)) return null;
  try { return { data: fs.readFileSync(f), type: TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream' }; } catch { return null; }
}
const frame = (data, op) => { const n = data.length, h = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : Buffer.alloc(10); if (n >= 65536) { h[0] = 0x80 | op; h[1] = 127; h.writeUInt32BE(0, 2); h.writeUInt32BE(n, 6); } return Buffer.concat([h, data]); };
class Server {
  constructor(root) { this.root = root; this.clients = new Map(); this.next = 1; }
  async start() {
    if (this.ws) return; const listen = (s, p) => new Promise((ok, no) => { s.once('error', no); s.listen(p, '0.0.0.0', () => { s.off('error', no); s.on('error', () => {}); ok(); }); });
    const h = http.createServer((q, r) => { const f = q.method === 'GET' ? file(this.root, q.url.split('?')[0]) : null; r.writeHead(f ? 200 : 404, { 'Content-Type': f ? f.type : 'text/plain', 'Cache-Control': 'no-cache' }); r.end(f ? f.data : 'not found'); });
    const w = http.createServer((q, r) => { r.writeHead(426); r.end(); }); w.on('upgrade', (q, s, head) => this.accept(q, s, head));
    try { await listen(h, PORT); await listen(w, WS); } catch (e) { h.close(); w.close(); throw e; } this.http = h; this.ws = w;
  }
  stop() { for (const s of this.clients.values()) s.destroy(); this.clients.clear(); this.http?.close(); this.ws?.close(); this.http?.closeAllConnections?.(); this.http = this.ws = null; }
  accept(q, s, head) {
    const key = q.headers['sec-websocket-key']; if (!key) return s.destroy(); const ver = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    s.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${ver}\r\n\r\n`); s.setNoDelay(true); s.setTimeout(0);
    if (this.clients.size >= 16) return s.destroy(); const id = this.next++; this.clients.set(id, s); let buf = Buffer.alloc(0), parts = [], op0 = 1, size = 0; const drop = () => { if (this.clients.get(id) !== s) return; this.clients.delete(id); s.destroy(); this.all(Buffer.from(`{"t":"leave","id":${id}}`), 1, id); };
    s.on('error', drop); s.on('close', drop); s.on('end', drop);
    const read = d => {
      buf = buf.length ? Buffer.concat([buf, d]) : d;
      for (;;) {
        if (buf.length < 2) return; const op = buf[0] & 15, fin = buf[0] & 128, mask = buf[1] & 128; let n = buf[1] & 127, o = 2; if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); o = 4; } else if (n === 127) { if (buf.length < 10) return; n = buf.readUInt32BE(2) * 4294967296 + buf.readUInt32BE(6); o = 10; }
        if (!mask || n > 4 << 20) return drop(); if (buf.length < o + 4 + n) return; const m = buf.subarray(o, o + 4), p = Buffer.from(buf.subarray(o + 4, o + 4 + n)); for (let i = 0; i < n; i++) p[i] ^= m[i & 3]; buf = buf.subarray(o + 4 + n);
        if (op === 8) { try { s.write(frame(p.subarray(0, 2), 8)); } catch { /* gone */ } return drop(); } if (op === 9) { s.write(frame(p, 10)); continue; } if (op === 10) continue;
        if (op) { op0 = op; parts = []; size = 0; } parts.push(p); size += n; if (size > 4 << 20) return drop(); if (fin) { this.all(parts.length > 1 ? Buffer.concat(parts) : p, op0, id); parts = []; }
      }
    };
    s.write(frame(Buffer.from(`{"t":"welcome","id":${id}}`), 1)); this.all(Buffer.from(`{"t":"hello","id":${id}}`), 1, id); s.on('data', read); if (head?.length) read(head);
  }
  // a slow connection gets fewer position updates instead of an ever-growing delay
  all(data, op, not) { const f = frame(data, op); for (const [k, s] of this.clients) if (k !== not && !(op === 2 && s.writableLength > 60000)) s.write(f); }
}
// this computer's address on the local network: real network cards before virtual ones
function lan() { const L = []; for (const [name, a] of Object.entries(os.networkInterfaces())) for (const i of a) if (i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')) L.push([(/virtual|vethernet|vmware|vbox|wsl|hyper-v|tailscale|zerotier|vpn|loopback|utun|bridge/i.test(name) ? 2 : 0) + (/^(192\.168|10\.)/.test(i.address) ? 0 : 1), i.address]); L.sort((a, b) => a[0] - b[0]); return L[0]?.[1] || 'localhost'; }
module.exports = { Server, file, lan, PORT, WS };
