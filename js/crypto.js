// Local encryption helpers built on the Web Crypto API.
// Every entry and media file is encrypted at rest with a key derived from
// the user's password. The key only ever lives in memory (never persisted).

const PBKDF2_ITERATIONS = 200000;

export function randomBytes(len) {
  return crypto.getRandomValues(new Uint8Array(len));
}

export function abToB64(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function b64ToAb(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

export async function deriveKey(password, saltB64, iterations = PBKDF2_ITERATIONS) {
  const enc = new TextEncoder();
  const salt = saltB64 ? new Uint8Array(b64ToAb(saltB64)) : randomBytes(16);
  const baseKey = await crypto.subtle.importKey(
    "raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]
  );
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
  return { key, saltB64: abToB64(salt), iterations };
}

export async function encryptBuffer(key, arrayBuffer) {
  const iv = randomBytes(12);
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, arrayBuffer);
  return { iv: abToB64(iv), data: abToB64(ciphertext) };
}

export async function decryptBuffer(key, { iv, data }) {
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: new Uint8Array(b64ToAb(iv)) },
    key,
    b64ToAb(data)
  );
  return plaintext;
}

export async function encryptJSON(key, obj) {
  const enc = new TextEncoder();
  return encryptBuffer(key, enc.encode(JSON.stringify(obj)));
}

export async function decryptJSON(key, payload) {
  const plaintext = await decryptBuffer(key, payload);
  return JSON.parse(new TextDecoder().decode(plaintext));
}
