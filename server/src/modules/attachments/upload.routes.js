import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { limiter } from '../../utils/rateLimit.js';
import { fileTypeFromBuffer } from 'file-type';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { env } from '../../config/env.js';
import { requireAuth } from '../../middlewares/auth.js';
import { badRequest } from '../../utils/errors.js';
import { randomToken } from '../../utils/tokens.js';

export const UPLOAD_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../uploads');
mkdirSync(UPLOAD_DIR, { recursive: true });

const MAX_SIZE = 10 * 1024 * 1024; // 10 MB
const IMAGES = new Map([['image/png', 'png'], ['image/jpeg', 'jpg'], ['image/gif', 'gif'], ['image/webp', 'webp']]);
const OOXML = new Map([
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx'],
  ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'pptx'],
]);
const LEGACY_OFFICE = new Map([['application/msword', 'doc'], ['application/vnd.ms-excel', 'xls'], ['application/vnd.ms-powerpoint', 'ppt']]);
const TEXT = new Map([['text/plain', 'txt'], ['text/csv', 'csv'], ['application/json', 'json']]);
// SVG / HTML are deliberately not allowed: they can carry scripts.

/** Decides the real type from the file's bytes (the browser-supplied type is not trusted). */
async function sniff(buffer, declared) {
  const detected = await fileTypeFromBuffer(buffer);
  if (detected) {
    if (IMAGES.has(detected.mime)) return { mime: detected.mime, ext: IMAGES.get(detected.mime) };
    if (detected.mime === 'application/pdf') return { mime: detected.mime, ext: 'pdf' };
    if (OOXML.has(detected.mime) && OOXML.has(declared)) return { mime: detected.mime, ext: OOXML.get(detected.mime) };
    if (detected.mime === 'application/zip' && (declared === 'application/zip' || OOXML.has(declared))) return declared === 'application/zip' ? { mime: declared, ext: 'zip' } : { mime: declared, ext: OOXML.get(declared) };
    if (detected.mime === 'application/x-cfb' && LEGACY_OFFICE.has(declared)) return { mime: declared, ext: LEGACY_OFFICE.get(declared) };
    return null;
  }
  if (TEXT.has(declared)) {
    const head = buffer.subarray(0, 8192);
    if (head.includes(0)) return null;
    try { new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, Math.min(buffer.length, 200_000))); } catch { return null; }
    return { mime: declared, ext: TEXT.get(declared) };
  }
  return null;
}

const s3 = env.s3.bucket
  ? new S3Client({ region: env.s3.region, endpoint: env.s3.endpoint, forcePathStyle: !!env.s3.endpoint, credentials: { accessKeyId: env.s3.accessKeyId, secretAccessKey: env.s3.secretAccessKey } })
  : null;

async function store(buffer, name, mime, ext) {
  const id = `${randomToken(12)}.${ext}`;
  if (s3) {
    await s3.send(new PutObjectCommand({
      Bucket: env.s3.bucket, Key: `uploads/${id}`, Body: buffer, ContentType: mime, CacheControl: 'public, max-age=31536000, immutable',
      ContentDisposition: IMAGES.has(mime) ? 'inline' : `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
    }));
    return `${env.s3.publicUrl}/uploads/${id}`;
  }
  await fs.writeFile(path.join(UPLOAD_DIR, id), buffer);
  return `/uploads/${id}`;
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_SIZE, files: 1 } });
const uploadLimiter = limiter({ windowMs: 60_000, limit: 30, message: 'You are uploading too fast. Try again in a minute.' });

const router = Router();

router.post('/uploads', requireAuth, uploadLimiter, upload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('Choose a file to upload');
  const kind = await sniff(req.file.buffer, req.file.mimetype);
  if (!kind) throw badRequest('That file type is not allowed. Use images, PDF, Office files, text, CSV, JSON or ZIP.');
  const name = path.basename(req.file.originalname).slice(0, 120);
  const url = await store(req.file.buffer, name, kind.mime, kind.ext);
  res.status(201).json({ url, name, size: req.file.size, mime: kind.mime });
});

export default router;
