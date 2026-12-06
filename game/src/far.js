// Playing with somebody who is not on your network. The two computers connect straight to each other; the codes
// the players send one another carry what is needed to find the way, so no game server is involved.
const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }], TAG = 'BROADSIDE1.';
const pipe = async (b, S, f) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new S(f))).arrayBuffer());
async function pack(d) { const z = await pipe(new TextEncoder().encode(JSON.stringify([d.type, d.sdp])), CompressionStream, 'deflate-raw'); let s = ''; for (const b of z) s += String.fromCharCode(b); return TAG + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
async function unpack(code, want) {
  code = code.replace(/\s+/g, ''); const i = code.indexOf(TAG); if (i < 0) throw Error('That is not a Broadside code. Copy all of it.'); let t, sdp;
  try { const s = atob(code.slice(i + TAG.length).replace(/-/g, '+').replace(/_/g, '/')); [t, sdp] = JSON.parse(new TextDecoder().decode(await pipe(Uint8Array.from(s, c => c.charCodeAt(0)), DecompressionStream, 'deflate-raw'))); } catch { throw Error('Part of the code is missing. Copy all of it.'); }
  if (t !== want) throw Error(want === 'offer' ? 'That is a reply code. You need the invite from the host.' : 'That is an invite. You need the reply code your friend got.'); return { type: t, sdp };
}
export const able = () => typeof RTCPeerConnection === 'function' && typeof CompressionStream === 'function';
// wait until the computer knows its own addresses, but not for ever
const gathered = pc => new Promise(ok => { const t = setTimeout(ok, 5000), f = () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); ok(); } }; pc.addEventListener('icegatheringstatechange', f); f(); });

// the host: one invite per friend. Their messages go into the host's own relay as if they were on the network
export class Invites {
  constructor(url, change) { this.url = url; this.change = change; this.list = []; this.wait = null; }
  async make() { this.wait?.pc.close(); const pc = new RTCPeerConnection({ iceServers: ICE }), dc = pc.createDataChannel('game'), q = this.wait = { pc, dc, code: '' }; dc.binaryType = 'arraybuffer'; await pc.setLocalDescription(await pc.createOffer()); await gathered(pc); q.code = await pack(pc.localDescription); return q.code; }
  async accept(code) {
    const q = this.wait; if (!q) throw Error('Make an invite first.'); const d = await unpack(code, 'answer'); await q.pc.setRemoteDescription(d); this.wait = null; this.list.push(q); q.state = 'connecting';
    const end = s => { if (q.state === 'closed' || q.state === 'failed') return; q.state = s; q.ws?.close(); q.pc.close(); this.list = this.list.filter(k => k !== q); this.change(s); }, t = setTimeout(() => { if (q.state === 'connecting') end('failed'); }, 40000);
    const open = () => { if (q.ws) return; clearTimeout(t); q.state = 'open'; const ws = q.ws = new WebSocket(this.url), early = []; ws.binaryType = 'arraybuffer'; ws.onopen = () => { for (const m of early) ws.send(m); early.length = 0; }; ws.onmessage = e => { if (q.dc.readyState !== 'open' || (typeof e.data !== 'string' && q.dc.bufferedAmount > 150000)) return; q.dc.send(e.data); }; ws.onclose = () => end('closed'); q.dc.onmessage = e => { if (ws.readyState === 1) ws.send(e.data); else if (ws.readyState === 0) early.push(e.data); }; this.change('open'); };
    q.dc.onopen = open; q.dc.onclose = () => end('closed'); q.pc.onconnectionstatechange = () => { if (q.pc.connectionState === 'failed' && q.state === 'open') end('closed'); }; if (q.dc.readyState === 'open') open();
  }
  close() { this.wait?.pc.close(); this.wait = null; for (const q of [...this.list]) { q.ws?.close(); q.pc.close(); } this.list = []; }
}
// the friend: looks like a WebSocket to the rest of the game
export async function answer(code) {
  const d = await unpack(code, 'offer'), pc = new RTCPeerConnection({ iceServers: ICE }), s = { readyState: 0, onmessage: null, onclose: null, send(m) { if (dc?.readyState === 'open' && (typeof m === 'string' || dc.bufferedAmount < 150000)) dc.send(m); }, close() { end(); } }; let dc = null, timer = 0;
  const end = () => { if (s.readyState === 3) return; s.readyState = 3; clearInterval(timer); pc.close(); s.onclose?.(); };
  pc.ondatachannel = e => { dc = e.channel; dc.binaryType = 'arraybuffer'; dc.onmessage = m => { s.readyState = 1; s.onmessage?.(m); }; dc.onopen = () => { s.readyState = 1; clearInterval(timer); }; dc.onclose = end; if (dc.readyState === 'open') s.readyState = 1; }; pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' && s.readyState === 1) end(); };
  await pc.setRemoteDescription(d); await pc.setLocalDescription(await pc.createAnswer()); await gathered(pc); const out = await pack(pc.localDescription);
  // the host needs a while to paste the reply: keep knocking so the routers on both sides stay open
  const C = d.sdp.split(/\r?\n/).filter(l => l.startsWith('a=candidate')).map(l => l.slice(2)), mid = /a=mid:(\S+)/.exec(d.sdp)?.[1] ?? '0'; timer = setInterval(() => { if (s.readyState === 0) for (const c of C) pc.addIceCandidate({ candidate: c, sdpMid: mid, sdpMLineIndex: 0 }).catch(() => {}); }, 6000);
  return { code: out, sock: s };
}
