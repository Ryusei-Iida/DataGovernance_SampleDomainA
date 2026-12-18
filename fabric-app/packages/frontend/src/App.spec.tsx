import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodePcmWav, startPcmRecording } from '@/lib/speech';
import { validateRequest } from '@rayfin-app/shared';

const api = vi.hoisted(() => ({
  listRequests: vi.fn(),
  listFiles: vi.fn(),
  listSales: vi.fn(),
  save: vi.fn(),
  chat: vi.fn(),
}));
vi.mock('@/hooks/use-theme', () => ({ useAppTheme: () => ({ isDark: false, toggleTheme: vi.fn() }) }));
vi.mock('@/services/demo.service', () => ({
  listRequests: api.listRequests, listFiles: api.listFiles, listSales: api.listSales,
  downloadFile: vi.fn(),
}));
vi.mock('@/lib/rayfin-client', () => ({
  getRayfinClient: async () => ({
    functions: { saveRequest: { invoke: api.save }, chat: { invoke: api.chat } },
  }),
}));
import App from '@/App';

beforeEach(() => {
  vi.clearAllMocks();
  api.listRequests.mockResolvedValue({ items: [], hasMore: false });
  api.listFiles.mockResolvedValue({ items: [], hasMore: false });
  api.listSales.mockResolvedValue([]);
});

afterEach(() => vi.unstubAllGlobals());

describe('Fabric demo', () => {
  it('renders service paths and reports source failure without fabricated figures', async () => {
    api.listSales.mockRejectedValue(new Error('unavailable'));
    render(<App />);
    expect(await screen.findByText(/Lakehouseに接続できません/)).toBeVisible();
    expect(screen.getByRole('heading', { name: 'データから、業務を動かす。' })).toBeVisible();
    expect(screen.getByText('Database / Rayfin DB')).toBeVisible();
    expect(screen.queryByText('￥0')).toBeNull();
  });

  it('retains form input and displays failure when the function rejects a save', async () => {
    api.save.mockRejectedValue(new Error('保存を拒否しました'));
    render(<App />);
    await screen.findByText(/依頼はまだありません/);
    fireEvent.change(screen.getByLabelText('件名'), { target: { value: '販促の依頼' } });
    fireEvent.click(screen.getByRole('button', { name: '依頼を登録' }));
    expect(await screen.findByText('保存を拒否しました')).toBeVisible();
    expect(screen.getByLabelText('件名')).toHaveValue('販促の依頼');
  });

  it('does not write an AI proposal until the user confirms it', async () => {
    api.chat.mockResolvedValue({
      ok: true, message: '提案しました', action: 'create-request',
      title: 'ポスター作成', notes: '店舗向け', year: 0,
    });
    api.save.mockResolvedValue({ id: 'saved-id' });
    render(<App />);
    await screen.findByText(/依頼はまだありません/);
    fireEvent.change(screen.getByLabelText('メッセージ'), { target: { value: 'ポスター作成を登録' } });
    fireEvent.click(screen.getByRole('button', { name: '送信' }));
    const confirmation = await screen.findByRole('button', { name: '確認して保存' });
    expect(api.save).not.toHaveBeenCalled();
    fireEvent.click(confirmation);
    await waitFor(() => expect(api.save).toHaveBeenCalledTimes(1));
    expect(api.save).toHaveBeenCalledWith(expect.objectContaining({ title: 'ポスター作成', isNew: true }));
  });
});

describe('input and audio boundaries', () => {
  function audioHost() {
    const track = { stop: vi.fn() };
    const stream = { getTracks: () => [track] };
    const close = vi.fn().mockResolvedValue(undefined);
    const disconnect = vi.fn();
    const addModule = vi.fn().mockResolvedValue(undefined);
    const port: {
      onmessage: ((event: MessageEvent<unknown>) => void) | null;
      postMessage: ReturnType<typeof vi.fn>;
      close: ReturnType<typeof vi.fn>;
    } = { onmessage: null, postMessage: vi.fn(), close: vi.fn() };
    port.postMessage.mockImplementation(() => {
      port.onmessage?.(new MessageEvent('message', { data: 'stopped' }));
    });
    vi.stubGlobal('AudioContext', class {
      state = 'running';
      sampleRate = 16000;
      destination = {};
      audioWorklet = { addModule };
      close = close;
      resume = vi.fn().mockResolvedValue(undefined);
      createMediaStreamSource = vi.fn(() => ({ connect: vi.fn(), disconnect }));
    });
    vi.stubGlobal('AudioWorkletNode', class {
      port = port;
      connect = vi.fn();
      disconnect = disconnect;
    });
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:pcm-test'), revokeObjectURL: vi.fn() });
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => stream } });
    return { track, close, port, addModule };
  }

  it('captures PCM without decoding a compressed recording and flushes before releasing the mic', async () => {
    const host = audioHost();
    const onError = vi.fn();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const recording = await startPcmRecording(stream, onError);
    host.port.onmessage?.(new MessageEvent('message', { data: new Float32Array([-1, 0, 1]) }));
    const base64 = await recording.stop();
    const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    const wav = new DataView(bytes.buffer);
    expect(wav.getUint32(24, true)).toBe(16000);
    expect(wav.getUint32(40, true)).toBe(6);
    expect(wav.getInt16(44, true)).toBe(-32768);
    expect(host.port.postMessage).toHaveBeenCalledWith('stop');
    expect(host.track.stop).toHaveBeenCalledTimes(1);
    expect(host.close).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
    recording.dispose();
    expect(host.track.stop).toHaveBeenCalledTimes(1);
  });

  it('releases the mic when PCM setup fails and rejects an empty capture', async () => {
    const host = audioHost();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    host.addModule.mockRejectedValueOnce(new Error('worklet unavailable'));
    await expect(startPcmRecording(stream, vi.fn())).rejects.toThrow('worklet unavailable');
    expect(host.track.stop).toHaveBeenCalledTimes(1);
    const empty = await startPcmRecording(stream, vi.fn());
    await expect(empty.stop()).rejects.toThrow('音声を取得できませんでした');
    expect(host.track.stop).toHaveBeenCalledTimes(2);
  });

  it('validates trimmed request limits', () => {
    expect(validateRequest('  依頼  ', ' 内容 ')).toEqual({ title: '依頼', notes: '内容' });
    expect(() => validateRequest(' ', '')).toThrow();
    expect(() => validateRequest('a'.repeat(201), '')).toThrow();
    expect(() => validateRequest('依頼', 'a'.repeat(2001))).toThrow();
  });

  it('encodes clipped mono PCM and enforces the duration limit', () => {
    const wav = new DataView(encodePcmWav(new Float32Array([-2, 0, 2])));
    expect(wav.getUint32(24, true)).toBe(16000);
    expect(wav.getUint32(40, true)).toBe(6);
    expect(wav.getInt16(44, true)).toBe(-32768);
    expect(wav.getInt16(48, true)).toBe(32767);
    expect(() => encodePcmWav(new Float32Array(480001))).toThrow();
    expect(() => encodePcmWav(new Float32Array([NaN]))).toThrow();
  });
});
