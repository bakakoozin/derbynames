import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";
import { HttpError } from "../http";

export const ZIP_LIMIT = 16 * 1024 * 1024;
const DATA_LIMIT = 64 * 1024 * 1024;

// The application archive format is a conventional ZIP with one known entry.
export function makeZip(filename: string, data: Buffer) {
  if (data.length > DATA_LIMIT) throw new HttpError(413, "Données trop volumineuses.");
  const name = Buffer.from(filename);
  const zipped = deflateRawSync(data);
  const checksum = crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(checksum, 14);
  local.writeUInt32LE(zipped.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(checksum, 16);
  central.writeUInt32LE(zipped.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(name.length, 28);

  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12);
  end.writeUInt32LE(local.length + name.length + zipped.length, 16);

  const archive = Buffer.concat([local, name, zipped, central, name, end]);
  if (archive.length > ZIP_LIMIT) throw new HttpError(413, "Archive trop volumineuse.");
  return archive;
}

export function readZip(archive: Buffer, filename: string): Buffer {
  const name = Buffer.from(filename);
  const start = 30 + name.length;
  const end = archive.length - 22;
  const central = end - 46 - name.length;
  if (central < start || archive.length > ZIP_LIMIT ||
    archive.readUInt32LE(0) !== 0x04034b50 || archive.readUInt16LE(6) !== 0 ||
    archive.readUInt16LE(8) !== 8 || archive.readUInt16LE(26) !== name.length || archive.readUInt16LE(28) !== 0 ||
    !archive.subarray(30, start).equals(name) ||
    archive.readUInt32LE(central) !== 0x02014b50 || archive.readUInt16LE(central + 8) !== 0 ||
    archive.readUInt16LE(central + 10) !== 8 || archive.readUInt16LE(central + 28) !== name.length ||
    archive.readUInt16LE(central + 30) !== 0 || archive.readUInt16LE(central + 32) !== 0 ||
    archive.readUInt32LE(central + 42) !== 0 || !archive.subarray(central + 46, end).equals(name) ||
    archive.readUInt32LE(end) !== 0x06054b50 || archive.readUInt32LE(end + 4) !== 0 ||
    archive.readUInt16LE(end + 8) !== 1 || archive.readUInt16LE(end + 10) !== 1 ||
    archive.readUInt32LE(end + 12) !== end - central || archive.readUInt32LE(end + 16) !== central ||
    archive.readUInt16LE(end + 20) !== 0) {
    throw new HttpError(400, "Format d’archive invalide.");
  }
  const length = archive.readUInt32LE(22);
  const checksum = archive.readUInt32LE(14);
  if (length > DATA_LIMIT || archive.readUInt32LE(18) !== central - start ||
    archive.readUInt32LE(central + 20) !== central - start ||
    archive.readUInt32LE(central + 24) !== length || archive.readUInt32LE(central + 16) !== checksum) {
    throw new HttpError(400, "Taille ou intégrité de l’archive invalide.");
  }
  try {
    const data = inflateRawSync(archive.subarray(start, central), { maxOutputLength: DATA_LIMIT });
    if (data.length === length && crc32(data) === checksum) return data;
  } catch { /* Invalid compressed stream. */ }
  throw new HttpError(400, "Archive illisible ou endommagée.");
}

export function zipResponse(data: Buffer, filename: string) {
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/zip", "Content-Length": String(data.length),
      "Content-Disposition": 'attachment; filename="' + filename + '"', "Cache-Control": "no-store",
    },
  });
}
