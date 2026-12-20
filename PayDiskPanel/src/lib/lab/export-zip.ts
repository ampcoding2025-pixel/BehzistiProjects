/** Stream a ZIP of named parts without buffering the whole archive. */

export type ZipPartSource = {
  name: string;
  bytes: AsyncIterable<Uint8Array> | Iterable<Uint8Array>;
};

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < table.length; i += 1) {
    let value = i;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[i] = value >>> 0;
  }
  return table;
})();

function updateCrc32(crc: number, bytes: Uint8Array) {
  let value = crc;
  for (const byte of bytes) {
    value = CRC32_TABLE[(value ^ byte) & 0xff]! ^ (value >>> 8);
  }
  return value >>> 0;
}

function zipHeader(
  signature: number,
  name: Uint8Array,
  crc: number,
  size: number,
  offset = 0,
) {
  const local = signature === 0x04034b50;
  const bytes = new Uint8Array((local ? 30 : 46) + name.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, signature, true);
  if (local) {
    view.setUint16(4, 20, true);
    view.setUint16(6, 0x0808, true);
    view.setUint16(8, 0, true);
    view.setUint16(10, 0, true);
    view.setUint16(12, 0, true);
    view.setUint32(14, 0, true);
    view.setUint32(18, 0, true);
    view.setUint32(22, 0, true);
    view.setUint16(26, name.length, true);
    view.setUint16(28, 0, true);
    bytes.set(name, 30);
    return bytes;
  }
  view.setUint16(4, 20, true);
  view.setUint16(6, 20, true);
  view.setUint16(8, 0x0808, true);
  view.setUint16(10, 0, true);
  view.setUint16(12, 0, true);
  view.setUint16(14, 0, true);
  view.setUint32(16, crc, true);
  view.setUint32(20, size, true);
  view.setUint32(24, size, true);
  view.setUint16(28, name.length, true);
  view.setUint16(30, 0, true);
  view.setUint16(32, 0, true);
  view.setUint16(34, 0, true);
  view.setUint16(36, 0, true);
  view.setUint32(38, 0, true);
  view.setUint32(42, offset, true);
  bytes.set(name, 46);
  return bytes;
}

function zipDataDescriptor(crc: number, size: number) {
  const bytes = new Uint8Array(16);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x08074b50, true);
  view.setUint32(4, crc, true);
  view.setUint32(8, size, true);
  view.setUint32(12, size, true);
  return bytes;
}

function zipEndRecord(
  count: number,
  directorySize: number,
  directoryOffset: number,
) {
  const bytes = new Uint8Array(22);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(4, 0, true);
  view.setUint16(6, 0, true);
  view.setUint16(8, count, true);
  view.setUint16(10, count, true);
  view.setUint32(12, directorySize, true);
  view.setUint32(16, directoryOffset, true);
  view.setUint16(20, 0, true);
  return bytes;
}

export function zipResponse(stream: ReadableStream<Uint8Array>, filename: string) {
  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function zipStreamFromParts(
  parts: number,
  openPart: (part: number) => Promise<ZipPartSource> | ZipPartSource,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  async function* iterate() {
    const entries: Array<{
      name: Uint8Array;
      crc: number;
      size: number;
      offset: number;
    }> = [];
    let archiveOffset = 0;
    for (let part = 1; part <= parts; part += 1) {
      const source = await openPart(part);
      const name = encoder.encode(source.name);
      const localHeader = zipHeader(0x04034b50, name, 0, 0);
      const entryOffset = archiveOffset;
      yield localHeader;
      archiveOffset += localHeader.length;
      let crc = 0xffffffff;
      let size = 0;
      for await (const bytes of source.bytes) {
        size += bytes.length;
        if (size > 0xffffffff) {
          throw new Error("اندازه یکی از پارتیشن‌ها از حد مجاز فایل ZIP بیشتر است");
        }
        crc = updateCrc32(crc, bytes);
        archiveOffset += bytes.length;
        yield bytes;
      }
      crc = (crc ^ 0xffffffff) >>> 0;
      const descriptor = zipDataDescriptor(crc, size);
      archiveOffset += descriptor.length;
      yield descriptor;
      entries.push({ name, crc, size, offset: entryOffset });
    }
    const directoryOffset = archiveOffset;
    for (const entry of entries) {
      const header = zipHeader(
        0x02014b50,
        entry.name,
        entry.crc,
        entry.size,
        entry.offset,
      );
      archiveOffset += header.length;
      yield header;
    }
    const directorySize = archiveOffset - directoryOffset;
    if (archiveOffset > 0xffffffff) {
      throw new Error("حجم فایل ZIP از حد مجاز بیشتر است");
    }
    yield zipEndRecord(entries.length, directorySize, directoryOffset);
  }

  const iterator = iterate();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await iterator.next();
        if (next.done) {
          controller.close();
          return;
        }
        controller.enqueue(next.value);
      } catch (err) {
        controller.error(err);
      }
    },
    async cancel() {
      await iterator.return(undefined);
    },
  });
}

export function parseExportPartition(sp: URLSearchParams): {
  partSize: number;
  parts: number | null;
  bundle: boolean;
} {
  const partSize = Math.max(0, Math.floor(Number(sp.get("partSize") || 0)));
  const partsRaw = sp.get("parts");
  const parts =
    partsRaw == null || partsRaw === ""
      ? null
      : Math.floor(Number(partsRaw));
  return {
    partSize,
    parts: parts != null && Number.isInteger(parts) ? parts : null,
    bundle: sp.get("bundle") === "zip",
  };
}
