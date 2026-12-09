import { createClient } from '@supabase/supabase-js';
import { AppError } from '../errors/AppError.js';
import { ErrorCodes } from '../errors/codes.js';

function unavailable() {
  return new AppError(
    503,
    ErrorCodes.SERVICE_UNAVAILABLE,
    'Storage belum dikonfigurasi',
  );
}

export function createSupabaseStorage(config) {
  if (!config.supabaseUrl || !config.supabaseServiceRoleKey) {
    return {
      configured: false,
      async upload() {
        throw unavailable();
      },
      async createSignedUrl() {
        throw unavailable();
      },
      async remove() {
        return;
      },
    };
  }

  const client = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const bucket = config.storageBucket;

  return {
    configured: true,
    async upload(path, buffer, contentType) {
      const { error } = await client.storage
        .from(bucket)
        .upload(path, buffer, { contentType, upsert: false });
      if (error) {
        throw new AppError(503, ErrorCodes.SERVICE_UNAVAILABLE, 'Upload storage gagal');
      }
    },
    async createSignedUrl(path, expiresIn) {
      const { data, error } = await client.storage.from(bucket).createSignedUrl(path, expiresIn);
      if (error || !data?.signedUrl) {
        throw new AppError(503, ErrorCodes.SERVICE_UNAVAILABLE, 'Signed URL gagal dibuat');
      }
      return data.signedUrl;
    },
    async remove(path) {
      await client.storage.from(bucket).remove([path]);
    },
  };
}
