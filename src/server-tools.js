import baseVariant from '@jitl/quickjs-wasmfile-release-sync';
import wasm from './quickjs.wasm';
import { newQuickJSWASMModuleFromVariant, newVariant, shouldInterruptAfterDeadline } from 'quickjs-emscripten-core';

export { extractText } from './extract.js';

let quick;
/** 通信もファイルも無い小さなJavaScript環境で計算する。 */
export async function runCode(code) {
  quick ||= newQuickJSWASMModuleFromVariant(newVariant(baseVariant, { wasmModule: wasm }));
  const vm = (await quick).newContext(), out = [];
  vm.runtime.setMemoryLimit(32 * 1024 * 1024); vm.runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + 5000));
  try {
    const log = vm.newFunction('__log', s => { out.push(vm.getString(s)); }); vm.setProp(vm.global, '__log', log); log.dispose();
    const src = `const __show=v=>typeof v==='string'?v:(()=>{try{return JSON.stringify(v,null,1)??String(v)}catch{return String(v)}})();
var console={};for(const k of ['log','info','warn','error'])console[k]=(...a)=>__log(a.map(__show).join(' '));
(async()=>{${code}\n})().then(r=>{if(r!==undefined)__log('=> '+__show(r))},e=>__log('エラー: '+e));0`;
    const r = vm.evalCode(src);
    if (r.error) { const e = vm.dump(r.error); r.error.dispose(); out.push('エラー: ' + (e?.message || JSON.stringify(e))); } else r.value.dispose();
    const jobs = vm.runtime.executePendingJobs(10000);
    if (jobs.error) { out.push('エラー: ' + (vm.dump(jobs.error)?.message || '実行できませんでした')); jobs.error.dispose(); }
    return out.join('\n').slice(0, 20000) || '(出力なし)';
  } finally { try { vm.dispose(); } catch { quick = null; } }
}
