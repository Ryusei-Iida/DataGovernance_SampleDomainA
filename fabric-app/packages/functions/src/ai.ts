import type { ChatResult, SpeechResult } from '@rayfin-app/shared';
import { validateRequest } from '@rayfin-app/shared';

const modelEndpoint =
  'https://learn-genai-foundry-resource-01.services.ai.azure.com/openai/v1/responses';

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function chatFailure(message: string): ChatResult {
  return { ok: false, message, action: 'none', title: '', notes: '', year: 0 };
}

export async function askModel(message: string, key: string): Promise<ChatResult> {
  if (!message.trim() || message.length > 6000) {
    return chatFailure('チャットは空欄にせず、履歴を含め6000文字以内にしてください。');
  }
  let response: Response;
  try {
    response = await fetch(modelEndpoint, {
      method: 'POST',
      headers: { 'api-key': key, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({
        model: 'iida-gpt-6-luna',
        store: false,
        max_output_tokens: 1200,
        parallel_tool_calls: false,
        instructions:
          'あなたはContoso Coffeeのデモ用業務エージェントです。日本語で簡潔に回答します。' +
          '登録依頼にはpropose_requestを使います。保存はまだ実行せず、ユーザー確認が必要です。' +
          '売上分析の表示依頼にはshow_salesを使います。データは2024〜2026年の架空データです。' +
          '売上金額や登録完了を推測・捏造してはいけません。分析はアプリがコネクタで実データを取得して表示します。' +
          '質問と無関係な操作を実行せず、情報が足りない登録依頼には件名を質問してください。',
        input: message,
        tools: [
          {
            type: 'function',
            name: 'propose_request',
            description: '業務依頼の登録内容を提案する。まだ保存しない。',
            strict: true,
            parameters: {
              type: 'object',
              properties: {
                title: { type: 'string', description: '1〜200文字の件名' },
                notes: { type: 'string', description: '2000文字以内の詳細' },
              },
              required: ['title', 'notes'],
              additionalProperties: false,
            },
          },
          {
            type: 'function',
            name: 'show_sales',
            description: '指定年の実売上分析をLakehouseコネクタから表示する。',
            strict: true,
            parameters: {
              type: 'object',
              properties: { year: { type: 'integer', enum: [2024, 2025, 2026] } },
              required: ['year'],
              additionalProperties: false,
            },
          },
        ],
      }),
    });
  } catch (error) {
    if (error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name)) {
      return chatFailure('Foundryの応答がタイムアウトしました。少し待って再送してください。');
    }
    console.error('Foundry network request failed');
    return chatFailure('Foundryに接続できません。ネットワーク・接続先を確認してください。');
  }
  if (!response.ok) {
    return chatFailure(
      response.status === 401 || response.status === 403
        ? 'Foundryの認証に失敗しました。APIキーと接続先の権限を確認してください。'
        : `Foundryが要求を受け付けませんでした（HTTP ${response.status}）。モデルのデプロイ名・対応API・クォータを確認してください。`
    );
  }
  const text = await response.text();
  if (text.length > 256000) return chatFailure('Foundryの応答が上限を超えました。');
  let result: unknown;
  try {
    result = JSON.parse(text);
  } catch {
    return chatFailure('Foundryが有効なJSONを返しませんでした。');
  }
  if (!object(result) || !Array.isArray(result.output) || result.status !== 'completed') {
    return chatFailure('Foundryの生成が完了しませんでした。要求を短くして再送してください。');
  }
  const calls = result.output.filter(
    (item: unknown) => object(item) && item.type === 'function_call'
  );
  if (calls.length > 1) return chatFailure('一度に一つの操作を依頼してください。');
  const call: unknown = calls[0];
  if (object(call)) {
    if (typeof call.arguments !== 'string' || call.arguments.length > 8000) {
      return chatFailure('AIの操作引数を検証できませんでした。');
    }
    let args: unknown;
    try {
      args = JSON.parse(call.arguments);
    } catch {
      return chatFailure('AIの操作引数が有効なJSONではありません。');
    }
    if (object(args) && call.name === 'propose_request' &&
        typeof args.title === 'string' && typeof args.notes === 'string') {
      try {
        const request = validateRequest(args.title, args.notes);
        return {
          ok: true, message: '登録内容を提案しました。内容を確認して保存してください。',
          action: 'create-request', ...request, year: 0,
        };
      } catch {
        return chatFailure('AIの登録内容が入力制約を満たしませんでした。再度依頼してください。');
      }
    }
    if (object(args) && call.name === 'show_sales' &&
        typeof args.year === 'number' && [2024, 2025, 2026].includes(args.year)) {
      return {
        ok: true, message: `${args.year}年の売上分析をコネクタから取得します。`,
        action: 'show-sales', title: '', notes: '', year: args.year,
      };
    }
    return chatFailure('許可されていないAI操作または不正な引数を拒否しました。');
  }
  const messages: string[] = [];
  for (const item of result.output) {
    if (object(item) && item.type === 'message' && Array.isArray(item.content)) {
      for (const content of item.content) {
        if (object(content) && content.type === 'output_text' && typeof content.text === 'string') {
          messages.push(content.text);
        }
      }
    }
  }
  const answer = messages.join('\n').trim();
  if (!answer) return chatFailure('Foundryから表示できる回答がありませんでした。');
  return { ok: true, message: answer.slice(0, 2000), action: 'none', title: '', notes: '', year: 0 };
}

export async function recognizeSpeech(
  audioBase64: string, endpoint: string, key: string
): Promise<SpeechResult> {
  const failure = (message: string): SpeechResult => ({ ok: false, message, text: '' });
  if (!audioBase64 || audioBase64.length > 1400000 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(audioBase64) || audioBase64.length % 4 !== 0) {
    return failure('音声は30秒以内の16kHzモノラルPCM WAVを使用してください。');
  }
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return failure('SPEECH_ENDPOINTに有効なHTTPSエンドポイントを設定してください。');
  }
  const customEndpoint = /^[a-z0-9-]+\.cognitiveservices\.azure\.com$/i.test(url.hostname);
  const regionalEndpoint = /^[a-z0-9-]+\.stt\.speech\.microsoft\.com$/i.test(url.hostname);
  if (url.protocol !== 'https:' || (!customEndpoint && !regionalEndpoint) ||
      url.username || url.password || url.port || url.search || url.hash || url.pathname !== '/') {
    return failure('SpeechのHTTPSルートURL（<resource>.cognitiveservices.azure.com または <region>.stt.speech.microsoft.com）を設定してください。');
  }
  const audio = Buffer.from(audioBase64, 'base64');
  if (audio.length < 46 || audio.toString('ascii', 0, 4) !== 'RIFF' ||
      audio.toString('ascii', 8, 12) !== 'WAVE' || audio.toString('ascii', 12, 16) !== 'fmt ' ||
      audio.readUInt32LE(16) !== 16 || audio.readUInt16LE(20) !== 1 ||
      audio.readUInt16LE(22) !== 1 || audio.readUInt32LE(24) !== 16000 ||
      audio.readUInt16LE(34) !== 16 || audio.toString('ascii', 36, 40) !== 'data' ||
      audio.readUInt32LE(40) !== audio.length - 44 || audio.length > 960044) {
    return failure('16kHz・16bit・モノラル、30秒以内のPCM WAVが必要です。');
  }
  url.pathname = `${customEndpoint ? '/stt' : ''}/speech/recognition/conversation/cognitiveservices/v1`;
  url.searchParams.set('language', 'ja-JP');
  url.searchParams.set('format', 'simple');
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': key,
        'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000',
        Accept: 'application/json',
      },
      body: audio,
      signal: AbortSignal.timeout(12000),
    });
  } catch (error) {
    console.error(error instanceof Error && error.name === 'TimeoutError'
      ? 'Speech request timed out' : 'Speech network request failed');
    return failure('音声認識に接続できないか、タイムアウトしました。再試行してください。');
  }
  if (!response.ok) return failure(`Speechの呼び出しに失敗しました（HTTP ${response.status}）。キー・接続先を確認してください。`);
  const text = await response.text();
  if (text.length > 32000) return failure('Speechの応答が上限を超えました。');
  let result: unknown;
  try { result = JSON.parse(text); } catch { return failure('Speechの応答形式が不正です。'); }
  if (!object(result) || result.RecognitionStatus !== 'Success' ||
      typeof result.DisplayText !== 'string' || !result.DisplayText.trim()) {
    return failure('音声を認識できませんでした。マイクを確認し、もう一度話してください。');
  }
  return { ok: true, message: 'Azure AI Speechで音声を認識しました。送信前に内容を確認してください。', text: result.DisplayText.slice(0, 2000) };
}
