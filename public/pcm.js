// マイクの音を、16kHz・16ビットの細切れ(40ミリ秒ずつ)にして渡す。音の処理だけをする別の場所で動く
registerProcessor('pcm', class extends AudioWorkletProcessor {
  constructor() { super(); this.step = sampleRate / 16000; this.at = 0; this.sum = 0; this.n = 0; this.out = new Int16Array(640); this.k = 0; this.power = 0; }
  process([input]) {
    const x = input[0]; if (!x) return true;
    for (const v of x) {
      this.sum += v; this.n++; this.at++; if (this.at < this.step) continue; // 間引く前に平均して、高い音の混ざりを抑える
      const y = Math.max(-1, Math.min(1, this.sum / this.n)); this.at -= this.step; this.sum = this.n = 0; this.power += y * y; this.out[this.k++] = y * 32767;
      if (this.k === 640) { this.port.postMessage({ d: this.out.buffer, v: Math.sqrt(this.power / 640) }, [this.out.buffer]); this.out = new Int16Array(640); this.k = this.power = 0; }
    }
    return true;
  }
});
