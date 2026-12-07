import { execFile } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
/**
 * Görsellerdeki yazıyı sunucuda okur (Tesseract, Türkçe dil paketi). Görsel dışarıya gönderilmez.
 * Süslü yazı, fotoğraf üstüne yazılmış metin ve küçük harfler zayıf okunur; güven düşükse sonuç "low" olur ve kampanya sayılmaz.
 */
export class OcrUnavailableError extends Error { constructor() { super('Tesseract (OCR) kurulu değil.'); } }
export interface OcrResult { status: 'ok' | 'low' | 'empty'; text: string; lines: string[]; confidence: number; words: number }

let available: boolean | null = null;
export async function ocrAvailable(): Promise<boolean> {
  if (available !== null) return available;
  try { await run(process.env.TESSERACT_PATH ?? 'tesseract', ['--version'], { timeout: 5000 }); available = true; } catch { available = false; }
  return available;
}
export const _resetOcrAvailability = () => { available = null; };

/** Saf: Tesseract TSV çıktısını satırlara ve ortalama güvene çevirir. */
export function parseTsv(tsv: string): OcrResult {
  const lines = new Map<string, { words: string[]; conf: number[] }>(); const confs: number[] = []; let words = 0;
  for (const row of tsv.split('\n').slice(1)) {
    const c = row.split('\t'); if (c.length < 12 || c[0] !== '5') continue;
    const conf = Number(c[10]); const text = c.slice(11).join('\t').trim(); if (!text || !(conf >= 0)) continue;
    confs.push(conf); if (conf < 45) continue;                      // güveni çok düşük sözcükler metne alınmaz
    const key = `${c[2]}-${c[3]}-${c[4]}`; const l = lines.get(key) ?? { words: [], conf: [] }; l.words.push(text); l.conf.push(conf); lines.set(key, l); words++;
  }
  const outLines = [...lines.values()].map((l) => l.words.join(' ').replace(/\s+/g, ' ').trim()).filter((t) => t.length >= 2);
  const mean = confs.length ? confs.reduce((a, b) => a + b, 0) / confs.length : 0;
  const text = outLines.join('\n');
  return { status: words >= 2 && text.length >= 6 ? (mean >= 60 ? 'ok' : 'low') : 'empty', text, lines: outLines, confidence: Math.round(mean), words };
}

export async function ocrBuffer(buf: Buffer, ext = 'img'): Promise<OcrResult> {
  if (!(await ocrAvailable())) throw new OcrUnavailableError();
  const dir = await mkdtemp(join(tmpdir(), 'ragyu-ocr-'));
  try {
    const f = join(dir, `in.${ext}`); await writeFile(f, buf);
    const { stdout } = await run(process.env.TESSERACT_PATH ?? 'tesseract', [f, 'stdout', '-l', 'tur', '--psm', '11', 'tsv'], { timeout: 40_000, maxBuffer: 8 * 1024 * 1024 });
    return parseTsv(stdout);
  } finally { await rm(dir, { recursive: true, force: true }).catch(() => undefined); }
}
