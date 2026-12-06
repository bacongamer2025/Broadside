// Asks the home router to open the game's port (UPnP), so friends anywhere on the internet can reach this PC,
// and asks it for the internet address to put in the game code. Nothing here talks to anything past the router.
const dgram = require('dgram'), http = require('http');
const ST = ['urn:schemas-upnp-org:device:InternetGatewayDevice:1', 'urn:schemas-upnp-org:device:InternetGatewayDevice:2', 'urn:schemas-upnp-org:service:WANIPConnection:1', 'urn:schemas-upnp-org:service:WANIPConnection:2', 'urn:schemas-upnp-org:service:WANPPPConnection:1'];

// routers on this network answer a shout with the address of their description
function discover(ms = 2500, to = '239.255.255.250') {
  return new Promise(ok => {
    const s = dgram.createSocket('udp4'), found = new Set(); let done = false; const end = () => { if (done) return; done = true; try { s.close(); } catch { /* closed */ } ok([...found]); };
    s.on('error', end); s.on('message', m => { const l = /^location:\s*(\S+)/im.exec(m.toString()); if (l && /^http:\/\//i.test(l[1])) found.add(l[1]); });
    s.bind(0, () => { for (let k = 0; k < 2; k++) for (const st of ST) s.send(Buffer.from(`M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: ${st}\r\n\r\n`), 1900, to); });
    setTimeout(end, ms);
  });
}
function req(url, body, action, svc) {
  return new Promise((ok, no) => {
    const u = new URL(url), q = http.request({ host: u.hostname, port: u.port || 80, path: u.pathname + u.search, method: body ? 'POST' : 'GET', timeout: 5000, headers: body ? { 'Content-Type': 'text/xml; charset="utf-8"', SOAPAction: `"${svc}#${action}"`, 'Content-Length': Buffer.byteLength(body) } : {} }, r => { let d = ''; r.setEncoding('utf8'); r.on('data', c => { d += c; if (d.length > 2e6) q.destroy(); }); r.on('end', () => ok({ code: r.statusCode, d })); });
    q.on('timeout', () => q.destroy(new Error('timeout'))); q.on('error', no); if (body) q.write(body); q.end();
  });
}
const tag = (d, t) => new RegExp(`<(?:\\w+:)?${t}>\\s*([^<]*?)\\s*</(?:\\w+:)?${t}>`).exec(d)?.[1];
// the part of the router that handles the internet connection
async function gateway(loc) {
  const { d } = await req(loc); for (const m of d.matchAll(/<service>([\s\S]*?)<\/service>/g)) { const t = tag(m[1], 'serviceType'), c = tag(m[1], 'controlURL'); if (t && c && /WAN(IP|PPP)Connection/.test(t)) return { svc: t, ctl: new URL(c, tag(d, 'URLBase') || loc).href, host: new URL(loc).hostname }; }
  return null;
}
const soap = (g, action, args = {}) => req(g.ctl, `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:${action} xmlns:u="${g.svc}">${Object.entries(args).map(([k, v]) => `<${k}>${v}</${k}>`).join('')}</u:${action}></s:Body></s:Envelope>`, action, g.svc);
// this PC's address as the router sees it
const local = host => new Promise(ok => { const s = dgram.createSocket('udp4'); s.on('error', () => ok(null)); s.connect(1900, host, () => { const a = s.address().address; s.close(); ok(a); }); });
// addresses a friend outside cannot reach: a second router, or a provider that shares one address between homes
const inner = ip => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|169\.254\.|0\.|127\.)/.test(ip);

class Door {
  constructor(port, o = {}) { this.port = port; this.o = o; this.g = null; this.timer = 0; }
  // -> { ok, ip, lan, why }  why: 'none' no router answered, 'refused' it said no, 'inner' the address it has is not on the internet
  async open() {
    const locs = this.o.locations || await discover(this.o.wait, this.o.to); let refused = false;
    for (const loc of locs) {
      let g; try { g = await gateway(loc); } catch { continue; } if (!g) continue; const me = await local(g.host); if (!me) continue;
      for (const lease of [7200, 0]) { // some routers only take mappings that never run out
        const r = await soap(g, 'AddPortMapping', { NewRemoteHost: '', NewExternalPort: this.port, NewProtocol: 'TCP', NewInternalPort: this.port, NewInternalClient: me, NewEnabled: 1, NewPortMappingDescription: 'Broadside', NewLeaseDuration: lease }).catch(() => ({ code: 0, d: '' }));
        if (r.code !== 200) { refused = true; continue; }
        this.g = g; this.me = me; this.lease = lease; const x = await soap(g, 'GetExternalIPAddress').catch(() => ({ d: '' })), ip = tag(x.d, 'NewExternalIPAddress') || '';
        clearInterval(this.timer); if (lease) this.timer = setInterval(() => soap(g, 'AddPortMapping', { NewRemoteHost: '', NewExternalPort: this.port, NewProtocol: 'TCP', NewInternalPort: this.port, NewInternalClient: me, NewEnabled: 1, NewPortMappingDescription: 'Broadside', NewLeaseDuration: lease }).catch(() => {}), lease * 500);
        return { ok: !!ip && !inner(ip), ip, lan: me, why: !ip || inner(ip) ? 'inner' : '' };
      }
    }
    return { ok: false, ip: '', lan: '', why: refused ? 'refused' : 'none' };
  }
  async close() { clearInterval(this.timer); this.timer = 0; const g = this.g; this.g = null; if (g) await soap(g, 'DeletePortMapping', { NewRemoteHost: '', NewExternalPort: this.port, NewProtocol: 'TCP' }).catch(() => {}); }
}
module.exports = { Door, discover, inner };
