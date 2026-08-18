// Minimal dependency-free ZIP reader/writer (STORE method, no compression).
// Good enough for local backups of already-encrypted data.

let crcTable = null;
function getCrcTable() {
  if (crcTable) return crcTable;
  crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  return crcTable;
}

function crc32(bytes) {
  const table = getCrcTable();
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date()) {
  const time =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((date.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((date.getFullYear() - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0xf) << 5) |
    (date.getDate() & 0x1f);
  return { time, dosDate };
}

class ByteWriter {
  constructor() { this.chunks = []; this.length = 0; }
  push(uint8) { this.chunks.push(uint8); this.length += uint8.length; }
  u16(v) { this.push(new Uint8Array([v & 0xff, (v >> 8) & 0xff])); }
  u32(v) { this.push(new Uint8Array([v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >> 24) & 0xff])); }
  bytes(u8) { this.push(u8); }
  toUint8Array() {
    const out = new Uint8Array(this.length);
    let offset = 0;
    for (const c of this.chunks) { out.set(c, offset); offset += c.length; }
    return out;
  }
}

/**
 * @param {{name: string, data: Uint8Array}[]} files
 * @returns {Uint8Array}
 */
export function buildZip(files) {
  const enc = new TextEncoder();
  const { time, dosDate } = dosDateTime();
  const localWriter = new ByteWriter();
  const centralWriter = new ByteWriter();
  const entries = [];

  for (const file of files) {
    const nameBytes = enc.encode(file.name);
    const data = file.data;
    const crc = crc32(data);
    const offset = localWriter.length;

    localWriter.u32(0x04034b50);
    localWriter.u16(20);
    localWriter.u16(0);
    localWriter.u16(0); // STORE
    localWriter.u16(time);
    localWriter.u16(dosDate);
    localWriter.u32(crc);
    localWriter.u32(data.length);
    localWriter.u32(data.length);
    localWriter.u16(nameBytes.length);
    localWriter.u16(0);
    localWriter.bytes(nameBytes);
    localWriter.bytes(data);

    entries.push({ nameBytes, crc, size: data.length, offset });
  }

  for (const e of entries) {
    centralWriter.u32(0x02014b50);
    centralWriter.u16(20);
    centralWriter.u16(20);
    centralWriter.u16(0);
    centralWriter.u16(0);
    centralWriter.u16(time);
    centralWriter.u16(dosDate);
    centralWriter.u32(e.crc);
    centralWriter.u32(e.size);
    centralWriter.u32(e.size);
    centralWriter.u16(e.nameBytes.length);
    centralWriter.u16(0);
    centralWriter.u16(0);
    centralWriter.u16(0);
    centralWriter.u16(0);
    centralWriter.u32(0);
    centralWriter.u32(e.offset);
    centralWriter.bytes(e.nameBytes);
  }

  const centralSize = centralWriter.length;
  const centralOffset = localWriter.length;

  const eocd = new ByteWriter();
  eocd.u32(0x06054b50);
  eocd.u16(0);
  eocd.u16(0);
  eocd.u16(entries.length);
  eocd.u16(entries.length);
  eocd.u32(centralSize);
  eocd.u32(centralOffset);
  eocd.u16(0);

  const out = new Uint8Array(localWriter.length + centralSize + eocd.length);
  out.set(localWriter.toUint8Array(), 0);
  out.set(centralWriter.toUint8Array(), localWriter.length);
  out.set(eocd.toUint8Array(), localWriter.length + centralSize);
  return out;
}

/**
 * @param {Uint8Array} bytes
 * @returns {{name: string, data: Uint8Array}[]}
 */
export function parseZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Find End Of Central Directory record (search from the end; comment is empty so it's the last 22 bytes normally).
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= 0; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocdOffset = i; break; }
  }
  if (eocdOffset === -1) throw new Error("Ficheiro zip inválido.");

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const centralOffset = view.getUint32(eocdOffset + 16, true);

  const files = [];
  let ptr = centralOffset;
  const dec = new TextDecoder();

  for (let i = 0; i < entryCount; i++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) throw new Error("Central directory corrompida.");
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localOffset = view.getUint32(ptr + 42, true);
    const nameBytes = bytes.subarray(ptr + 46, ptr + 46 + nameLen);
    const name = dec.decode(nameBytes);

    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const data = bytes.slice(dataStart, dataStart + compSize);

    files.push({ name, data });
    ptr += 46 + nameLen + extraLen + commentLen;
  }

  return files;
}
