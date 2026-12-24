// Narrated pitch video: drive the real page in headless Chrome, capture each step, encode with scripts/encode.swift.
// Usage: node scripts/video.mjs out.mp4   (macOS: uses `say` for a synthetic voice, written to files, never played)
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const out = resolve(process.argv[2] || 'pitch.mp4');
const tmp = mkdtempSync(join(tmpdir(), 'blendin-'));
const port = 20000 + (process.pid % 20000), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NARRATION = [
  'AnomaPay hides transfers in a shielded pool, but money going in and out is public. This page checks a withdrawal before you make it.',
  'Put in 137.42 and take out 137.42 two hours later, and the amount works like a serial number. BlendIn says it would stand out.',
  'It also offers other amounts that pass the same check. Change the amount to one of them, and wait two days.',
  'Now it blends in better. One more click copies the amount and opens AnomaPay. BlendIn never touches your funds.',
  'But send it back to the address you deposited from, and no amount can help. BlendIn asks where the money is going.',
  'Paying someone? Then do not withdraw at all. BlendIn checks their Pay Address or payment link with the official SDK, and makes an AnomaPay payment link, so the payment stays inside the pool.',
  'The numbers come from the forwarder contract on BNB Chain, from its first day. Scripts in the repository let you check them.',
  'The same check drops into a withdraw screen, before the confirm button. This screen is a demo: the official SDK makes the Pay Address, and nothing is settled.',
  'Simple heuristics with stated limits, not a privacy guarantee. An independent project for AnomaPay users.',
];
// The voice is made before the browser starts: `say` has stalled when run beside it.
const voices = NARRATION.map((text, i) => {
  const file = `${tmp}/n${i}.aiff`;
  const speak = () => execFileSync('say', ['-v', 'Samantha', '-r', '180', '-o', file, text.replace(/AnomaPay/g, 'Anoma Pay')], { timeout: 60000 });
  try { speak(); } catch { speak(); }
  return { file, secs: Number(/estimated duration: ([\d.]+)/.exec(execFileSync('afinfo', [file]).toString())[1]) };
});
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${tmp}/profile`,
  '--mute-audio', '--disable-gpu', '--no-first-run', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
try {
  let target;
  for (let i = 0; i < 80 && !target; i++) {
    await sleep(250);
    target = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((t) => t.type === 'page')).catch(() => null);
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const wait = new Map();
  ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { wait.get(m.id)(m); wait.delete(m.id); } };
  const send = (method, params = {}) => new Promise((ok, no) => { wait.set(++id, (m) => (m.error ? no(new Error(m.error.message)) : ok(m.result))); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 960, height: 540, deviceScaleFactor: 4 / 3, mobile: false });
  const open = async (file) => { await send('Page.navigate', { url: pathToFileURL(resolve(file)).href }); await sleep(1500); };

  const frames = [], audio = [], began = Date.now();
  let clock = 0, caption = '';
  const shot = async (secs) => {
    await js(`(()=>{let c=document.getElementById('cap');if(!c){c=document.createElement('div');c.id='cap';c.style.cssText='position:fixed;left:0;right:0;bottom:0;padding:12px 36px;background:rgba(0,0,0,.93);color:#fff;font:600 18px/1.35 system-ui;text-align:center;z-index:9';document.body.append(c)}c.textContent=${JSON.stringify(caption)};document.body.style.paddingBottom='400px'})()`);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    const file = `${tmp}/${frames.length}.png`;
    writeFileSync(file, Buffer.from(data, 'base64'));
    frames.push({ file, at: clock });
    clock += secs;
  };
  const scrollTo = async (selector, offset = 20) => {
    const [from, to] = await js(`[scrollY, Math.max(0, scrollY + document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().top - ${offset})]`);
    for (let i = 1; i <= 6; i++) { await js(`scrollTo(0, ${from + ((to - from) * i) / 6})`); await shot(0.1); }
  };
  const outline = async (selector) => js(`document.querySelector(${JSON.stringify(selector)}).style.outline='3px solid #fff'`);
  const plain = async (selector) => js(`document.querySelector(${JSON.stringify(selector)}).style.outline=''`);
  const type = async (field, value) => {
    await outline('#' + field);
    for (let i = 0; i <= value.length; i++) { await js(`document.getElementById('${field}').value=${JSON.stringify(value.slice(0, i))}`); await shot(i ? 0.18 : 0.3); }
    await plain('#' + field);
  };
  const choose = async (field, value) => {
    await outline('#' + field); await shot(0.4);
    await js(`(()=>{const e=document.getElementById('${field}');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await shot(0.8); await plain('#' + field);
  };
  const click = async (selector) => { await outline(selector); await shot(0.6); await js(`document.querySelector(${JSON.stringify(selector)}).click()`); await plain(selector); await shot(0.3); };
  // One scene: the narration starts with it, and it lasts at least as long as the voice.
  const scene = async (actions) => {
    const { file, secs } = voices[audio.length];
    caption = NARRATION[audio.length];
    const start = clock;
    audio.push({ file, at: start + 0.2 });
    await actions();
    console.log(`scene ${audio.length}: ${frames.length} frames, ${Math.round((Date.now() - began) / 1000)} s`);
    await shot(Math.max(1.5, start + secs + 0.7 - clock));
  };

  await open('index.html');
  await scene(async () => {});
  await scene(async () => {
    await scrollTo('#examples', 60);
    await click('[data-example="odd"]');
    await scrollTo('#withdraw', 40);
    await scrollTo('#result', 10);
  });
  await scene(async () => {
    await js(`document.getElementById('result').querySelectorAll('ul')[1].scrollIntoView({block:'center'})`);
    await shot(2.5);
    const better = await js(`String(window.BlendIn.suggest(BLENDIN_DATA.events,{token:'USDT',destination:'new',withdraw:137.42,deposit:137.42},BLENDIN_DATA.toTs)[0].parts[0])`);
    await scrollTo('#token', 40);
    await type('withdraw', better);
    await type('deposit', '');
    await type('hours', '48');
    await click('#go');
    await scrollTo('#result', 120);
  });
  await scene(async () => {
    await outline('#result a.btn');
  });
  await scene(async () => {
    await plain('#result a.btn');
    await scrollTo('#token', 40);
    await choose('destination', 'same');
    await click('#go');
    await scrollTo('#result', 120);
  });
  await scene(async () => {
    await scrollTo('#paying', 10);
    // A throwaway address typed in as if it were real, so the link buttons show. Nothing is opened.
    await js(`document.getElementById('payee').value=window.AnomaDemo.payAddress()`);
    await type('payamount', '12.5');
    await click('#paycheck');
    await scrollTo('#payamount', 40);
    await shot(2);
  });
  await scene(async () => {
    await scrollTo('#window', 70);
    await shot(3);
    await scrollTo('#match', 30);
  });
  await open('demo/withdraw.html');
  await scene(async () => {
    await shot(2);
    await scrollTo('#withdraw', 90);
    await choose('destination', 'new');
    await scrollTo('#result', 10);
    await shot(2);
    await scrollTo('#confirm', 330);
  });
  await scene(async () => {
    await open('index.html');
    await scrollTo('section:last-of-type', 60);
  });

  writeFileSync(`${tmp}/manifest.json`, JSON.stringify({ width: 1280, height: 720, duration: clock, frames, audio }));
  execFileSync('swift', [resolve('scripts/encode.swift'), `${tmp}/manifest.json`, out], { stdio: 'inherit' });
  if (process.env.FRAMES) frames.forEach((f, i) => writeFileSync(`${process.env.FRAMES}/${String(i).padStart(3, '0')}.png`, execFileSync('cat', [f.file], { maxBuffer: 1e8 })));
  ws.close();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  const gone = new Promise((r) => chrome.once('exit', r));
  chrome.kill();
  await gone;
  rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
