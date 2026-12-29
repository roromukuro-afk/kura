// 専用の一時プロファイルでEdgeを起動し、PWAとして導入できるかと、サーバー停止時に画面が開くかを確かめる
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const dir = mkdtempSync(join(tmpdir(), 'kura-edge-')), url = process.argv[2] || 'http://127.0.0.1:8798/';
const p = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', '--remote-debugging-port=9377', `--user-data-dir=${dir}`, '--no-first-run', 'about:blank']);
const wait = ms => new Promise(r => setTimeout(r, ms));
try {
  let t; for (let i = 0; i < 40 && !t; i++) { await wait(250); t = await fetch('http://127.0.0.1:9377/json').then(r => r.json()).then(l => l.find(x => x.type === 'page')).catch(() => null); }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => (ws.onopen = r));
  let n = 0; const pend = {}; ws.onmessage = e => { const m = JSON.parse(e.data); pend[m.id]?.(m.result); };
  const cmd = (method, params = {}) => new Promise(r => { pend[++n] = r; ws.send(JSON.stringify({ id: n, method, params })); });
  const js = async expression => (await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
  await cmd('Network.enable'); await cmd('Page.enable'); await cmd('Page.navigate', { url }); await wait(3000);
  console.log('service worker:', await js('Promise.race([navigator.serviceWorker.ready.then(r=>r.active.state),new Promise(r=>setTimeout(()=>r("登録なし"),8000))])'));
  console.log('導入の妨げ:', JSON.stringify((await cmd('Page.getInstallabilityErrors')).installabilityErrors));
  await cmd('Page.reload'); await wait(1500);
  await cmd('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await cmd('Page.reload'); await wait(2000);
  console.log('オフラインの画面:', await js('document.title + " / " + (document.getElementById("dialog-body")?.innerText || "")'));
  await cmd('Browser.close');
} finally { p.kill(); await wait(800); try { rmSync(dir, { recursive: true, force: true }); } catch { /* 使用中なら残る */ } }
process.exit(0);
