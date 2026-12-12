import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { loadConfig } from '../src/config/env.js';
import { createLogger } from '../src/config/logger.js';
import { createDb } from '../src/config/db.js';

const DEFAULT_PASSWORD = 'teatime123';

function buildUsers() {
  return [
    {
      role: 'OWNER',
      email: process.env.SEED_OWNER_EMAIL ?? 'owner@teatime.local',
      name: 'Owner Tea Time',
    },
    {
      role: 'CASHIER',
      email: process.env.SEED_CASHIER_EMAIL ?? 'kasir@teatime.local',
      name: 'Kasir Tea Time',
    },
    {
      role: 'FINANCE',
      email: process.env.SEED_FINANCE_EMAIL ?? 'finance@teatime.local',
      name: 'Finance Tea Time',
    },
  ];
}

async function findUserByEmail(supabase, email) {
  const target = email.toLowerCase();
  for (let page = 1; ; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) {
      throw new Error(`Gagal membaca daftar auth user: ${error.message}`);
    }
    const users = data?.users ?? [];
    const match = users.find((user) => user.email?.toLowerCase() === target);
    if (match) return match;
    if (users.length < 200) return null;
  }
}

async function ensureAuthUser(supabase, user, password) {
  const existing = await findUserByEmail(supabase, user.email);
  if (existing) return { ...existing, created: false };

  const { data, error } = await supabase.auth.admin.createUser({
    email: user.email,
    password,
    email_confirm: true,
    user_metadata: { name: user.name, role: user.role },
  });

  if (error) {
    const fallback = await findUserByEmail(supabase, user.email);
    if (fallback) return { ...fallback, created: false };
    throw new Error(`Gagal membuat auth user ${user.email}: ${error.message}`);
  }

  return { ...data.user, created: true };
}

export async function seedAuthUsers(db, { supabase, users, password, logger } = {}) {
  if (!supabase) throw new Error('Supabase client wajib diisi');
  if (!Array.isArray(users) || users.length === 0) throw new Error('Daftar user wajib diisi');

  const results = [];
  for (const user of users) {
    const authUser = await ensureAuthUser(supabase, user, password);

    const inserted = await db.query(
      `INSERT INTO profiles (id, email, name, role, active)
       VALUES ($1, $2, $3, $4, true)
       ON CONFLICT (id) DO NOTHING
       RETURNING id, email, name, role, active`,
      [authUser.id, user.email, user.name, user.role],
    );

    let profile = inserted.rows[0];
    if (!profile) {
      const existing = await db.query(
        'SELECT id, email, name, role, active FROM profiles WHERE id = $1',
        [authUser.id],
      );
      profile = existing.rows[0];
    }

    results.push({
      role: user.role,
      email: user.email,
      id: authUser.id,
      created: authUser.created,
      profile_created: Boolean(inserted.rows[0]),
      active: profile?.active ?? null,
      profile_role: profile?.role ?? null,
    });

    logger?.info(
      { role: user.role, email: user.email, id: authUser.id, created: authUser.created },
      'Auth user ready',
    );
  }

  return results;
}

async function runFromCli() {
  const config = loadConfig();
  if (!config.supabaseUrl || !config.supabaseServiceRoleKey) {
    throw new Error('SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib diisi untuk seed auth');
  }

  const logger = createLogger(config);
  const db = createDb({ ...config, logger });
  const supabase = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const password = process.env.SEED_PASSWORD ?? DEFAULT_PASSWORD;
  const users = buildUsers();

  try {
    const results = await seedAuthUsers(db, { supabase, users, password, logger });

    console.log('\nAuth users siap:');
    for (const result of results) {
      console.log(
        `- ${result.role.padEnd(7)} ${result.email}  id=${result.id}  ` +
          `${result.created ? '(dibuat)' : '(sudah ada)'}`,
      );
    }
    console.log(`\nPassword: ${password}`);
    console.log('Kredensial ini untuk development. Ganti sebelum production.');
  } finally {
    await db.close();
  }
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  runFromCli().catch((error) => {
    console.error(`Seed auth gagal: ${error.message}`);
    process.exitCode = 1;
  });
}
