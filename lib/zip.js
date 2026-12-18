import zlib from 'node:zlib';

// Standard IEEE 802.3 CRC-32 lookup table for ZIP headers (zero external deps).
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Build a standard deflate-compressed ZIP archive Buffer from [{ name, data: Buffer|string }]. */
export function buildZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const item of entries) {
    const rawBuf = Buffer.isBuffer(item.data) ? item.data : Buffer.from(String(item.data ?? ''), 'utf-8');
    const nameBuf = Buffer.from(String(item.name).replace(/\\/g, '/'), 'utf-8');
    const compressed = zlib.deflateRawSync(rawBuf);
    const crc = crc32(rawBuf);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(rawBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    localParts.push(local, nameBuf, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(rawBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

/** Extract files safely from a standard ZIP Buffer (supports Store=0 and Deflate=8). */
export function extractZipEntries(zipBuf, { maxEntries = 200, maxTotalBytes = 20 * 1024 * 1024 } = {}) {
  if (!Buffer.isBuffer(zipBuf) || zipBuf.length < 22) {
    throw new Error('Invalid or empty ZIP archive.');
  }

  // Locate End of Central Directory (EOCD) signature within tail comment window.
  let eocdPos = -1;
  const minScan = Math.max(0, zipBuf.length - 65558);
  for (let i = zipBuf.length - 22; i >= minScan; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos === -1) throw new Error('ZIP End-of-Central-Directory header not found.');

  const totalEntries = zipBuf.readUInt16LE(eocdPos + 10);
  const centralOffset = zipBuf.readUInt32LE(eocdPos + 16);
  if (totalEntries > maxEntries) throw new Error(`ZIP contains too many entries (max ${maxEntries}).`);

  const entries = [];
  let cursor = centralOffset;
  let runningBytes = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > zipBuf.length || zipBuf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Corrupt ZIP central directory entry.');
    }
    const method = zipBuf.readUInt16LE(cursor + 10);
    const compSize = zipBuf.readUInt32LE(cursor + 20);
    const uncompSize = zipBuf.readUInt32LE(cursor + 24);
    const nameLen = zipBuf.readUInt16LE(cursor + 28);
    const extraLen = zipBuf.readUInt16LE(cursor + 30);
    const commentLen = zipBuf.readUInt16LE(cursor + 32);
    const localOffset = zipBuf.readUInt32LE(cursor + 42);

    const name = zipBuf.toString('utf-8', cursor + 46, cursor + 46 + nameLen);
    cursor += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue; // skip directory entries

    runningBytes += uncompSize;
    if (runningBytes > maxTotalBytes) {
      throw new Error('ZIP uncompressed size exceeds allowed safety limit.');
    }

    if (localOffset + 30 > zipBuf.length || zipBuf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`Invalid local header for "${name}".`);
    }
    const lNameLen = zipBuf.readUInt16LE(localOffset + 26);
    const lExtraLen = zipBuf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const compressedSlice = zipBuf.subarray(dataStart, dataStart + compSize);

    let data;
    if (method === 0) data = Buffer.from(compressedSlice);
    else if (method === 8) data = zlib.inflateRawSync(compressedSlice);
    else throw new Error(`Unsupported ZIP compression method (${method}) for "${name}".`);

    entries.push({ name, data });
  }

  return entries;
}
