import type { Env } from './env';

// Uploaded files are stored in D1 as binary chunks. Each chunk stays well below
// the D1 limit for one value (2 MB), so a 5 MB upload becomes four rows.
// This replaces Cloudflare R2, which requires a payment method on the account.
export const FILE_CHUNK_BYTES = 1_500_000;

export async function putFile(env: Env, key: string, bytes: Uint8Array): Promise<void> {
  const statements: D1PreparedStatement[] = [env.DB.prepare(`DELETE FROM file_chunks WHERE storage_key = ?`).bind(key)];
  let seq = 0;
  for (let offset = 0; offset < bytes.byteLength; offset += FILE_CHUNK_BYTES, seq += 1) {
    const chunk = bytes.slice(offset, offset + FILE_CHUNK_BYTES);
    statements.push(
      env.DB.prepare(`INSERT INTO file_chunks (storage_key, seq, data) VALUES (?, ?, ?)`).bind(key, seq, chunk.buffer),
    );
  }
  // An empty file still gets one empty chunk so that reads find it.
  if (bytes.byteLength === 0) {
    statements.push(env.DB.prepare(`INSERT INTO file_chunks (storage_key, seq, data) VALUES (?, 0, ?)`).bind(key, new ArrayBuffer(0)));
  }
  await env.DB.batch(statements);
}

export async function getFile(env: Env, key: string): Promise<Uint8Array | null> {
  const rows = await env.DB.prepare(`SELECT data FROM file_chunks WHERE storage_key = ? ORDER BY seq ASC`)
    .bind(key)
    .all<{ data: ArrayBuffer | number[] }>();
  if (!rows.results || rows.results.length === 0) return null;
  const parts = rows.results.map((row) =>
    row.data instanceof ArrayBuffer ? new Uint8Array(row.data) : Uint8Array.from(row.data),
  );
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const out = new Uint8Array(total);
  let position = 0;
  for (const part of parts) {
    out.set(part, position);
    position += part.byteLength;
  }
  return out;
}

export async function deleteFile(env: Env, key: string): Promise<void> {
  await env.DB.prepare(`DELETE FROM file_chunks WHERE storage_key = ?`).bind(key).run();
}
