// Demo video: drives the published site in headless Chrome, captures frames and joins them with ffmpeg.
// Captions only, no audio. The numbers and verdicts on screen are whatever the live site shows that day;
// the script stops if a verdict it captions has changed. Set CHROME and FFMPEG if they are elsewhere.
// Needs Node 22 or later. Usage: node scripts/video.mjs [out.mp4]. On a busy machine raise WATCHDOG_MS (default 7 minutes).
import { spawn, execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const target_file = resolve(process.argv[2] || 'pitch.mp4');
const TMP = mkdtempSync(join(tmpdir(), 'blendin-')), FR = TMP + '/frames';
const SITE = 'https://chenyiheng162-byte.github.io/blendin/';
mkdirSync(FR);
const port = 20000 + (process.pid % 20000), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${port}`,
  `--user-data-dir=${TMP}/profile`, '--mute-audio', '--disable-gpu', '--no-first-run', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
const watchdog = setTimeout(() => { console.error('time limit reached'); chrome.once('exit', () => { rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); process.exit(2); }); chrome.kill(); }, Number(process.env.WATCHDOG_MS || 420000));
try {
  let target;
  for (let i = 0; i < 100 && !target; i++) { await sleep(300); target = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((t) => t.type === 'page')).catch(() => null); }
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let id = 0; const wait = new Map();
  ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { wait.get(m.id)(m); wait.delete(m.id); } };
  const send = (method, params = {}) => new Promise((ok, no) => { wait.set(++id, (m) => (m.error ? no(new Error(m.error.message)) : ok(m.result))); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const until = async (expr, secs) => { for (let i = 0; i < secs * 2; i++) { if (await js(expr).catch(() => false)) return true; await sleep(500); } return false; };
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 853, height: 480, deviceScaleFactor: 1.5, mobile: false });
  const open = async (url) => { await send('Page.navigate', { url }); await sleep(800); await until('document.readyState === "complete"', 30); await sleep(500); };

  const frames = []; let clock = 0, caption = '', tag = '';
  const shot = async (secs) => {
    await js(`(()=>{const mk=(i,css)=>{let c=document.getElementById(i);if(!c){c=document.createElement('div');c.id=i;c.style.cssText=css;document.body.append(c)}return c};
      mk('vcap','position:fixed;left:0;right:0;bottom:0;height:88px;display:flex;align-items:center;justify-content:center;padding:0 34px;background:#000;border-top:2px solid #7ee0c3;color:#fff;font:600 20px/1.35 system-ui;text-align:center;z-index:99').textContent=${JSON.stringify(caption)};
      mk('vtag','position:fixed;right:8px;bottom:5px;background:#000;color:#cfd6e4;border:1px solid #3a4560;border-radius:6px;padding:2px 8px;font:500 11px system-ui;z-index:100').textContent=${JSON.stringify(tag)};
      document.body.style.paddingBottom='480px'})()`);
    if (await js(`(()=>{const r=document.createRange();r.selectNodeContents(document.getElementById('vcap'));return r.getBoundingClientRect().height>40})()`)) throw new Error('caption wraps: ' + caption);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    const file = `${FR}/${String(frames.length).padStart(3, '0')}.png`;
    writeFileSync(file, Buffer.from(data, 'base64')); frames.push({ file, secs }); clock += secs;
  };
  const scrollTo = async (sel, offset = 16) => {
    const [from, to] = await js(`[scrollY, Math.max(0, scrollY + (${sel}).getBoundingClientRect().top - ${offset})]`);
    for (let i = 1; i <= 6; i++) { const k = i / 6, e = k * k * (3 - 2 * k); await js(`scrollTo(0, ${from + (to - from) * e})`); await shot(0.1); }
  };
  const q = (s) => `document.querySelector(${JSON.stringify(s)})`;
  const outline = (expr, c = '#ffd166') => js(`(()=>{const e=${expr};e.style.outline='3px solid ${c}';e.style.outlineOffset='3px'})()`);
  const plain = (expr) => js(`(${expr}).style.outline=''`);
  const verdict = () => js(`document.querySelector('#result .verdict').textContent`);
  const scene = async (name, text, secs, actions) => {
    caption = text; const start = clock;
    await actions?.();
    await shot(Math.max(0.5, secs - (clock - start)));
    console.log(name, 'at', start.toFixed(1), 'len', (clock - start).toFixed(1));
  };
  const today = new Date().toISOString().slice(0, 10);

  // Load the live page and wait for the live chain read to succeed.
  let live = false;
  for (let i = 0; i < 3 && !live; i++) {
    await open(SITE);
    await until(`/^(Counting|Live read failed)/.test(document.getElementById('livenote')?.textContent || '')`, 110);
    const note = await js(`document.getElementById('livenote')?.textContent`);
    console.log(note);
    live = /add up to the contracts' balances\)/.test(note) && !/not checked/.test(note);
  }
  if (!live) throw new Error('live read did not succeed');
  await until(`document.getElementById('poolshare') && !document.getElementById('poolshare').hidden`, 30);
  console.log(await js(`document.getElementById('poolshare').textContent`));
  console.log(await js(`document.getElementById('reuse').textContent`));
  tag = `BlendIn live site, recorded ${today}`;
  const shownReuse = await js(`document.getElementById('reuse').textContent.match(/^(\\d+) of (\\d+).*involving (\\d+) account/).slice(1)`);

  await js(`scrollTo(0,0)`);
  await scene('s1-title', 'BlendIn: a private payment has public doors, where money goes in and out.', 5);
  const table = `[...document.querySelectorAll('section h2')].find(h=>h.textContent==='Who sees what').parentElement`;
  await scene('s2-why', 'Anyone can read deposits and withdrawals: address, token, amount and time.', 6, async () => {
    await scrollTo(table, 30);
    const rows = `${table}.querySelectorAll('tr')`;
    await outline(`${rows}[1]`, '#ff8d7a'); await outline(`${rows}[3]`, '#ff8d7a');
  });
  await scene('s3-reuse', `On chain: ${shownReuse[0]} of ${shownReuse[1]} withdrawals went back to a depositing address (${shownReuse[2]} accounts).`, 6.5, async () => {
    await scrollTo(q('#window'), 50);
    await outline(q('#reuse'));
  });
  await plain(q('#reuse'));
  await js(`document.querySelector('[data-example="odd"]').click()`);
  await until(`document.getElementById('poolshare') && !document.getElementById('poolshare').hidden`, 20);
  if ((await verdict()) !== 'This would stand out') throw new Error('odd verdict: ' + await verdict());
  tag = `BlendIn live site, ${today}. Example numbers`;
  await scene('s4a-input', 'Example: put in 137.42, take out 137.42 two hours later, to a new address.', 5, async () => {
    await scrollTo(q('#token'), 40);
    for (const f of ['withdraw', 'deposit', 'hours']) await outline(q('#' + f));
  });
  for (const f of ['withdraw', 'deposit', 'hours']) await plain(q('#' + f));
  const others = await js(`document.getElementById('result').textContent.match(/matching amount: (\\d+)/)[1]`);
  await scene('s4b-result', `It would stand out: same amount in and out. Others who deposited that: ${others}.`, 6.5, async () => {
    await scrollTo(q('#result .verdict'), 14);
    await outline(q('#result .reason'));
  });
  await js(`document.querySelector('[data-example="same"]').click()`);
  if ((await verdict()) !== 'Changing the amount will not help') throw new Error('same verdict: ' + await verdict());
  await until(`document.getElementById('poolshare') && !document.getElementById('poolshare').hidden`, 20);
  await scene('s5-same', 'Sending it back to the depositing address? No other amount can fix that.', 7, async () => {
    await scrollTo(q('#token'), 14);
    await outline(q('#destination'), '#ff8d7a');
    await shot(1.8);
    await scrollTo(q('#result .verdict'), 70);
  });
  await plain(q('#destination'));
  await js(`document.querySelector('[data-example="better"]').click()`);
  if ((await verdict()) !== 'Blends in better') throw new Error('better verdict: ' + await verdict());
  await until(`document.getElementById('poolshare') && !document.getElementById('poolshare').hidden`, 20);
  const [amount, accounts] = await js(`[document.getElementById('withdraw').value, document.getElementById('result').textContent.match(/matching amount: (\\d+)/)[1]]`);
  await scene('s5b-better', `Better: ${amount} USDT to a new address. ${accounts} accounts deposited that. Still a small crowd.`, 6, async () => {
    await scrollTo(q('#token'), 40);
    await shot(1.5);
    await scrollTo(q('#result .verdict'), 70);
    await outline(q('#result .crowd'), '#7ee0c3');
  });
  await js(`document.querySelector('[data-example="odd"]').click()`);
  await until(`document.getElementById('poolshare') && !document.getElementById('poolshare').hidden`, 20);
  tag = `BlendIn live site, recorded ${today}`;
  const upTo = await js(`document.getElementById('livenote').textContent.match(/(\\d\\d:\\d\\d) UTC/)[1]`);
  await scene('s6-live', `Read live by your browser: events up to ${upTo} UTC, checked against balances.`, 7.5, async () => {
    await js(`document.querySelector('#result details').open = true`);
    await scrollTo(q('#livenote'), 120);
    await outline(q('#livenote'), '#7ee0c3');
  });
  await plain(q('#livenote'));
  console.log('livenote', await js(`document.getElementById('livenote').textContent`));
  console.log('poolshare', await js(`document.getElementById('poolshare').textContent`));
  await scene('s7-pay', 'Paying someone? Use their Pay Address instead. The money stays in the pool.', 9, async () => {
    tag = `BlendIn live site, ${today}. Throwaway demo address`;
    await scrollTo(q("#paying"), 10);
    await js(`document.getElementById('payee').value=AnomaDemo.payAddress();document.getElementById('payamount').value='12.5'`);
    await shot(1.5);
    await js(`document.getElementById('paycheck').click()`);
    if (!/Payment link ready/.test(await js(`document.getElementById('payresult').textContent`))) throw new Error('no link');
    tag = `BlendIn live site, ${today}. Throwaway demo address`;
    await scrollTo(q('#payee'), 40);
    await outline(q('#payresult p'), '#7ee0c3');
  });

  // The eight lines: real output of curl on the published demo page.
  const cmd = `curl -s ${SITE}demo/integrate.html | sed -n '/<div id="blendin">/,$p'`;
  const out = execFileSync('/bin/sh', ['-c', cmd], { timeout: 40000 }).toString().trimEnd();
  console.log(out);
  if (out.split('\n').length !== 8) throw new Error('not 8 lines');
  await send('Page.navigate', { url: 'about:blank' }); await sleep(800);
  await js(`document.body.style.cssText='margin:0;background:#10131a;color:#e9edf5';const p=document.createElement('pre');p.style.cssText='margin:0;padding:60px 16px;font:11.5px/2.3 ui-monospace,Menlo,monospace;white-space:pre';const c=document.createElement('div');c.style.color='#7ee0c3';c.textContent='$ '+${JSON.stringify(cmd)};const o=document.createElement('div');o.style.marginTop='14px';o.textContent=${JSON.stringify(out)};p.append(c,o);document.body.append(p);1`);
  tag = `Real command output, ${today}`;
  if (await js('document.documentElement.scrollWidth > innerWidth')) throw new Error('code is cut off');
  await scene('s8-code', 'For wallets: copy four script files and add these eight lines of HTML.', 7);
  await open(SITE + 'demo/integrate.html');
  if (!await until(`/Counting public events up to/.test(document.getElementById('blendin').textContent)`, 110)) throw new Error('integrate live read failed');
  tag = `Live demo page, ${today}: no wallet, no transaction`;
  if (!/^Be careful/.test(await js(`document.querySelector('#blendin .verdict').textContent`))) throw new Error('widget verdict changed');
  await scene('s9-widget', 'Those lines running. Not told when or what you put in, it says "Be careful".', 6.5, async () => {
    await outline(q('#blendin .verdict'), '#7a5300');
  });
  await open(SITE);
  await until(`/^Counting/.test(document.getElementById('livenote')?.textContent || '')`, 110);
  tag = `BlendIn live site, ${today}`;
  await scene('s10-limits', 'Limits: hints, not a guarantee. We have not made a real AnomaPay payment.', 6.5, async () => {
    await js(`scrollTo(0, document.body.scrollHeight - innerHeight - 480)`);
    await scrollTo(`document.querySelector('main section:last-of-type')`, 40);
  });
  await js(`scrollTo(0,0)`);
  await scene('s11-end', 'Try BlendIn, no wallet needed: chenyiheng162-byte.github.io/blendin', 4);

  writeFileSync(TMP + '/concat.txt', frames.map((f) => `file '${f.file}'\nduration ${f.secs.toFixed(3)}`).join('\n') + `\nfile '${frames.at(-1).file}'\n`);
  execFileSync(process.env.FFMPEG || 'ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', TMP + '/concat.txt',
    '-vf', 'scale=1280:720:flags=lanczos,fps=10,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-threads', '2',
    '-an', '-map_metadata', '-1', '-movflags', '+faststart', target_file], { stdio: 'inherit' });
  console.log('total', clock.toFixed(1), 'seconds');
  ws.close();
} catch (e) { console.error(e); process.exitCode = 1; }
finally { clearTimeout(watchdog); const gone = new Promise((r) => chrome.once('exit', r)); chrome.kill(); await gone; rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
