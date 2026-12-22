// Silent captioned pitch video: real page in headless Chrome, screenshots joined with ffmpeg.
// Usage: FFMPEG=/path/to/ffmpeg node scripts/video.mjs out.mp4
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const out = resolve(process.argv[2] || 'pitch.mp4');
const tmp = mkdtempSync(join(tmpdir(), 'blendin-'));
const port = 9391, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
  const js = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.text); return r.result.value; };
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 960, height: 540, deviceScaleFactor: 2, mobile: false });
  await send('Page.navigate', { url: pathToFileURL(resolve('index.html')).href });
  await sleep(1500);
  const fill = (w, d, h) => `document.getElementById('token').value='USDT';document.getElementById('withdraw').value='${w}';document.getElementById('deposit').value='${d}';document.getElementById('hours').value='${h}';document.getElementById('go').click()`;
  const top = (i) => `window.scrollTo(0,document.querySelectorAll('section')[${i}].offsetTop-20)`;
  const scenes = [
    ['window.scrollTo(0,0)', 8, 'AnomaPay hides transfers inside a shielded pool. Deposits and withdrawals are still public.'],
    [top(0), 6, 'BlendIn checks a withdrawal before you make it. No wallet, nothing leaves your browser.'],
    [fill('137.42', '137.42', '2') + ';' + top(0) + ';window.scrollBy(0,150)', 11, 'Take out 137.42 two hours after putting in 137.42, and the amount works like a serial number.'],
    [fill('1', '', '') + ';' + top(0) + ';window.scrollBy(0,150)', 8, 'Even a round 1 USDT had very few withdrawing accounts in this window. The crowd is still small.'],
    [top(1), 10, 'How big is the crowd? Real AnomaPay forwarder events on BNB Chain. Addresses are never shown.'],
    ["window.scrollTo(0,document.getElementById('match').offsetTop-40)", 10, 'Amounts other people use, and how many withdrawals match exactly one earlier deposit.'],
    [top(2), 10, 'Plain words: what the chain sees, and what the proving service sees.'],
    [top(3), 7, 'Simple heuristics with stated limits. An independent project, built for AnomaPay users.'],
  ];
  let list = '';
  for (const [i, [action, secs, caption]] of scenes.entries()) {
    await js(action);
    await js(`(()=>{let c=document.getElementById('cap');if(!c){c=document.createElement('div');c.id='cap';c.style.cssText='position:fixed;left:0;right:0;bottom:0;padding:14px 40px;background:rgba(0,0,0,.92);color:#fff;font:600 19px/1.35 system-ui;text-align:center;z-index:9';document.body.append(c)}c.textContent=${JSON.stringify(caption)};document.body.style.paddingBottom='400px'})()`);
    await sleep(300);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(`${tmp}/${i}.png`, Buffer.from(data, 'base64'));
    list += `file '${tmp}/${i}.png'\nduration ${secs}\n`;
    if (process.env.FRAMES) writeFileSync(`${process.env.FRAMES}/${i}.png`, Buffer.from(data, 'base64'));
  }
  list += `file '${tmp}/${scenes.length - 1}.png'\n`;
  writeFileSync(`${tmp}/list.txt`, list);
  execFileSync(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', `${tmp}/list.txt`, '-vf', 'fps=10,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-movflags', '+faststart', out]);
  console.log('wrote', out);
  ws.close();
} finally {
  chrome.kill();
  await sleep(500);
  rmSync(tmp, { recursive: true, force: true });
}
