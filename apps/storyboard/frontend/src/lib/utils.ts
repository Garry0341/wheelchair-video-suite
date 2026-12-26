import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function uid(prefix = 'blk'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function uuidv4(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function formatSec(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${String(m).padStart(2, '0')}:${r.toFixed(1).padStart(4, '0')}`;
}

export function countSpokenChars(text: string): number {
  // 去掉 markdown 标记与空白，保留中文字和英文单词数近似
  const cleaned = text.replace(/[*_`~#>\[\]()]/g, '').replace(/\s+/g, '');
  return Math.max(1, cleaned.length);
}

export function calcDurationByCpm(text: string, cpm: number): number {
  const chars = countSpokenChars(text);
  const safeCpm = Math.max(80, cpm);
  return Math.max(0.8, Math.round(((chars / safeCpm) * 60) * 10) / 10);
}

export function calcCpm(text: string, durationSec: number): number {
  const chars = countSpokenChars(text);
  const safeDur = Math.max(0.3, durationSec);
  return Math.round((chars / safeDur) * 60);
}

export function estimateTokens(text: string): number {
  const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  const other = text.length - cjk;
  return Math.max(1, Math.round(cjk * 1.45 + other / 3.8));
}
