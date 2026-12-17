//-----------------------------------------------------------------------
// <copyright company="Microsoft Corporation">
//        Copyright (c) Microsoft Corporation.  All rights reserved.
//        Licensed under the MIT license. See LICENSE file in the project root for full license information.
// </copyright>
//-----------------------------------------------------------------------

import { useEffect, useRef, useState } from 'react';
import { Coffee, Database, FolderOpen, Mic, Moon, Sparkles, Sun } from 'lucide-react';
import { validateRequest, type ChatResult } from '@rayfin-app/shared';
import { getRayfinClient } from '@/lib/rayfin-client';
import { useAppTheme } from '@/hooks/use-theme';
import { audioToBase64 } from '@/lib/speech';
import {
  downloadFile, listFiles, listRequests, listSales,
  type RequestRow, type SalesRow, type StoredFiles,
} from '@/services/demo.service';

const button = 'rounded-lg bg-primary px-400 py-200 text-300 font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
const secondary = 'rounded-lg border bg-card px-300 py-200 text-300 hover:bg-accent disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
const input = 'w-full rounded-lg border bg-background px-300 py-200 text-300 focus-visible:outline-2 focus-visible:outline-ring';
const card = 'rounded-2xl border bg-card p-600 shadow-sm';
const yen = new Intl.NumberFormat('ja-JP', { style: 'currency', currency: 'JPY', maximumFractionDigits: 0 });
type Trace = { id: string; operation: string; route: string; ok: boolean; detail: string };
type Message = { id: string; role: 'user' | 'assistant'; text: string };

function Path({ children }: { children: string }) {
  return <p className="mt-200 text-200 leading-300 text-muted-foreground">{children}</p>;
}

function App() {
  const { isDark, toggleTheme } = useAppTheme();
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [files, setFiles] = useState<StoredFiles>([]);
  const [sales, setSales] = useState<SalesRow[]>([]);
  const [requestMore, setRequestMore] = useState(false);
  const [fileMore, setFileMore] = useState(false);
  const [errors, setErrors] = useState({ requests: '', files: '', sales: '' });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [traces, setTraces] = useState<Trace[]>([]);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [done, setDone] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [deletingFile, setDeletingFile] = useState<string | null>(null);
  const [year, setYear] = useState(2026);
  const [loadedYear, setLoadedYear] = useState<number | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [chat, setChat] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [proposal, setProposal] = useState<ChatResult | null>(null);
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const recordingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const alive = useRef(true);

  function trace(operation: string, route: string, ok: boolean, detail: string) {
    setTraces((rows) => [{ id: crypto.randomUUID(), operation, route, ok, detail }, ...rows].slice(0, 8));
  }

  async function attempt(operation: string, route: string, action: () => Promise<string>) {
    if (busyRef.current) {
      trace(operation, route, false, '別の処理が実行中です。完了後に操作してください。');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      const detail = await action();
      if (alive.current) trace(operation, route, true, detail);
    } catch (error) {
      console.error(`${operation} failed`);
      if (alive.current) trace(operation, route, false,
        error instanceof Error ? error.message.slice(0, 400) : '操作に失敗しました。認証・権限・ネットワークを確認してください。');
    } finally {
      busyRef.current = false;
      if (alive.current) setBusy(false);
    }
  }

  async function refreshRequests() {
    try {
      const result = await listRequests();
      setRequests(result.items); setRequestMore(result.hasMore);
      setErrors((state) => ({ ...state, requests: '' }));
    } catch {
      setErrors((state) => ({ ...state, requests: 'DBの再読込に失敗しました。認証・権限を確認して再読込してください。' }));
    }
  }

  async function refreshFiles() {
    try {
      const result = await listFiles();
      setFiles(result.items); setFileMore(result.hasMore);
      setErrors((state) => ({ ...state, files: '' }));
    } catch {
      setErrors((state) => ({ ...state, files: 'Storageの再読込に失敗しました。認証・権限を確認して再読込してください。' }));
    }
  }

  async function refreshSales(selectedYear: number) {
    try {
      const rows = await listSales(selectedYear);
      setSales(rows); setLoadedYear(selectedYear); setYear(selectedYear);
      setErrors((state) => ({ ...state, sales: '' }));
      return rows;
    } catch (error) {
      setErrors((state) => ({ ...state, sales: 'Lakehouseの読込に失敗しました。コネクタの権限・SQLメタデータ同期を確認してください。' }));
      throw error;
    }
  }

  useEffect(() => {
    alive.current = true;
    let cancelled = false;
    void Promise.allSettled([listRequests(), listFiles(), listSales(2026)]).then(([db, storage, analytics]) => {
      if (cancelled) return;
      const initialErrors = { requests: '', files: '', sales: '' };
      if (db.status === 'fulfilled') {
        setRequests(db.value.items); setRequestMore(db.value.hasMore);
      } else initialErrors.requests = 'DBに接続できません。認証・権限を確認してください。';
      if (storage.status === 'fulfilled') {
        setFiles(storage.value.items); setFileMore(storage.value.hasMore);
      } else initialErrors.files = 'Storageに接続できません。構成・権限を確認してください。';
      if (analytics.status === 'fulfilled') {
        setSales(analytics.value); setLoadedYear(2026);
      } else initialErrors.sales = 'Lakehouseに接続できません。コネクタ・SQL同期を確認してください。';
      setErrors(initialErrors); setLoading(false);
    });
    return () => {
      cancelled = true; alive.current = false;
      clearTimeout(recordingTimer.current);
      if (recorder.current) {
        recorder.current.onstop = null;
        if (recorder.current.state !== 'inactive') recorder.current.stop();
        recorder.current.stream.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  function resetForm() { setTitle(''); setNotes(''); setDone(false); setEditing(null); }

  async function saveRequest(requestTitle: string, requestNotes: string, requestDone: boolean, id: string | null) {
    const request = validateRequest(requestTitle, requestNotes);
    const result = await (await getRayfinClient()).functions.saveRequest.invoke({
      id: id ?? crypto.randomUUID(), ...request, done: requestDone, isNew: id === null,
    });
    await refreshRequests();
    return `DBに保存しました。ID: ${result.id}`;
  }

  async function sendChat() {
    const message = chat.trim();
    if (!message) throw new Error('チャットを入力してください。');
    const history = messages.slice(-4).map((item) => `${item.role}: ${item.text}`).join('\n');
    const result = await (await getRayfinClient()).functions.chat.invoke({
      message: `${history}\nuser: ${message}`,
    });
    if (!result.ok) throw new Error(result.message);
    setMessages((rows) => [...rows.slice(-9), { id: crypto.randomUUID(), role: 'user', text: message },
      { id: crypto.randomUUID(), role: 'assistant', text: result.message }]);
    setChat('');
    setProposal(result.action === 'create-request' ? result : null);
    if (result.action === 'show-sales') {
      const rows = await refreshSales(result.year);
      const total = rows.reduce((sum, row) => sum + row.amount, 0);
      setMessages((items) => [...items, {
        id: crypto.randomUUID(), role: 'assistant',
        text: `コネクタ実行結果: ${result.year}年・${rows.length}集計行・受注金額 ${yen.format(total)}。左の分析パネルに表示しました。`,
      }]);
      trace('AI分析ツール', 'Foundry → show_sales → Connector → Lakehouse', true, `${rows.length}行を取得`);
    }
    return result.message;
  }

  async function startRecording() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      throw new Error('このブラウザーは録音に対応していません。HTTPSでEdgeまたはChromeを使用してください。');
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const chunks: Blob[] = [];
    try {
      const media = new MediaRecorder(stream);
      recorder.current = media;
      media.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      media.onerror = () => {
        trace('録音', 'Microphone', false, '録音に失敗しました。マイクの権限を確認してください。');
        media.onstop = null;
        if (media.state !== 'inactive') media.stop();
        stream.getTracks().forEach((track) => track.stop());
        clearTimeout(recordingTimer.current); setRecording(false);
      };
      media.onstop = () => {
        clearTimeout(recordingTimer.current);
        stream.getTracks().forEach((track) => track.stop());
        setRecording(false);
        if (!alive.current) return;
        void attempt('音声認識', 'Microphone → Function → Azure AI Speech', async () => {
          const audioBase64 = await audioToBase64(new Blob(chunks, { type: media.mimeType }));
          const result = await (await getRayfinClient()).functions.transcribe.invoke({ audioBase64 });
          if (!result.ok) throw new Error(result.message);
          setChat(result.text);
          return result.message;
        });
      };
      media.start(); setRecording(true);
      recordingTimer.current = setTimeout(() => { if (media.state !== 'inactive') media.stop(); }, 25000);
    } catch (error) {
      stream.getTracks().forEach((track) => track.stop());
      throw error;
    }
    return '録音中です。25秒で自動停止します。停止後にAzure AI Speechへ送信します。';
  }

  const monthly = new Map<string, number>();
  sales.forEach((row) => monthly.set(row.month, (monthly.get(row.month) ?? 0) + row.amount));
  const highest = Math.max(1, ...monthly.values());
  const total = sales.reduce((sum, row) => sum + row.amount, 0);
  const orders = sales.reduce((sum, row) => sum + row.orders, 0);

  return (
    <main className="min-h-full bg-background px-400 py-600 text-300 leading-300 md:px-800">
      <div className="mx-auto max-w-7xl space-y-600">
        <header className="flex flex-wrap items-start justify-between gap-400 border-b pb-600">
          <div>
            <p className="flex items-center gap-200 font-semibold text-primary"><Coffee className="icon-size-400" /> CONTOSO COFFEE / FABRIC APP LAB</p>
            <h1 className="mt-300 font-heading text-hero-800 leading-hero-800">データから、業務を動かす。</h1>
            <p className="mt-300 text-muted-foreground">フォーム・ファイル・分析・AIを、実際のFabricサービスで体験するデモ。</p>
          </div>
          <button className={secondary} onClick={toggleTheme} aria-label="テーマを切り替える">
            {isDark ? <Sun className="icon-size-300" /> : <Moon className="icon-size-300" />}
          </button>
        </header>
        <div className="flex flex-wrap gap-200" aria-label="利用するサービス">
          {['Database / Rayfin DB', 'Storage / OneLake', 'Connector / Lakehouse', 'Function / UDF', 'AI / Foundry', 'Voice / Azure AI Speech'].map((service) =>
            <span key={service} className="rounded-full border bg-card px-300 py-200 text-200 font-semibold">{service}</span>)}
        </div>
        <p className="text-200 text-muted-foreground">Contoso Coffeeは架空データです。チャット・録音は指定Azure AIへ送信されます。デモ用の内容だけを入力してください。</p>
        {loading && <p role="status">Database・Storage・Lakehouseへ接続中…</p>}
        <div className="grid gap-600 lg:grid-cols-3">
          <div className="space-y-600 lg:col-span-2">
            <section className={card} aria-labelledby="requests-heading">
              <div className="flex items-center justify-between gap-300">
                <h2 id="requests-heading" className="flex items-center gap-200 text-500 font-semibold"><Database className="icon-size-400" />業務依頼を登録・編集</h2>
                <button className={secondary} disabled={busy} onClick={() => void refreshRequests()}>DB再読込</button>
              </div>
              <Path>保存: Form → Function / saveRequest → Database / Item（自分の行だけ）</Path>
              <form className="mt-400 space-y-300" onSubmit={(event) => {
                event.preventDefault();
                void attempt(editing ? '依頼編集' : '依頼登録', 'Form → Function → Database', async () => {
                  const detail = await saveRequest(title, notes, done, editing);
                  resetForm(); return detail;
                });
              }}>
                <label className="block">件名<input className={input} value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} required /></label>
                <label className="block">詳細<textarea className={input} value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={2000} rows={3} /></label>
                <div className="flex flex-wrap items-center gap-300">
                  <label className="flex items-center gap-200"><input type="checkbox" checked={done} onChange={(event) => setDone(event.target.checked)} />完了</label>
                  <button className={button} disabled={busy || !title.trim()}>{editing ? '変更を保存' : '依頼を登録'}</button>
                  {editing && <button type="button" className={secondary} disabled={busy} onClick={resetForm}>編集を取消</button>}
                </div>
              </form>
              {errors.requests && <p role="alert" className="mt-300 text-destructive">{errors.requests}</p>}
              {!loading && !errors.requests && !requests.length && <p className="mt-400 text-muted-foreground">依頼はまだありません。フォームまたはAIから登録してください。</p>}
              <ul className="mt-400 divide-y">
                {requests.map((row) => <li key={row.id} className="flex flex-wrap items-center justify-between gap-300 py-300">
                  <div className="min-w-0 flex-1"><p className="font-semibold">{row.title}<span className="ml-200 text-200 text-muted-foreground">{row.done ? '完了' : '未完了'}</span></p><p className="whitespace-pre-wrap break-words text-muted-foreground">{row.notes}</p><p className="text-200 text-muted-foreground">{new Date(row.createdAt).toLocaleString('ja-JP')}</p></div>
                  <button className={secondary} disabled={busy} onClick={() => { setEditing(row.id); setTitle(row.title); setNotes(row.notes); setDone(row.done); }}>編集</button>
                  {deleting === row.id ? <div className="flex items-center gap-200"><span>この依頼を削除しますか？</span><button className={secondary} disabled={busy} onClick={() => void attempt('依頼削除', 'Database / deleteItem', async () => {
                    await (await getRayfinClient()).data.Item.delete({ id: row.id });
                    if (editing === row.id) resetForm(); setDeleting(null); await refreshRequests(); return '削除しました。';
                  })}>削除を確定</button><button className={secondary} disabled={busy} onClick={() => setDeleting(null)}>取消</button></div> :
                    <button className={secondary} disabled={busy} onClick={() => setDeleting(row.id)}>削除</button>}
                </li>)}
              </ul>
              {requestMore && <p className="text-200 text-muted-foreground">最新50件のみ表示しています。</p>}
            </section>
            <section className={card} aria-labelledby="files-heading">
              <h2 id="files-heading" className="flex items-center gap-200 text-500 font-semibold"><FolderOpen className="icon-size-400" />非構造化データをアップロード</h2>
              <Path>File → Storage / Attachment → OneLake（最大10MB・本人だけが参照可能）</Path>
              <div className="mt-400 flex flex-wrap items-end gap-300">
                <label className="min-w-0 flex-1">画像・PDF・テキストなど<input ref={fileInput} type="file" className={input} onChange={(event) => setFile(event.target.files?.[0] ?? null)} /></label>
                <button className={button} disabled={busy || !file} onClick={() => void attempt('ファイル保存', 'Storage → OneLake', async () => {
                  if (!file || !file.size || file.size > 10 * 1024 * 1024) throw new Error('1バイト〜10MBのファイルを選択してください。');
                  const name = Array.from(file.name, (character) =>
                    character.charCodeAt(0) < 32 ? '-' : character
                  ).join('').replace(/[\\/]/g, '-').slice(0, 150);
                  const result = await (await getRayfinClient()).storage.Attachment.upload(`${crypto.randomUUID()}-${name}`, file);
                  setFile(null); if (fileInput.current) fileInput.current.value = '';
                  await refreshFiles(); return `保存しました。相関ID: ${result.correlationId}`;
                })}>アップロード</button>
                <button className={secondary} disabled={busy} onClick={() => void refreshFiles()}>Storage再読込</button>
              </div>
              {errors.files && <p role="alert" className="mt-300 text-destructive">{errors.files}</p>}
              {!loading && !errors.files && !files.length && <p className="mt-400 text-muted-foreground">ファイルはまだありません。</p>}
              <ul className="mt-400 divide-y">
                {files.map((item) => <li key={item.path} className="flex flex-wrap items-center gap-200 py-300">
                  <span className="min-w-0 flex-1 break-all">{item.path}<span className="ml-200 text-200 text-muted-foreground">{Math.ceil(item.size / 1024)} KB</span></span>
                  <button className={secondary} disabled={busy || item.status === 'Deleting'} onClick={() => void attempt('ファイル取得', 'Storage → OneLake / download', async () => { await downloadFile(item.path); return 'ダウンロードを開始しました。'; })}>ダウンロード</button>
                  {deletingFile === item.path ? <><span>完全に削除しますか？</span><button className={secondary} disabled={busy} onClick={() => void attempt('ファイル削除', 'Storage → OneLake / delete', async () => {
                    const result = await (await getRayfinClient()).storage.Attachment.delete(item.path);
                    if (!result.success) throw new Error('ファイルを削除できませんでした。再読込して確認してください。');
                    setDeletingFile(null); await refreshFiles(); return 'ファイルを削除しました。';
                  })}>削除を確定</button><button className={secondary} disabled={busy} onClick={() => setDeletingFile(null)}>取消</button></> :
                    <button className={secondary} disabled={busy || item.status === 'Deleting'} onClick={() => setDeletingFile(item.path)}>{item.status === 'Deleting' ? '削除中' : '削除'}</button>}
                </li>)}
              </ul>
              {fileMore && <p className="text-200 text-muted-foreground">最初の50件のみ表示しています。</p>}
            </section>
            <section className={card} aria-labelledby="sales-heading">
              <div className="flex flex-wrap items-center justify-between gap-300">
                <h2 id="sales-heading" className="text-500 font-semibold">Contoso Coffee / 受注分析</h2>
                <div className="flex items-center gap-200"><label>年<select className={input} value={year} onChange={(event) => setYear(Number(event.target.value))}>{[2024, 2025, 2026].map((value) => <option key={value}>{value}</option>)}</select></label><button className={button} disabled={busy} onClick={() => void attempt('分析取得', 'Connector / coffee → Lakehouse SQL endpoint', async () => {
                  const rows = await refreshSales(year); return `${year}年・${rows.length}行を取得しました。`;
                })}>分析を表示</button></div>
              </div>
              <Path>Connector / coffee → LH_ContosoCoffee → dbo.contoso_monthly_sales</Path>
              {errors.sales && <p role="alert" className="mt-300 text-destructive">{errors.sales}</p>}
              {!errors.sales && loadedYear !== null && <div className="mt-400 space-y-400">
                <p className="text-200 text-muted-foreground">表示中: {loadedYear}年 / 税込・送料込、返品・取消を含む全注文の金額</p>
                {sales.length ? <>
                  <div className="flex flex-wrap gap-600"><div><p>受注金額</p><p className="font-numeric text-hero-800">{yen.format(total)}</p></div><div><p>注文数</p><p className="font-numeric text-hero-800">{orders.toLocaleString('ja-JP')} 件</p></div></div>
                  <ul aria-label="月別受注金額" className="space-y-200">
                    {[...monthly].map(([month, amount]) => <li key={month} className="grid grid-cols-3 items-center gap-300">
                      <span>{month}</span><div className="h-200 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{ width: `${Math.max(0, amount / highest * 100)}%` }} /></div><span className="text-right font-numeric">{yen.format(amount)}</span>
                    </li>)}
                  </ul>
                  <details><summary className="cursor-pointer font-semibold">コネクタが返した集計行を見る（{sales.length}行）</summary><div className="mt-300 overflow-auto"><table className="w-full text-left"><thead><tr>{['月', 'チャネル', '件数', '金額'].map((label) => <th key={label} className="p-200">{label}</th>)}</tr></thead><tbody>{sales.map((row) => <tr key={`${row.month}-${row.channel}`} className="border-t"><td className="p-200">{row.month}</td><td className="p-200">{row.channel}</td><td className="p-200">{row.orders}</td><td className="p-200">{yen.format(row.amount)}</td></tr>)}</tbody></table></div></details>
                </> : <p>指定年のデータがありません。数値を補完せず空として表示しています。</p>}
              </div>}
            </section>
          </div>
          <aside className="space-y-600">
            <section className={card} aria-labelledby="chat-heading">
              <h2 id="chat-heading" className="flex items-center gap-200 text-500 font-semibold"><Sparkles className="icon-size-400" />業務エージェント</h2>
              <Path>Chat → Function / chat → Foundry / iida-gpt-6-luna → 検証済みツール</Path>
              <p className="mt-300 text-muted-foreground">「店舗の販促ポスター作成を依頼として登録」「2025年の受注分析を表示」</p>
              <div className="mt-400 space-y-300" aria-label="チャット履歴">
                {!messages.length && <p className="rounded-lg bg-muted p-300">自然言語で業務依頼や分析を指示してください。DBへの保存には確認が必要です。</p>}
                {messages.map((message) => <div key={message.id} className="rounded-lg bg-muted p-300"><p className="mb-100 text-200 font-semibold">{message.role === 'user' ? 'あなた' : 'エージェント / ツール結果'}</p><p className="whitespace-pre-wrap break-words">{message.text}</p></div>)}
              </div>
              {proposal && <div className="mt-400 rounded-lg border border-primary p-300">
                <h3 className="font-semibold">保存前の確認</h3><p className="mt-200">{proposal.title}</p><p className="whitespace-pre-wrap text-muted-foreground">{proposal.notes}</p><Path>確認 → Function / saveRequest → Database（まだ未保存）</Path>
                <div className="mt-300 flex gap-200"><button className={button} disabled={busy} onClick={() => void attempt('AI提案の保存', 'Confirm → Function → Database', async () => {
                  const detail = await saveRequest(proposal.title, proposal.notes, false, null);
                  setProposal(null); setMessages((rows) => [...rows, { id: crypto.randomUUID(), role: 'assistant', text: detail }]); return detail;
                })}>確認して保存</button><button className={secondary} disabled={busy} onClick={() => setProposal(null)}>提案を破棄</button></div>
              </div>}
              <form className="mt-400 space-y-300" onSubmit={(event) => { event.preventDefault(); void attempt('AIチャット', 'Function → Foundry', sendChat); }}>
                <label className="block">メッセージ<textarea className={input} rows={4} maxLength={2000} value={chat} onChange={(event) => setChat(event.target.value)} /></label>
                <div className="flex flex-wrap gap-200">
                  <button className={button} disabled={busy || recording || !chat.trim()}>送信</button>
                  <button type="button" className={secondary} disabled={busy} onClick={() => {
                    if (recording) { recorder.current?.stop(); } else { void attempt('録音開始', 'Microphone → PCM WAV', startRecording); }
                  }}><span className="flex items-center gap-200"><Mic className="icon-size-300" />{recording ? '録音停止' : '音声入力'}</span></button>
                </div>
                <p className="text-200 text-muted-foreground">音声は最大25秒。停止後にAzure AI Speechで文字化し、送信前に編集できます。Speechリソースとシークレットの設定が必要です。</p>
              </form>
            </section>
            <section className={card} aria-labelledby="trace-heading">
              <h2 id="trace-heading" className="text-400 font-semibold">いま、何が使われた？</h2>
              {busy && <p role="status" className="mt-300">サービスで処理中…</p>}
              {!traces.length && <p className="mt-300 text-muted-foreground">操作すると、実際の処理経路と結果がここに表示されます。</p>}
              <ol className="mt-300 space-y-300" aria-live="polite">
                {traces.map((entry) => <li key={entry.id} className="border-t pt-300">
                  <p className={entry.ok ? 'font-semibold' : 'font-semibold text-destructive'}>{entry.ok ? '成功' : '失敗'} / {entry.operation}</p><p className="mt-100 break-words text-200 text-primary">{entry.route}</p><p className="mt-100 break-words" role={entry.ok ? 'status' : 'alert'}>{entry.detail}</p>
                </li>)}
              </ol>
            </section>
          </aside>
        </div>
        <footer className="border-t py-400 text-200 text-muted-foreground">
          データ出典: <a className="underline" href="https://static.zenn.studio/permanent/contest/microsoft-fabric-2026/contoso-coffee-dummy-data.zip">Contoso Coffee dummy data</a>（CC BY 4.0）。月別集計は元CSVからNotebookで作成。登録情報・ファイルはFabricに永続化、チャット履歴は画面内のみ。
        </footer>
      </div>
    </main>
  );
}

export default App;
