import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import sharp from 'sharp';
import { fail } from './db.js';

// Van javnog foldera /uploads: račune i kvarove čita samo prijavljen korisnik sa pravom.
export const UPLOAD_DIR = path.resolve(process.env.FLEET_UPLOAD_DIR || 'fleet-uploads');
export const receive = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } }).single('file');

export async function savePhoto(file) {
  if (!file) throw fail('Slika nije poslana.');
  let out;
  try {
    const img = sharp(file.buffer, { limitInputPixels: 60e6 });
    if (!['jpeg', 'png', 'webp', 'heif'].includes((await img.metadata()).format)) throw new Error('format');
    // ponovo snimljeno: skida EXIF (lokaciju) i sve što nije slika
    out = await img.rotate().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer();
  } catch { throw fail('Fajl nije ispravna slika (JPG, PNG ili WebP).'); }
  const key = `${randomBytes(18).toString('hex')}.jpg`;
  await mkdir(UPLOAD_DIR, { recursive: true });
  await writeFile(path.join(UPLOAD_DIR, key), out, { mode: 0o600 });
  return key;
}
