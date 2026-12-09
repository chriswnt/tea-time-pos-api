const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'application/pdf']);

const EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'application/pdf': 'pdf',
};

export function detectMimeType(buffer) {
  if (!buffer || buffer.length < 4) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png';
  }
  if (buffer.subarray(0, 4).toString('ascii') === '%PDF') {
    return 'application/pdf';
  }
  return null;
}

export function validateUpload(file) {
  if (!file) {
    return { ok: false, message: 'File wajib diunggah pada field "file"' };
  }
  if (!ALLOWED_MIME.has(file.mimetype)) {
    return { ok: false, message: 'Tipe file harus JPEG, PNG, atau PDF' };
  }
  const detected = detectMimeType(file.buffer);
  if (detected !== file.mimetype) {
    return { ok: false, message: 'Isi file tidak sesuai dengan tipe yang diklaim' };
  }
  return { ok: true, mimeType: detected, extension: EXTENSIONS[detected] };
}
