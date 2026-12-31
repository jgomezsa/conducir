// Minimal Chrome DevTools Protocol driver + static server
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
export async function launch(port = 9333) {
  const dir = await Deno.makeTempDir();
  const proc = new Deno.Command(EDGE, { args: ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--no-first-run', 'about:blank'], stdout: 'null', stderr: 'null' }).spawn();
  let targets;
  for (let i = 0; i < 50; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.some((t) => t.type === 'page')) break; } catch { /* starting */ } await sleep(200); }
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const wait = new Map(), errors = [], dialogs = [];
  const send = (method, params = {}) => new Promise((ok, fail) => { wait.set(++id, { ok, fail }); ws.send(JSON.stringify({ id, method, params })); });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { const w = wait.get(m.id); wait.delete(m.id); m.error ? w.fail(new Error(m.error.message)) : w.ok(m.result); return; }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value || a.description).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text + ' ' + (m.params.entry.url || ''));
    if (m.method === 'Page.javascriptDialogOpening') { dialogs.push(m.params.message); send('Page.handleJavaScriptDialog', { accept: true }); }
  };
  for (const d of ['Page', 'Runtime', 'Log', 'DOM']) await send(d + '.enable');
  const js = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const go = async (url) => { await send('Page.navigate', { url }); await sleep(900); };
  const click = async (sel) => {
    const p = await js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e||e.disabled)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return r.width?{x:r.x+r.width/2,y:r.y+r.height/2}:null})()`);
    if (!p) throw new Error('not clickable: ' + sel);
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, ...p, button: 'left', clickCount: 1 });
    await sleep(150);
  };
  const key = async (k) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, text: k === 'Enter' ? '\r' : k }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k }); await sleep(100); };
  const shot = async (file) => { const r = await send('Page.captureScreenshot'); await Deno.writeFile(file, Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0))); };
  const close = async () => { try { await send('Browser.close'); } catch { /* closing */ } ws.close(); await proc.status; };
  return { send, js, go, click, key, shot, close, errors, dialogs, port };
}
export function serve(root, port = 8765) {
  const types = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml' };
  return Deno.serve({ port, hostname: '127.0.0.1', onListen() {} }, async (req) => {
    let p = decodeURIComponent(new URL(req.url).pathname); if (p.endsWith('/')) p += 'index.html';
    try { return new Response(await Deno.readFile(root + p), { headers: { 'content-type': types[p.split('.').pop()] || 'application/octet-stream' } }); }
    catch { return new Response('nf', { status: 404 }); }
  });
}
