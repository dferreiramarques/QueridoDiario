import { encryptJSON, decryptJSON, encryptBuffer, decryptBuffer } from "./crypto.js";
import { dbGetAll, dbGet, dbPut, dbDelete, dbGetAllByIndex } from "./db.js";
import { getSession } from "./auth.js";

function requireKey() {
  const session = getSession();
  if (!session) throw new Error("Sessão terminada. Entra novamente.");
  return session.key;
}

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/**
 * @param {{text: string, mood: string, mediaFiles: {type: 'photo'|'video'|'audio', mime: string, arrayBuffer: ArrayBuffer}[]}} input
 */
export async function createEntry({ text, mood, mediaFiles }) {
  const key = requireKey();
  const id = uid();
  const createdAt = new Date().toISOString();

  const payload = await encryptJSON(key, { text: text || "", mood: mood || "" });

  const mediaMeta = [];
  for (const file of mediaFiles) {
    const mediaId = uid();
    const enc = await encryptBuffer(key, file.arrayBuffer);
    await dbPut("media", {
      id: mediaId,
      entryId: id,
      type: file.type,
      mime: file.mime,
      iv: enc.iv,
      data: enc.data,
    });
    mediaMeta.push({ id: mediaId, type: file.type, mime: file.mime });
  }

  await dbPut("entries", {
    id,
    createdAt,
    iv: payload.iv,
    data: payload.data,
    mediaMeta,
  });

  return id;
}

export async function listEntries() {
  const key = requireKey();
  const all = await dbGetAll("entries");
  all.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

  const summaries = [];
  for (const entry of all) {
    let text = "", mood = "";
    try {
      const decoded = await decryptJSON(key, { iv: entry.iv, data: entry.data });
      text = decoded.text;
      mood = decoded.mood;
    } catch {
      text = "(não foi possível ler esta entrada)";
    }
    summaries.push({
      id: entry.id,
      createdAt: entry.createdAt,
      mood,
      excerpt: text.slice(0, 140),
      mediaMeta: entry.mediaMeta || [],
    });
  }
  return summaries;
}

export async function getEntryDetail(id) {
  const key = requireKey();
  const entry = await dbGet("entries", id);
  if (!entry) throw new Error("Entrada não encontrada.");
  const { text, mood } = await decryptJSON(key, { iv: entry.iv, data: entry.data });
  return {
    id: entry.id,
    createdAt: entry.createdAt,
    text,
    mood,
    mediaMeta: entry.mediaMeta || [],
  };
}

export async function getMediaBlob(mediaId) {
  const key = requireKey();
  const record = await dbGet("media", mediaId);
  if (!record) throw new Error("Media não encontrada.");
  const plaintext = await decryptBuffer(key, { iv: record.iv, data: record.data });
  return new Blob([plaintext], { type: record.mime });
}

export async function deleteEntry(id) {
  const mediaRecords = await dbGetAllByIndex("media", "entryId", id);
  for (const m of mediaRecords) {
    await dbDelete("media", m.id);
  }
  await dbDelete("entries", id);
}
