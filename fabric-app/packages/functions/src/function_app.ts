import { UserDataFunctions, type RayfinContext } from '@microsoft/fabric-user-data-functions';
import { validateRequest } from '@rayfin-app/shared';
import type { UniversalAppSchema } from '@rayfin-app/shared';
import { askModel, recognizeSpeech } from './ai.js';

const udf = new UserDataFunctions();

udf.func(
  'saveRequest',
  async (
    id: string, title: string, notes: string, done: boolean, isNew: boolean,
    ctx: RayfinContext<UniversalAppSchema>
  ): Promise<{ id: string }> => {
    const request = validateRequest(title, notes);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) ||
        typeof done !== 'boolean' || typeof isNew !== 'boolean') {
      throw new Error('登録IDまたは入力形式が不正です。画面を更新してください。');
    }
    const data = ctx.getDataClient();
    if (isNew) {
      return await data.Item.create({
        id, ...request, done, createdAt: new Date(), owner_id: ctx.user.id,
      });
    }
    return await data.Item.update({ id }, { ...request, done });
  },
  []
);

udf.func(
  'chat',
  async (message: string, ctx: RayfinContext<UniversalAppSchema>): Promise<{
    ok: boolean; message: string; action: 'none' | 'create-request' | 'show-sales';
    title: string; notes: string; year: number;
  }> => {
    let key: string;
    try { key = ctx.Secrets.FOUNDRY_API_KEY; } catch {
      return {
        ok: false, message: 'FOUNDRY_API_KEYが未設定です。Fabricのシークレットへ登録してください。',
        action: 'none', title: '', notes: '', year: 0,
      };
    }
    return askModel(message, key);
  },
  []
);

udf.func(
  'transcribe',
  async (audioBase64: string, ctx: RayfinContext<UniversalAppSchema>): Promise<{
    ok: boolean; message: string; text: string;
  }> => {
    let key: string;
    let endpoint: string;
    try {
      key = ctx.Secrets.SPEECH_KEY;
      endpoint = ctx.Secrets.SPEECH_ENDPOINT;
    } catch {
      return { ok: false, message: 'Azure AI Speechが未設定です。SPEECH_KEYとSPEECH_ENDPOINTを登録してください。', text: '' };
    }
    return recognizeSpeech(audioBase64, endpoint, key);
  },
  []
);
