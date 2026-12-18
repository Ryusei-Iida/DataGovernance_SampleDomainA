export function encodePcmWav(samples: Float32Array): ArrayBuffer {
  if (!samples.length || samples.length > 480000) {
    throw new Error('音声は30秒以内で録音してください。');
  }
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const write = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  write(0, 'RIFF'); view.setUint32(4, buffer.byteLength - 8, true);
  write(8, 'WAVE'); write(12, 'fmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true); view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  write(36, 'data'); view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) => {
    if (!Number.isFinite(sample)) throw new Error('音声サンプルが不正です。');
    const clipped = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + i * 2, clipped * (clipped < 0 ? 32768 : 32767), true);
  });
  return buffer;
}

export interface PcmRecording {
  stop(): Promise<string>;
  dispose(): void;
}

const captureProcessor = `
class PcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.stopped = false;
    this.port.onmessage = () => {
      this.stopped = true;
      this.port.postMessage('stopped');
    };
  }
  process(inputs) {
    if (this.stopped) return false;
    const channels = inputs[0];
    if (channels.length) {
      const mono = new Float32Array(channels[0].length);
      for (const channel of channels) {
        for (let i = 0; i < mono.length; i++) mono[i] += channel[i] / channels.length;
      }
      this.port.postMessage(mono, [mono.buffer]);
    }
    return true;
  }
}
registerProcessor('pcm-capture', PcmCapture);
`;

export async function startPcmRecording(
  stream: MediaStream, onError: (error: Error) => void
): Promise<PcmRecording> {
  const context = new AudioContext({ sampleRate: 16000 });
  const moduleUrl = URL.createObjectURL(new Blob([captureProcessor], { type: 'text/javascript' }));
  let node: AudioWorkletNode | undefined;
  let source: MediaStreamAudioSourceNode | undefined;
  let disposed = false;
  let stopping = false;
  let failure: Error | null = null;
  let flush: (() => void) | undefined;
  const chunks: Float32Array[] = [];
  let sampleCount = 0;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    source?.disconnect();
    node?.disconnect();
    if (node) { node.port.onmessage = null; node.port.close(); }
    stream.getTracks().forEach((track) => track.stop());
    flush?.();
    if (context.state !== 'closed') {
      void context.close().catch(() => console.error('AudioContext cleanup failed'));
    }
  };
  const fail = (message: string) => {
    failure = new Error(message);
    dispose();
    onError(failure);
  };
  try {
    await context.audioWorklet.addModule(moduleUrl);
    node = new AudioWorkletNode(context, 'pcm-capture');
    node.port.onmessage = (event: MessageEvent<unknown>) => {
      if (event.data === 'stopped') { flush?.(); return; }
      if (!(event.data instanceof Float32Array)) {
        fail('録音データの形式が不正です。録音をやり直してください。');
        return;
      }
      sampleCount += event.data.length;
      if (sampleCount > context.sampleRate * 30) {
        fail('音声は30秒以内で録音してください。');
        return;
      }
      chunks.push(event.data);
    };
    node.onprocessorerror = () => fail('録音処理に失敗しました。録音をやり直してください。');
    source = context.createMediaStreamSource(stream);
    source.connect(node);
    node.connect(context.destination);
    await context.resume();
    return {
      dispose,
      async stop() {
        if (failure) throw failure;
        if (disposed || stopping) throw new Error('録音はすでに停止しています。');
        stopping = true;
        try {
          // The acknowledgement follows all pending PCM messages on the same port.
          await new Promise<void>((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error('録音の停止がタイムアウトしました。')), 2000);
            flush = () => { clearTimeout(timeout); resolve(); };
            node?.port.postMessage('stop');
          });
          if (failure) throw failure;
          if (disposed) throw new Error('録音が取り消されました。');
          if (!sampleCount) throw new Error('音声を取得できませんでした。マイクを確認してください。');
          const samples = new Float32Array(sampleCount);
          let offset = 0;
          for (const chunk of chunks) { samples.set(chunk, offset); offset += chunk.length; }
          let mono = samples;
          if (context.sampleRate !== 16000) {
            const offline = new OfflineAudioContext(1, Math.ceil(sampleCount / context.sampleRate * 16000), 16000);
            const buffer = offline.createBuffer(1, sampleCount, context.sampleRate);
            buffer.copyToChannel(samples, 0);
            const input = offline.createBufferSource();
            input.buffer = buffer; input.connect(offline.destination); input.start();
            mono = (await offline.startRendering()).getChannelData(0);
          }
          const bytes = new Uint8Array(encodePcmWav(mono));
          let binary = '';
          for (const byte of bytes) binary += String.fromCharCode(byte);
          return btoa(binary);
        } finally {
          dispose();
        }
      },
    };
  } catch (error) {
    dispose();
    throw error;
  } finally {
    URL.revokeObjectURL(moduleUrl);
  }
}
