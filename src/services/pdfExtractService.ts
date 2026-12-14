export interface PdfExtractResult {
  text: string;
  pageCount: number;
  isLikelyScanned: boolean;
  warning?: string;
}

function bytesToLatin1String(bytes: Uint8Array): string {
  // Process in chunks to avoid call stack overflow on large buffers
  const chunkSize = 0x8000;
  let out = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    out += String.fromCharCode(...slice);
  }
  return out;
}

function decodePdfLiteralString(raw: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== '\\') {
      bytes.push(raw.charCodeAt(i) & 0xff);
      continue;
    }
    i += 1;
    if (i >= raw.length) break;
    const next = raw[i];
    if (next === 'n') bytes.push(10);
    else if (next === 'r') bytes.push(13);
    else if (next === 't') bytes.push(9);
    else if (next === 'b') bytes.push(8);
    else if (next === 'f') bytes.push(12);
    else if (next === '(' || next === ')' || next === '\\') bytes.push(next.charCodeAt(0));
    else if (next === '\r') {
      if (raw[i + 1] === '\n') i += 1;
    } else if (next === '\n') {
      // line continuation
    } else if (next >= '0' && next <= '7') {
      let oct = next;
      if (raw[i + 1] >= '0' && raw[i + 1] <= '7') {
        i += 1;
        oct += raw[i];
        if (raw[i + 1] >= '0' && raw[i + 1] <= '7') {
          i += 1;
          oct += raw[i];
        }
      }
      bytes.push(parseInt(oct, 8) & 0xff);
    } else {
      bytes.push(next.charCodeAt(0) & 0xff);
    }
  }

  // Check UTF-16BE BOM inside literal string
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return decodeUtf16BeBytes(new Uint8Array(bytes.slice(2)));
  }

  try {
    return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(bytes));
  } catch {
    return bytes.map((b) => String.fromCharCode(b)).join('');
  }
}

function decodeUtf16BeBytes(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const code = (bytes[i] << 8) | bytes[i + 1];
    if (code !== 0) out += String.fromCharCode(code);
  }
  return out;
}

function decodePdfHexString(hexRaw: string): string {
  const clean = hexRaw.replace(/[^0-9a-fA-F]/g, '');
  if (!clean) return '';
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  const bytes = new Uint8Array(padded.length / 2);
  for (let i = 0; i < padded.length; i += 2) {
    bytes[i / 2] = parseInt(padded.slice(i, i + 2), 16);
  }

  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return decodeUtf16BeBytes(bytes.subarray(2));
  }
  // Heuristic: many Arabic PDF streams encode UTF-16BE without BOM (0x06xx pairs)
  if (bytes.length >= 4 && bytes.length % 2 === 0 && bytes[0] === 0x06 && bytes[2] === 0x06) {
    return decodeUtf16BeBytes(bytes);
  }
  try {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return bytesToLatin1String(bytes);
  }
}

function extractTextOperatorsFromStreamContent(content: string): string[] {
  const chunks: string[] = [];
  const btEtRegex = /BT\b([\s\S]*?)\bET\b/g;
  let blockMatch: RegExpExecArray | null;

  const processFragment = (frag: string) => {
    // Parse (...) Tj, <hex> Tj, [...] TJ, (...) '
    let i = 0;
    let lineBuf = '';
    while (i < frag.length) {
      const ch = frag[i];
      if (ch === '(') {
        i += 1;
        let depth = 1;
        let rawStr = '';
        while (i < frag.length && depth > 0) {
          const c = frag[i];
          if (c === '\\') {
            rawStr += c;
            if (i + 1 < frag.length) {
              i += 1;
              rawStr += frag[i];
            }
          } else if (c === '(') {
            depth += 1;
            rawStr += c;
          } else if (c === ')') {
            depth -= 1;
            if (depth > 0) rawStr += c;
          } else {
            rawStr += c;
          }
          i += 1;
        }
        lineBuf += decodePdfLiteralString(rawStr);
        continue;
      }

      if (ch === '<' && frag[i + 1] !== '<') {
        const closeIdx = frag.indexOf('>', i + 1);
        if (closeIdx > i) {
          lineBuf += decodePdfHexString(frag.slice(i + 1, closeIdx));
          i = closeIdx + 1;
          continue;
        }
      }

      // Line break indicators in PDF text positioning operators
      if (
        (ch === 'T' && (frag[i + 1] === 'd' || frag[i + 1] === 'D' || frag[i + 1] === '*')) ||
        ch === "'" ||
        ch === '"'
      ) {
        if (lineBuf.trim()) {
          chunks.push(lineBuf.trim());
          lineBuf = '';
        }
      }
      i += 1;
    }

    if (lineBuf.trim()) {
      chunks.push(lineBuf.trim());
    }
  };

  let matchedAnyBt = false;
  while ((blockMatch = btEtRegex.exec(content)) !== null) {
    matchedAnyBt = true;
    processFragment(blockMatch[1]);
  }

  if (!matchedAnyBt && (content.includes('Tj') || content.includes('TJ'))) {
    processFragment(content);
  }

  return chunks;
}

async function tryInflateStream(rawBytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;

  for (const format of ['deflate', 'deflate-raw'] as const) {
    try {
      const ds = new DecompressionStream(format);
      const writer = ds.writable.getWriter();
      const copy = new Uint8Array(rawBytes.byteLength);
      copy.set(rawBytes);
      void writer.write(copy).then(() => writer.close()).catch(() => undefined);
      const outBuf = await new Response(ds.readable).arrayBuffer();
      if (outBuf.byteLength > 0) {
        return new Uint8Array(outBuf);
      }
    } catch {
      // try next deflate mode
    }
  }
  return null;
}

function cleanExtractedText(parts: string[]): string {
  return parts
    .join('\n')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function extractTextFromPdfBuffer(buffer: ArrayBuffer): Promise<PdfExtractResult> {
  const bytes = new Uint8Array(buffer);
  if (bytes.byteLength === 0) {
    return {
      text: '',
      pageCount: 0,
      isLikelyScanned: true,
      warning: 'الملف فارغ.',
    };
  }

  const rawText = bytesToLatin1String(bytes);
  if (!rawText.includes('%PDF')) {
    return {
      text: '',
      pageCount: 0,
      isLikelyScanned: true,
      warning: 'الملف المحدد لا يبدو ملف PDF صالحاً.',
    };
  }

  // Estimate page count (/Type /Page but not /Type /Pages)
  const pageMatches = rawText.match(/\/Type\s*\/Page(?!s)\b/g);
  const pageCount = Math.max(1, pageMatches ? pageMatches.length : 1);

  const collectedParts: string[] = [];
  const streamRegex = /(<<[\s\S]*?>>)?\s*stream\r?\n([\s\S]*?)\r?\n?endstream/g;
  let match: RegExpExecArray | null;
  let streamCount = 0;

  while ((match = streamRegex.exec(rawText)) !== null && streamCount < 450) {
    streamCount += 1;
    const dict = match[1] || '';
    const streamBodyStr = match[2] || '';
    if (!streamBodyStr || streamBodyStr.length > 2_500_000) continue;

    // Skip embedded raster image streams
    if (/\/Subtype\s*\/Image\b/i.test(dict)) continue;

    const isFlate = /\/FlateDecode\b/i.test(dict);
    let decodedContent = '';

    if (isFlate) {
      const startOffset = match.index + match[0].indexOf(streamBodyStr);
      const streamBytes = bytes.subarray(startOffset, startOffset + streamBodyStr.length);
      const inflated = await tryInflateStream(streamBytes);
      if (inflated) {
        decodedContent = bytesToLatin1String(inflated);
      }
    } else {
      decodedContent = streamBodyStr;
    }

    if (decodedContent && (decodedContent.includes('BT') || decodedContent.includes('Tj') || decodedContent.includes('TJ'))) {
      const lines = extractTextOperatorsFromStreamContent(decodedContent);
      if (lines.length > 0) {
        collectedParts.push(...lines);
      }
    }
  }

  const finalText = cleanExtractedText(collectedParts);
  const readableChars = finalText.replace(/[\s\d\p{P}]/gu, '').length;
  const isLikelyScanned = readableChars < 35;

  return {
    text: finalText,
    pageCount,
    isLikelyScanned,
    warning: isLikelyScanned
      ? 'لم يُعثر على نص رقمي كافٍ داخل هذا الـ PDF (قد يكون مصوّراً بالماسح الضوئي أو بخط مرمّز). يمكنك لصق نص الدرس يدوياً أو التقاط صورة للصفحة في مولّد الدروس.'
      : undefined,
  };
}
