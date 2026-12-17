import { getRayfinClient, type AppClient } from '@/lib/rayfin-client';

export interface RequestRow {
  id: string;
  title: string;
  notes: string;
  done: boolean;
  createdAt: string;
}
export interface SalesRow {
  month: string;
  channel: string;
  orders: number;
  amount: number;
}
export type StoredFiles = Awaited<ReturnType<AppClient['storage']['Attachment']['list']>>['items'];

export async function listRequests(): Promise<{ items: RequestRow[]; hasMore: boolean }> {
  const page = await (await getRayfinClient()).data.Item
    .select(['id', 'title', 'notes', 'done', 'createdAt'])
    .orderBy({ createdAt: 'desc', id: 'asc' }).first(50).executePaginated();
  const items = page.items.map((row) => {
    if (row.done !== true && row.done !== false && row.done !== 'true' && row.done !== 'false') {
      throw new Error('DBから不正な状態を受信しました。');
    }
    return {
      id: row.id, title: row.title, notes: row.notes ?? '',
      done: row.done === true || row.done === 'true',
      createdAt: new Date(row.createdAt).toISOString(),
    };
  });
  return { items, hasMore: page.hasNextPage };
}

export async function listSales(year: number): Promise<SalesRow[]> {
  if (![2024, 2025, 2026].includes(year)) throw new Error('分析年は2024〜2026年を指定してください。');
  const page = await (await getRayfinClient()).connectors.coffee.ContosoMonthlySales
    .select(['month', 'channel', 'orderCount', 'totalSales'])
    .where({ year: { eq: year } })
    .orderBy({ month: 'asc', channel: 'asc' }).first(1000).executePaginated();
  if (page.hasNextPage) throw new Error('分析行が1000件を超えました。集計テーブルを確認してください。');
  return page.items.map((row) => {
    if (!row.month || !row.channel || row.orderCount == null || row.totalSales == null ||
        !Number.isFinite(Number(row.totalSales)) || !Number.isInteger(Number(row.orderCount))) {
      throw new Error('分析データに欠落または不正な数値があります。Notebookを確認してください。');
    }
    return { month: row.month, channel: row.channel, orders: Number(row.orderCount), amount: Number(row.totalSales) };
  });
}

export async function listFiles(): Promise<{ items: StoredFiles; hasMore: boolean }> {
  const page = await (await getRayfinClient()).storage.Attachment.list('', { limit: 50 });
  return { items: page.items, hasMore: Boolean(page.continuation) };
}

export async function downloadFile(path: string) {
  const result = await (await getRayfinClient()).storage.Attachment.download(path);
  const blob = await new Response(result.stream).blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = path;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
