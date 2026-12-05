// Unified Mobile QR Code Action Utilities
// Enables 1-tap "转发到微信扫码" (direct iOS Share Sheet PNG image -> WeChat -> long-press scan)
// and 1-tap "保存到相册" across Zhixue, Jyeoo, and 21cnjy login flows.
// Supports BOTH data:image/* base64 payloads AND remote https:// QR image URLs (e.g. open.weixin.qq.com).

import { File as ExpoFile, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Share } from 'react-native';

import { saveBase64ImageToPhotos } from 'edupi-duplex-audio';

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP = new Uint8Array(128).fill(255);
for (let i = 0; i < BASE64_CHARS.length; i++) {
  BASE64_LOOKUP[BASE64_CHARS.charCodeAt(i)] = i;
}

function stripDataUrlPrefix(raw: string): { base64: string; ext: 'png' | 'jpg'; mimeType: string; uti: string } {
  const trimmed = raw.trim();
  const match = trimmed.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,([\s\S]+)$/);
  if (match) {
    const kind = match[1].toLowerCase();
    const isJpeg = kind === 'jpeg' || kind === 'jpg';
    return {
      base64: match[2],
      ext: isJpeg ? 'jpg' : 'png',
      mimeType: isJpeg ? 'image/jpeg' : 'image/png',
      uti: isJpeg ? 'public.jpeg' : 'public.png',
    };
  }
  return {
    base64: trimmed,
    ext: 'png',
    mimeType: 'image/png',
    uti: 'public.png',
  };
}

function decodeBase64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  const len = clean.length;
  if (len === 0) return new Uint8Array(0);
  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;
  const outLen = Math.floor((len * 3) / 4) - padding;
  const bytes = new Uint8Array(outLen);
  let outIdx = 0;
  for (let i = 0; i < len; i += 4) {
    const c1 = BASE64_LOOKUP[clean.charCodeAt(i)] ?? 0;
    const c2 = BASE64_LOOKUP[clean.charCodeAt(i + 1)] ?? 0;
    const c3 = i + 2 < len && clean.charCodeAt(i + 2) !== 61 ? (BASE64_LOOKUP[clean.charCodeAt(i + 2)] ?? 0) : 0;
    const c4 = i + 3 < len && clean.charCodeAt(i + 3) !== 61 ? (BASE64_LOOKUP[clean.charCodeAt(i + 3)] ?? 0) : 0;
    const triple = (c1 << 18) | (c2 << 12) | (c3 << 6) | c4;
    if (outIdx < outLen) bytes[outIdx++] = (triple >> 16) & 0xff;
    if (outIdx < outLen) bytes[outIdx++] = (triple >> 8) & 0xff;
    if (outIdx < outLen) bytes[outIdx++] = triple & 0xff;
  }
  return bytes;
}

export interface QrActionResult {
  ok: boolean;
  error?: string;
}

async function materializeQrToCacheFile(
  rawImageOrUrl: string,
  prefix: string,
): Promise<{ file: ExpoFile; mimeType: string; uti: string }> {
  const input = rawImageOrUrl.trim();
  const safePrefix = (prefix || 'edupi-qr').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'edupi-qr';

  if (/^https?:\/\//i.test(input)) {
    const dest = new ExpoFile(Paths.cache, `${safePrefix}-${Date.now()}.png`);
    const downloaded = await ExpoFile.downloadFileAsync(input, dest, { idempotent: true });
    if (!downloaded.exists || downloaded.size < 64) {
      throw new Error('二维码图片下载失败，请刷新二维码后重试');
    }
    return { file: downloaded, mimeType: 'image/png', uti: 'public.png' };
  }

  const { base64, ext, mimeType, uti } = stripDataUrlPrefix(input);
  const bytes = decodeBase64ToBytes(base64);
  if (bytes.byteLength < 64) {
    throw new Error('二维码图片数据无效，请刷新二维码后重试');
  }
  const file = new ExpoFile(Paths.cache, `${safePrefix}-${Date.now()}.${ext}`);
  await file.write(bytes);
  return { file, mimeType, uti };
}

/**
 * Materializes a base64/data-URL or remote HTTPS QR image to a temp cache file
 * and opens the native iOS/Android Share Sheet so the teacher can forward it straight
 * to WeChat (e.g. 文件传输助手) and long-press to scan without saving to Photos first.
 */
export async function shareQrImageToWeChat(
  rawImageOrUrl: string,
  options: { prefix?: string; dialogTitle?: string } = {},
): Promise<QrActionResult> {
  const input = (rawImageOrUrl || '').trim();
  if (!input) {
    return { ok: false, error: '二维码尚未加载完成，请稍候 1 秒再试' };
  }
  try {
    const { file, mimeType, uti } = await materializeQrToCacheFile(input, options.prefix || 'edupi-qr');
    const canShare = await Sharing.isAvailableAsync();
    if (canShare) {
      await Sharing.shareAsync(file.uri, {
        mimeType,
        UTI: uti,
        dialogTitle: options.dialogTitle || '转发二维码到微信扫码',
      });
      return { ok: true };
    }

    await Share.share({
      title: options.dialogTitle || '转发二维码到微信扫码',
      url: file.uri,
    });
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : '转发二维码失败';
    if (/cancel|dismiss/i.test(message)) {
      return { ok: true };
    }
    return { ok: false, error: message };
  }
}

/**
 * Saves a base64/data-URL or remote HTTPS QR image directly to the device Photos library.
 */
export async function saveQrImageToPhotos(rawImageOrUrl: string): Promise<QrActionResult> {
  const input = (rawImageOrUrl || '').trim();
  if (!input) {
    return { ok: false, error: '二维码尚未加载完成，请稍候 1 秒再试' };
  }
  try {
    let base64Input = input;
    if (/^https?:\/\//i.test(input)) {
      const { file } = await materializeQrToCacheFile(input, 'edupi-qr-save');
      base64Input = await file.base64();
    }
    const res = await saveBase64ImageToPhotos(base64Input);
    if (!res.ok) {
      return { ok: false, error: res.error || '保存相册失败，也可直接截屏保存' };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '保存相册失败' };
  }
}
