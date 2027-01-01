import { launch, serve, sleep } from './cdp.js';
// End-to-end test in headless Edge with a fake Google Drive. Run: deno run -A tools/test/test.js
const ROOT = new URL('../../', import.meta.url);
const rootPath = decodeURIComponent(ROOT.pathname).replace(/^\/(\w:)/, '$1').replace(/\/$/, '');
const shots = await Deno.makeTempDir();
const server = serve(rootPath);
const b = await launch();
const URL0 = 'http://localhost:8765/';
let fails = 0;
const ok = (cond, name, extra = '') => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name} ${extra}`); };
// Fake Google sign-in and Drive, stored under another localStorage key
await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `
if (location.protocol.startsWith('http')) {
  window.google = { accounts: { oauth2: { initTokenClient: (cfg) => { const tc = { callback: cfg.callback, requestAccessToken: () => setTimeout(() => {
    if (localStorage.fail) tc.error_callback({ type: 'popup_closed' }); else tc.callback({ access_token: 't', expires_in: 3600 }); }, 30) }; window.__cfg = cfg; return tc; } } } };
  const real = window.fetch;
  window.fetch = async (url, o = {}) => {
    url = String(url); if (!url.includes('googleapis.com')) return real(url, o);
    const files = JSON.parse(localStorage.fake || '{}'), save = () => (localStorage.fake = JSON.stringify(files));
    const json = (x) => new Response(JSON.stringify(x));
    if (url.includes('uploadType=multipart')) { const parts = o.body.split('\\r\\n'); const name = JSON.parse(parts[3]).name; files[name] = { body: parts[7], modifiedTime: new Date().toISOString() }; save(); return json({ id: name }); }
    if (o.method === 'PATCH') { const n = url.match(/files\\/([^?]+)/)[1]; files[n] = { body: o.body, modifiedTime: new Date().toISOString() }; save(); return json({}); }
    if (url.includes('alt=media')) return new Response(files[url.match(/files\\/([^?]+)/)[1]].body);
    const n = decodeURIComponent(url).match(/name='([^']+)'/)[1];
    return json({ files: files[n] ? [{ id: n, modifiedTime: files[n].modifiedTime }] : [] });
  };
}` });
const state = () => b.js(`JSON.parse(localStorage.getItem('teorico-b-v1'))`);
const drive = () => b.js(`(()=>{const f=JSON.parse(localStorage.fake||'{}');return Object.fromEntries(Object.entries(f).map(([k,v])=>[k,JSON.parse(v.body)]))})()`);
const text = (s) => b.js(`document.querySelector('${s}').textContent`);
const visible = (s) => b.js(`!!document.querySelector('${s}').offsetParent`);
const answerSel = async (right) => { const i = await b.js(`byId[session.queue[session.pos].id].answer`); return right ? `#options button[data-i="${i}"]` : `#options button[data-i="${(i + 1) % 3}"]`; };

await b.go(URL0);
ok((await b.js('location.pathname')) === '/app/', 'root page redirects to app/');
ok((await text('#start')) === 'Iniciar sesión y empezar', 'button before sign-in', await text('#start'));
const imgs = await b.js(`Promise.all(QUESTIONS.filter(q=>q.img).map(q=>new Promise(r=>{const i=new Image();i.onload=()=>r(0);i.onerror=()=>r(q.img);i.src=q.img}))).then(a=>({n:a.length,bad:a.filter(Boolean)}))`);
ok(imgs.bad.length === 0, 'all question images load', `${imgs.n} checked, ${imgs.bad.length} broken`);

// sign-in failure
await b.js(`localStorage.fail = 1`);
await b.click('#start'); await sleep(300);
ok(!(await visible('#study')) && (await text('#start')) === 'Reintentar inicio de sesión' && await visible('#start-offline'), 'failed sign-in stays home, offers retry and offline', await text('#sync-status'));
await b.click('#start-offline');
ok(await visible('#study'), 'offline session starts');
await b.click('#quit');
await b.js(`localStorage.removeItem('fail')`);

// settings by clicking
await b.go(URL0);
await b.click('#nav-settings');
await b.js(`(()=>{const e=document.querySelector('#set-new');e.value=6;e.dispatchEvent(new Event('change'))})()`);
await b.click('#set-mix');
let s = await state();
ok(s.settings.newPerDay === 6 && s.settings.mix === true && s.settingsAt > 0, 'settings saved');
await b.click('#set-mix');
await b.click('#nav-home');
ok((await text('#new-count')) === '6', 'home shows 6 new');

// first session, with sign-in
await b.click('#start'); await sleep(500);
ok(await visible('#study'), 'first press signs in and starts');
ok((await b.js('__cfg.client_id')).startsWith('581387359609-') && (await b.js('__cfg.scope')).endsWith('drive.appdata'), 'client id and scope');
ok(Object.keys(await drive()).join() === 'conducir-progreso.json', 'progress file created with its own name');
const ids = await b.js('session.queue.map(i=>i.id)');
await b.click(await answerSel(true));
ok(await b.js(`document.querySelector('#options button.right')!==null && document.querySelector('#verdict').textContent.startsWith('Correcto.')`), 'right answer marked');
await b.click('#next');
await b.click(await answerSel(false));
ok(await b.js(`document.querySelector('#options button.wrong')!==null && document.querySelector('#verdict').textContent.startsWith('Incorrecto.')`), 'wrong answer marked');
await b.key('Enter');
await b.click('#unsure'); await b.click(await answerSel(true));
ok((await text('#verdict')).startsWith('Correcto, pero con dudas'), 'unsure answer');
await b.key('Enter');
// keyboard only: N, then the number of the right option
await b.key('n');
const pos = await b.js(`[...document.querySelector('#options').children].findIndex(x=>+x.dataset.i===byId[session.queue[session.pos].id].answer)`);
await b.key(String(pos + 1));
ok((await text('#verdict')).startsWith('Correcto, pero con dudas'), 'keyboard N + number');
await b.key('Enter');
for (let i = 0; i < 20 && await visible('#study'); i++) { await b.click(await answerSel(true)); await b.click('#next'); }
await sleep(500);
s = await state();
const c = ids.map((i) => s.cards[i]);
ok(ids.length === 6 && c.every((x) => x.seen === 1 && x.last > 0 && !x.again), 'six cards graded once, repetitions done');
ok(c[0].iv > 1.2 && c[1].iv === 1 && c[2].iv === 1 && c[1].lapses === 1, 'intervals: right grows, wrong/unsure stay at 1', c.map((x) => x.iv.toFixed(2)).join(' '));
let d = await drive();
ok(Object.keys(d['conducir-progreso.json'].cards).length === 6, 'finished session uploaded');
ok((await text('#sync-status')).startsWith('✓ Sincronizado') && (await text('#start')) === 'Empezar sesión', 'status after sync', await text('#sync-status'));

// second device: empty browser, same Drive
await b.js(`localStorage.removeItem('teorico-b-v1'); localStorage.removeItem('teorico-b-google-v1')`);
await b.go(URL0 + 'app/');
ok(Object.keys((await state())?.cards || {}).length === 0, 'second device starts empty');
await b.click('#sync-now'); await sleep(500);
s = await state();
ok(Object.keys(s.cards).length === 6 && s.settings.newPerDay === 6 && s.daily.newDone === 6, 'second device gets cards, settings and daily count');
ok((await text('#new-count')) === '0' && !(await visible('#start')), 'nothing left today on second device');
ok('conducir-progreso-copia.json' in (await drive()), 'daily backup copy written');

// merge: newer card wins in both directions
await b.js(`(()=>{const f=JSON.parse(localStorage.fake),r=JSON.parse(f['conducir-progreso.json'].body);r.cards['${ids[0]}'].iv=50;r.cards['${ids[0]}'].last+=1000;f['conducir-progreso.json'].body=JSON.stringify(r);localStorage.fake=JSON.stringify(f);state.cards['${ids[1]}'].iv=33;state.cards['${ids[1]}'].last+=1000;save()})()`);
await b.click('#sync-now'); await sleep(500);
s = await state(); d = await drive();
ok(s.cards[ids[0]].iv === 50 && s.cards[ids[1]].iv === 33 && d['conducir-progreso.json'].cards[ids[1]].iv === 33, 'merge keeps the newest copy of each card');

// a wrong answer sends a long card back to the start; a right one at least doubles it
const sched = await b.js(`(()=>{const q=QUESTIONS[0],keep=JSON.stringify(state);const run=(r,sec)=>{state.cards[q.id]={iv:40,due:today(),seen:5,lapses:0};grade(q,r,sec);const c=state.cards[q.id];return [c.iv,c.due-today()]};const o={bad:run('bad',5),unsure:run('unsure',5),slow:run('good',600),fast:run('good',0.1)};state=JSON.parse(keep);return o})()`);
ok(sched.bad[0] === 1 && sched.bad[1] === 1, 'wrong answer goes back to 1 day', String(sched.bad));
ok(sched.unsure[0] === 40, 'unsure keeps the interval', String(sched.unsure));
ok(sched.slow[0] >= 40 * 2 * 0.88 && sched.slow[0] <= 40 * 2 * 1.12 && sched.fast[0] >= 40 * 4 * 0.88, 'right answer multiplies by 2 to 4', `${sched.slow} ${sched.fast}`);

// "+ more" button, quit in the middle
await b.click('#more-new'); await sleep(200);
ok(await visible('#study'), '+ more starts a session');
const q1 = await b.js('session.queue[0].id');
await b.click(await answerSel(false));
await b.click('#quit'); await sleep(500);
ok(q1 in (await drive())['conducir-progreso.json'].cards, 'quit uploads progress');
// the bug: failed card, session left, its due day arrives -> must be graded, not practice
await b.js(`(()=>{state.cards['${q1}'].due=today();save()})()`);
await b.click('#start'); await sleep(300);
ok(await b.js(`session.queue.find(i=>i.id==='${q1}').practice===false`), 'due card with pending repetition is graded');
await b.click('#quit'); await sleep(300);
await b.js(`(()=>{state.cards['${q1}'].due=today()+1;save();renderHome()})()`);
await b.click('#start'); await sleep(300);
ok(await b.js(`session.queue.find(i=>i.id==='${q1}').practice===true`), 'same-day pending repetition is practice only');
await b.click('#quit'); await sleep(300);

// export / import
await b.click('#nav-settings');
const exported = await b.js(`(()=>{let blob;const o=URL.createObjectURL,k=HTMLAnchorElement.prototype.click;URL.createObjectURL=(x)=>{blob=x;return o(x)};HTMLAnchorElement.prototype.click=()=>{};document.querySelector('#export').click();URL.createObjectURL=o;HTMLAnchorElement.prototype.click=k;return blob.text()})()`);
const tmp = await Deno.makeTempFile({ suffix: '.json' });
await Deno.writeTextFile(tmp, exported);
const n = Object.keys(JSON.parse(exported).cards).length;
await b.js(`(()=>{state.cards={};save()})()`);
const { root } = await b.send('DOM.getDocument');
const { nodeId } = await b.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#import-file' });
await b.send('DOM.setFileInputFiles', { files: [tmp], nodeId }); await sleep(600);
ok(Object.keys((await state()).cards).length === n && n > 0 && b.dialogs.length === 1, 'export and import restore progress', `${n} cards`);

// phone screen
await b.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 2, mobile: true });
await b.go(URL0 + 'app/');
const wide = () => b.js('document.documentElement.scrollWidth');
ok((await wide()) <= 360, 'home fits 360px', String(await wide()));
await b.shot(shots + '/home.png');
const worst = await b.js(`(()=>{session={queue:[],pos:0,repeated:new Set()};let bad=[];for(const q of QUESTIONS){session.queue=[{id:q.id,practice:true}];showCard();if(document.documentElement.scrollWidth>360)bad.push(q.id)}session.queue=[{id:QUESTIONS.filter(q=>q.img).sort((a,b)=>(b.q+b.options.join('')).length-(a.q+a.options.join('')).length)[0].id,practice:true}];showCard();return bad})()`);
ok(worst.length === 0, 'every question fits 360px wide', worst.slice(0, 5).join());
await b.shot(shots + '/long.png');

// double-click (file://)
await b.send('Emulation.clearDeviceMetricsOverride');
await b.go(new URL('app/index.html', ROOT).href);
ok(!(await visible('#sync-box')) && (await text('#start')) === 'Empezar sesión', 'file:// works without Google');
await b.click('#start');
ok(await visible('#study'), 'file:// session starts');

ok(b.errors.length === 0, 'no script errors', b.errors.slice(0, 5).join(' | '));
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
console.log('screenshots in', shots);
await b.close(); await server.shutdown();
Deno.exit(fails ? 1 : 0);
