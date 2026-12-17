/**
 * Browser-safe contracts shared by the data registration package and frontend.
 *
 * Keep each record shape aligned with its decorated runtime entity in
 * `@rayfin-app/data`. This package must stay isomorphic, so do not import the
 * decorated classes here.
 */
export interface ItemRecord {
  id: string;
  title: string;
  notes?: string | null;
  done: boolean;
  createdAt: Date;
  owner_id: string;
}

export type UniversalAppSchema = {
  Item: ItemRecord;
};

export interface ChatResult {
  ok: boolean;
  message: string;
  action: 'none' | 'create-request' | 'show-sales';
  title: string;
  notes: string;
  year: number;
}

export interface SpeechResult {
  ok: boolean;
  message: string;
  text: string;
}

export function validateRequest(title: string, notes: string) {
  const trimmedTitle = title.trim();
  const trimmedNotes = notes.trim();
  if (!trimmedTitle || trimmedTitle.length > 200 || trimmedNotes.length > 2000) {
    throw new Error('件名は1〜200文字、詳細は2000文字以内で入力してください。');
  }
  return { title: trimmedTitle, notes: trimmedNotes };
}
