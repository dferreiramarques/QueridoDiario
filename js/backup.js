import { dbGet, dbGetAll, dbPut, dbClearAll } from "./db.js";
import { buildZip, parseZip } from "./zip.js";
import { b64ToAb, abToB64 } from "./crypto.js";

const enc = new TextEncoder();
const dec = new TextDecoder();

export async function exportBackup() {
  const meta = await dbGet("meta", "account");
  if (!meta) throw new Error("Não há diário para exportar.");
  const entries = await dbGetAll("entries");
  const media = await dbGetAll("media");

  const files = [
    { name: "meta.json", data: enc.encode(JSON.stringify(meta)) },
    { name: "entries.json", data: enc.encode(JSON.stringify(entries)) },
  ];

  const mediaIndex = [];
  for (const m of media) {
    mediaIndex.push({ id: m.id, entryId: m.entryId, type: m.type, mime: m.mime, iv: m.iv });
    files.push({ name: `media/${m.id}.bin`, data: new Uint8Array(b64ToAb(m.data)) });
  }
  files.push({ name: "media-index.json", data: enc.encode(JSON.stringify(mediaIndex)) });
  files.push({
    name: "backup-info.json",
    data: enc.encode(JSON.stringify({ app: "Querido Diário", version: 1, exportedAt: new Date().toISOString() })),
  });

  const zipBytes = buildZip(files);
  return new Blob([zipBytes], { type: "application/zip" });
}

export function downloadBackup(blob, filenameHint) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const stamp = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = filenameHint || `diario-backup-${stamp}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function importBackup(file, { replaceExisting }) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const zipFiles = parseZip(bytes);
  const byName = new Map(zipFiles.map((f) => [f.name, f.data]));

  const metaRaw = byName.get("meta.json");
  const entriesRaw = byName.get("entries.json");
  const mediaIndexRaw = byName.get("media-index.json");
  if (!metaRaw || !entriesRaw) throw new Error("Ficheiro de backup inválido ou incompleto.");

  const meta = JSON.parse(dec.decode(metaRaw));
  const entries = JSON.parse(dec.decode(entriesRaw));
  const mediaIndex = mediaIndexRaw ? JSON.parse(dec.decode(mediaIndexRaw)) : [];

  if (replaceExisting) {
    await dbClearAll();
  }

  await dbPut("meta", meta);
  for (const entry of entries) {
    await dbPut("entries", entry);
  }
  for (const m of mediaIndex) {
    const binData = byName.get(`media/${m.id}.bin`);
    if (!binData) continue;
    await dbPut("media", { ...m, data: abToB64(binData) });
  }

  return { username: meta.username, entryCount: entries.length, mediaCount: mediaIndex.length };
}
