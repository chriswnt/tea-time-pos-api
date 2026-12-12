import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requirePermission } from '../../middlewares/requirePermission.js';
import { validate } from '../../middlewares/validate.js';
import { paginationShape } from '../../validators/common.js';
import { errors } from '../../errors/AppError.js';
import { writeAudit } from '../../utils/audit.js';

const listQuery = z.object(paginationShape).strict();
const createBody = z.object({
  email: z.string().trim().email().max(254),
  name: z.string().trim().min(1).max(120),
  role: z.enum(['CASHIER', 'FINANCE']),
}).strict();

export function createUsersRouter({ db, authenticate, limits }) {
  const router = Router();
  router.get('/users', authenticate, requirePermission('users:read'),
    validate({ query: listQuery }), asyncHandler(async (req, res) => {
      const { page, limit } = req.validated.query;
      const { rows } = await db.query(
        'SELECT id, name, email, role, active FROM profiles ORDER BY name, id LIMIT $1 OFFSET $2',
        [limit, (page - 1) * limit],
      );
      res.json({ data: rows });
    }));
  router.post('/users', authenticate, requirePermission('users:write'), limits.write,
    validate({ body: createBody }), asyncHandler(async (req, res) => {
      const { email, name, role } = req.validated.body;
      const profile = await db.withTransaction(async (tx) => {
        const directory = await tx.query("SELECT to_regclass('auth.users') AS users");
        if (!directory.rows[0].users) throw errors.serviceUnavailable('Direktori Supabase belum tersedia');
        const identity = await tx.query(
          'SELECT id, email FROM auth.users WHERE lower(email) = lower($1) AND email_confirmed_at IS NOT NULL AND deleted_at IS NULL',
          [email],
        );
        if (identity.rows.length !== 1) throw errors.notFound('Akun Supabase terverifikasi tidak ditemukan');
        const user = identity.rows[0];
        const result = await tx.query(
          'INSERT INTO profiles (id, email, name, role) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO NOTHING RETURNING id, email, name, role, active',
          [user.id, user.email, name, role],
        );
        if (!result.rowCount) throw errors.conflict('PROFILE_EXISTS', 'Akun sudah terhubung');
        await writeAudit(tx, { actorId: req.auth.profile.id, action: 'PROFILE_CREATE',
          entity: 'PROFILE', entityId: user.id, after: { role, active: true }, requestId: req.id });
        return result.rows[0];
      });
      res.status(201).json({ data: profile });
    }));
  return router;
}
