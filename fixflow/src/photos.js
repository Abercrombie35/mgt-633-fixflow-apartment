// Common upload limits for the server and the standalone portal.
export const MAX_PHOTOS = 3;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

const formats = { jpg: 'jpeg', jpeg: 'jpeg', png: 'png', gif: 'gif', webp: 'webp' };

export function photoMime(extension) {
  const format = formats[extension.toLowerCase().replace(/^\./, '')];
  return typeof format === 'string' ? `image/${format}` : null;
}

function hasImageHeader(type, bytes) {
  switch (type) {
    case 'jpeg':
      return bytes.length > 32 && bytes.startsWith('\xff\xd8\xff') && bytes.endsWith('\xff\xd9');
    case 'png':
      return bytes.length > 45 && bytes.startsWith('\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR')
        && bytes.endsWith('\x00\x00\x00\x00IEND\xae\x42\x60\x82');
    case 'gif':
      return bytes.length > 20 && /^(GIF87a|GIF89a)/.test(bytes) && bytes.endsWith(';');
    case 'webp': {
      if (bytes.length < 22 || !bytes.startsWith('RIFF') || !/^WEBPVP8[ LX]/.test(bytes.slice(8))) return false;
      const size = Array.from(bytes.slice(4, 8)).reduce((n, b, i) => n + b.charCodeAt(0) * 256 ** i, 0);
      return bytes.length === size + 8;
    }
    default:
      return false;
  }
}

function uploadError(message, code = 400) {
  return Object.assign(new Error(message), { code });
}

export function validatePhotoUploads(photos = []) {
  if (!Array.isArray(photos)) throw uploadError('Photos must be a list of attachments.');
  if (photos.length > MAX_PHOTOS) throw uploadError(`Attach up to ${MAX_PHOTOS} photos.`);
  return photos.map((url, index) => {
    const label = `Photo ${index + 1}`;
    const header = typeof url === 'string' && /^data:image\/(jpeg|png|gif|webp);base64,/.exec(url);
    if (!header) throw uploadError(`${label} must be a JPEG, PNG, GIF or WebP image.`);
    const type = header[1];
    const data = url.slice(header[0].length);
    if (data.length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4) throw uploadError(`${label} exceeds 5 MB.`, 413);
    if (!data || data.length % 4 || /[^a-z0-9+/]/i.test(data.replace(/={1,2}$/, ''))) {
      throw uploadError(`${label} has invalid image data. Try attaching it again.`);
    }
    const bytes = atob(data);
    if (bytes.length > MAX_PHOTO_BYTES) throw uploadError(`${label} exceeds 5 MB.`, 413);
    if (!hasImageHeader(type, bytes)) throw uploadError(`${label} appears damaged or is the wrong file type.`);
    return { url, data, type };
  });
}
