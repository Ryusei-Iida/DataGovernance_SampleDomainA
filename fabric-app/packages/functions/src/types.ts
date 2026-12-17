/**
 * Function schema types for RayfinClient.
 *
 * AUTO-GENERATED — do not edit manually.
 * Re-generated automatically when function source files change.
 *
 * If this file is not updating automatically, run:
 *   rayfin dev functions apply
 *
 * The schema is a closed object type: only the function names listed
 * below are accepted by RayfinClient.functions.<name>.invoke(...).
 * Adding, renaming, or changing the signature of a udf.func() call
 * regenerates this file and surfaces type errors at every consumer.
 *
 * IMPORTANT: This file must NOT import any Node.js packages — it is
 * resolved by the frontend app's TypeScript compiler.
 */

export type AppFunctionsSchema = {
  saveRequest: {
    input: { id: string; title: string; notes: string; done: boolean; isNew: boolean };
    output: { id: string };
  };
  chat: {
    input: { message: string };
    output: { ok: boolean; message: string; action: 'none' | 'create-request' | 'show-sales'; title: string; notes: string; year: number };
  };
  transcribe: {
    input: { audioBase64: string };
    output: { ok: boolean; message: string; text: string };
  };
};
