import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { encodePcmWav } from '@/lib/speech';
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
