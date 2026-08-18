import { deriveKey, encryptJSON, decryptJSON } from "./crypto.js";
import { dbGet, dbPut, dbClearAll } from "./db.js";

const META_ID = "account";

// In-memory only — never persisted. Lost on reload, which forces a fresh login.
let session = null; // { username, key }

export function getSession() {
  return session;
}

export async function hasAccount() {
  const meta = await dbGet("meta", META_ID);
  return !!meta;
}

export async function getUsername() {
  const meta = await dbGet("meta", META_ID);
  return meta ? meta.username : null;
}

export async function register(username, password) {
  const existing = await dbGet("meta", META_ID);
  if (existing) throw new Error("Já existe um diário criado neste telemóvel.");

  const { key, saltB64, iterations } = await deriveKey(password, null);
  const check = await encryptJSON(key, { ok: true, v: 1 });

  await dbPut("meta", {
    id: META_ID,
    username,
    salt: saltB64,
    iterations,
    check,
    createdAt: new Date().toISOString(),
  });

  session = { username, key };
  return session;
}

export async function login(username, password) {
  const meta = await dbGet("meta", META_ID);
  if (!meta || meta.username.toLowerCase() !== username.trim().toLowerCase()) {
    throw new Error("Utilizador ou password incorretos.");
  }

  const { key } = await deriveKey(password, meta.salt, meta.iterations);
  try {
    await decryptJSON(key, meta.check);
  } catch {
    throw new Error("Utilizador ou password incorretos.");
  }

  session = { username: meta.username, key };
  return session;
}

export function logout() {
  session = null;
}

export async function wipeEverything() {
  session = null;
  await dbClearAll();
}

/** Used after importing a backup: import writes meta/entries/media directly to IndexedDB. */
export function setSession(username, key) {
  session = { username, key };
}
