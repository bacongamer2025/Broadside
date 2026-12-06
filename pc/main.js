// The Windows app: a window with the game in it, on the fast graphics card, and the server for friends.
const { app, BrowserWindow, protocol, ipcMain, powerSaveBlocker, Menu, shell } = require('electron'), fs = require('fs'), path = require('path'), { Server, file, lan, PORT, WS } = require('./server.js'), { Door } = require('./upnp.js');
app.commandLine.appendSwitch('force_high_performance_gpu'); app.commandLine.appendSwitch('ignore-gpu-blocklist'); app.commandLine.appendSwitch('disable-renderer-backgrounding'); app.commandLine.appendSwitch('disable-background-timer-throttling'); app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
const root = path.join(__dirname, 'game'), server = new Server(root), door = new Door(WS); let win = null, awake = 0, logFile = '', socks = new Map(), sockN = 0;
const log = t => { try { fs.appendFileSync(logFile, `${new Date().toISOString()} ${t}\n`); } catch { /* read-only disk */ } };
if (!app.requestSingleInstanceLock()) app.quit(); else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    logFile = path.join(app.getPath('userData'), 'broadside.log'); try { fs.writeFileSync(logFile, ''); } catch { /* read-only disk */ } Menu.setApplicationMenu(null);
    protocol.handle('app', q => { const f = file(root, new URL(q.url).pathname); return f ? new Response(f.data, { headers: { 'Content-Type': f.type, 'Cache-Control': 'no-cache' } }) : new Response('not found', { status: 404 }); });
    const quiet = process.argv.includes('--quiet');
    win = new BrowserWindow({ width: 1600, height: 900, minWidth: 800, minHeight: 520, show: false, backgroundColor: '#0a2133', title: 'Broadside', autoHideMenuBar: true, fullscreen: !quiet, webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, spellcheck: false } });
    win.once('ready-to-show', () => { if (!quiet) { win.show(); win.focus(); } });
    win.on('page-title-updated', e => e.preventDefault()); win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.on('will-navigate', (e, u) => { if (!u.startsWith('app://game/')) e.preventDefault(); });
    win.webContents.on('before-input-event', (e, k) => { if (k.type !== 'keyDown') return; if (k.key === 'F11' || (k.alt && k.key === 'Enter')) { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); } if (k.key === 'F12' && k.control) win.webContents.toggleDevTools(); if ((k.control || k.meta) && /^[wr]$/i.test(k.key)) e.preventDefault(); });
    win.webContents.on('render-process-gone', (e, d) => { log('picture process stopped: ' + d.reason); if (d.reason !== 'clean-exit') win.reload(); }); app.on('child-process-gone', (e, d) => log('helper stopped: ' + d.type + ' ' + d.reason));
    const game = e => e.sender === win?.webContents && e.senderFrame?.url.startsWith('app://game/'), js = c => win.webContents.executeJavaScript(c).catch(() => {});
    ipcMain.on('game', async (e, m) => {
      if (!game(e)) return; if (m.log !== undefined) log(m.log);
      if (m.cmd === 'host') { try { await server.start(); if (!awake) awake = powerSaveBlocker.start('prevent-app-suspension') + 1; js(`__host({ok:true,url:${JSON.stringify(`http://${lan()}:${PORT}`)}})`); door.open().then(r => { log('router: ' + JSON.stringify({ ok: r.ok, why: r.why })); if (server.ws) js(`__wan(${JSON.stringify({ ...r, port: WS })})`); else door.close(); }, x => { log('router: ' + x.message); js(`__wan({ok:false,why:'none',port:${WS}})`); }); } catch (x) { log('host: ' + x.message); server.stop(); js(`__host({ok:false,error:'Could not start the server. Is another copy of Broadside hosting?'})`); } }
      if (m.cmd === 'stopHost') { server.stop(); door.close(); if (awake) powerSaveBlocker.stop(awake - 1); awake = 0; } if (m.cmd === 'quit') app.quit();
      // a friend's connection to a host: opened out here, so the page's own rules about secure addresses do not get in the way
      if (m.sock === 'open' && typeof m.url === 'string' && /^ws:\/\/[\w.-]+:8793\/?$/.test(m.url) && socks.size < 4) { const id = ++sockN, w = new WebSocket(m.url), say = x => { if (!win?.isDestroyed()) win.webContents.send('sock', { id, ...x }); }; w.binaryType = 'arraybuffer'; socks.set(id, w); w.onopen = () => say({ t: 'open' }); w.onmessage = e => say({ t: 'msg', d: e.data }); w.onclose = () => { socks.delete(id); say({ t: 'close' }); }; w.onerror = () => {}; say({ t: 'id', ref: m.ref }); }
      if (m.sock === 'send') { const w = socks.get(m.id); if (w?.readyState === 1 && (typeof m.d === 'string' || m.d instanceof ArrayBuffer || ArrayBuffer.isView(m.d))) w.send(m.d); } if (m.sock === 'close') { socks.get(m.id)?.close(); socks.delete(m.id); }
    });
    win.loadURL('app://game/index.html'); const t = process.argv.indexOf('--eval'); if (t > 0 && process.env.BROADSIDE_TEST) setTimeout(() => js(process.argv[t + 1]), 5000);
  });
  app.on('window-all-closed', () => { server.stop(); app.quit(); }); let bye = false; app.on('before-quit', e => { if (bye || !door.g) return; e.preventDefault(); bye = true; Promise.race([door.close(), new Promise(r => setTimeout(r, 1500))]).then(() => app.quit()); }); // close the door on the router on the way out
}
