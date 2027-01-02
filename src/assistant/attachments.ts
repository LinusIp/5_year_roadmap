/**
 * Files for the assistant, read on the device. Text, code, Word, PowerPoint, Excel and PDF files become text, and
 * pictures (and scanned PDF pages) small JPEGs; only that goes to the assistant, with the message, never the file.
 */

export interface Attachment {
  name: string;
  /** What the file says, when it has text. */
  text?: string;
  /** The text was longer than MAX_TEXT. */
  cut?: boolean;
  images: { mimeType: string; data: string }[];
}

export const MAX_FILES = 5;
export const MAX_FILE_BYTES = 30 * 1024 * 1024;
export const MAX_TEXT = 60_000;
const MAX_SIDE = 1280;
/** A PDF with less text than this a page is a scan: its first pages go as pictures. */
const SCAN_CHARS_PER_PAGE = 40;
const MAX_SCAN_PAGES = 5;

export const ACCEPT = 'image/*,.pdf,.docx,.pptx,.xlsx,.txt,.md,.csv,.tsv,.json,.yaml,.yml,.html,.xml,.srt,.tex,.ipynb,.py,.js,.ts,.tsx,.jsx,.java,.kt,.c,.h,.cpp,.cs,.go,.rs,.rb,.php,.swift,.sql,.sh,.css,.toml,.ini,.log';

const extension = (name: string): string => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';

function limited(name: string, text: string): Attachment {
  const clean = text.replace(/\u0000/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();
  return { name, text: clean.slice(0, MAX_TEXT), ...(clean.length > MAX_TEXT ? { cut: true } : {}), images: [] };
}

/* ------------------------------------------------------------------ Office files: a zip of XML */

/** The entries of a zip whose names pass `want`, unpacked. Reads the directory at the end, as the format asks. */
export async function unzip(bytes: Uint8Array, want: (name: string) => boolean): Promise<Map<string, string>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip file');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const out = new Map<string, string>();
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('damaged zip file');
    const method = view.getUint16(at + 10, true);
    const packed = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (!want(name)) continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const body = bytes.slice(start, start + packed);
    let text: string;
    if (method === 0) text = new TextDecoder().decode(body);
    else if (method === 8) text = await inflate(body, MAX_UNPACKED - total);
    else continue;
    total += text.length;
    out.set(name, text);
    if (total >= MAX_UNPACKED) break;
  }
  return out;
}

/** A small file can unpack to gigabytes; reading stops here. */
const MAX_UNPACKED = 20 * 1024 * 1024;

async function inflate(body: Uint8Array<ArrayBuffer>, room: number): Promise<string> {
  const reader = new Blob([body]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const decoder = new TextDecoder();
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    text += decoder.decode(value, { stream: true });
    if (text.length >= room) {
      await reader.cancel();
      return text;
    }
  }
}

const unescape = (s: string): string =>
  s.replace(/&(?:lt|gt|quot|apos|amp|#(\d+)|#x([0-9a-f]+));/gi, (m, dec?: string, hex?: string) => {
    if (dec || hex) return String.fromCodePoint(Math.min(0x10ffff, parseInt(dec ?? hex!, dec ? 10 : 16)));
    return { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&amp;': '&' }[m.toLowerCase()] ?? m;
  });

/** Word and PowerPoint text: the runs of each paragraph, a line per paragraph. */
function paragraphs(xml: string, tag: 'w' | 'a'): string {
  return xml
    .split(`</${tag}:p>`)
    .map((p) => unescape([...p.matchAll(new RegExp(`<${tag}:t(?: [^>]*)?>([^<]*)</${tag}:t>|<${tag}:(?:tab|br)\\b[^>]*/>`, 'g'))].map((m) => m[1] ?? ' ').join('')))
    .join('\n');
}

const byNumber = (a: string, b: string): number => a.localeCompare(b, undefined, { numeric: true });

export async function officeText(kind: 'docx' | 'pptx' | 'xlsx', bytes: Uint8Array): Promise<string> {
  if (kind === 'docx') return paragraphs((await unzip(bytes, (n) => n === 'word/document.xml')).get('word/document.xml') ?? '', 'w');
  if (kind === 'pptx') {
    const slides = await unzip(bytes, (n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
    return [...slides.keys()].sort(byNumber).map((n, i) => `Slide ${i + 1}\n` + paragraphs(slides.get(n)!, 'a')).join('\n\n');
  }
  const files = await unzip(bytes, (n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const texts = (xml: string): string => unescape([...xml.matchAll(/<t(?: [^>]*)?>([^<]*)<\/t>/g)].map((m) => m[1]).join(''));
  const shared = (files.get('xl/sharedStrings.xml') ?? '').split('</si>').slice(0, -1).map(texts);
  return [...files.keys()]
    .filter((n) => n.includes('worksheets'))
    .sort(byNumber)
    .map((n, i) => {
      const rows = [...files.get(n)!.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((row) =>
        [...row[1]!.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)]
          .map(([, attributes = '', body = '']) => {
            const value = /<v>([^<]*)<\/v>/.exec(body)?.[1] ?? '';
            return /t="s"/.test(attributes) ? (shared[Number(value)] ?? '') : /t="inlineStr"/.test(attributes) ? texts(body) : unescape(value);
          })
          .join('\t'),
      );
      return `Sheet ${i + 1}\n` + rows.join('\n');
    })
    .join('\n\n');
}

/* ------------------------------------------------------------------ pictures and PDFs */

async function jpeg(canvas: HTMLCanvasElement): Promise<{ mimeType: string; data: string }> {
  const url = canvas.toDataURL('image/jpeg', 0.8);
  return { mimeType: 'image/jpeg', data: url.slice(url.indexOf(',') + 1) };
}

async function picture(file: File): Promise<Attachment> {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const g = canvas.getContext('2d')!;
  // A see-through picture would turn black in a JPEG.
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return { name: file.name, images: [await jpeg(canvas)] };
}

async function pdf(file: File): Promise<Attachment> {
  const [lib, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  lib.GlobalWorkerOptions.workerSrc = worker.default;
  const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  try {
    let text = '';
    let read = 0;
    for (; read < doc.numPages && text.length <= MAX_TEXT; read++) {
      const content = await (await doc.getPage(read + 1)).getTextContent();
      text += `\n[Page ${read + 1}]\n` + content.items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join('');
    }
    if (text.length > read * (SCAN_CHARS_PER_PAGE + 12)) return { ...limited(file.name, text), ...(read < doc.numPages ? { cut: true } : {}) };
    const images: Attachment['images'] = [];
    for (let n = 1; n <= Math.min(doc.numPages, MAX_SCAN_PAGES); n++) {
      const page = await doc.getPage(n);
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: MAX_SIDE / Math.max(size.width, size.height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport }).promise;
      images.push(await jpeg(canvas));
    }
    return { name: file.name, images, ...(doc.numPages > MAX_SCAN_PAGES ? { text: `A scan of ${doc.numPages} pages; the first ${MAX_SCAN_PAGES} are shown as pictures.`, cut: true } : {}) };
  } finally {
    await task.destroy();
  }
}

/** Reads one file, or says why it cannot. */
export async function readAttachment(file: File): Promise<Attachment | string> {
  if (file.size > MAX_FILE_BYTES) return file.name + ' is larger than 30 MB.';
  const kind = extension(file.name);
  try {
    if (file.type.startsWith('image/') && kind !== 'svg') return await picture(file);
    if (kind === 'pdf' || file.type === 'application/pdf') return await pdf(file);
    if (kind === 'docx' || kind === 'pptx' || kind === 'xlsx') {
      const read = limited(file.name, await officeText(kind, new Uint8Array(await file.arrayBuffer())));
      return read.text ? read : 'There is no text in ' + file.name + '.';
    }
    const text = await file.slice(0, MAX_TEXT * 4).text();
    // Anything else counts as text only if it reads like text.
    if (text.slice(0, 4000).includes('\u0000') || (text.slice(0, 4000).match(/\uFFFD/g)?.length ?? 0) > 8) return 'Atlas cannot read ' + file.name + '. Try a PDF, Word, Excel or PowerPoint file, a picture or a text file.';
    return text.trim() ? limited(file.name, text) : file.name + ' is empty.';
  } catch {
    return 'Atlas could not read ' + file.name + '. It may be damaged or locked with a password.';
  }
}
