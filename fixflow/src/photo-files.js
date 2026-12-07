import fs from 'node:fs';
import path from 'node:path';
import { ROOT, DATA_DIR } from './data.js';
import { MAX_PHOTO_BYTES, MAX_PHOTOS, photoMime, validatePhotoUploads } from './photos.js';

export const UPLOADS = path.join(ROOT, 'results', 'uploads');
export const FIXTURE_PHOTOS = path.join(DATA_DIR, 'photos');

export function withinDirectory(base, name) {
  const file = path.resolve(base, name);
  const relative = path.relative(base, file);
  return relative && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative) ? file : null;
}

// Older saved attachments may be missing or damaged. Keep the request readable and
// let triage indicate how many attachments could actually be sent for review.
export function requestImages(photos = []) {
  return photos.slice(0, MAX_PHOTOS).flatMap((url) => {
    const fromUpload = /^\/uploads\/([\w.-]+)$/.exec(url);
    const fromFixture = /^\/data\/photos\/([\w./-]+)$/.exec(url);
    if (!fromUpload && !fromFixture) return [];
    const file = fromUpload ? withinDirectory(UPLOADS, fromUpload[1]) : withinDirectory(FIXTURE_PHOTOS, fromFixture[1]);
    if (!file) return [];
    const mime = photoMime(path.extname(file));
    if (!mime) return [];
    try {
      if (fs.statSync(file).size > MAX_PHOTO_BYTES) return [];
      const data = `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
      return [validatePhotoUploads([data])[0].url];
    } catch (error) {
      return [];
    }
  });
}
