import fs from 'node:fs';
import { Pool } from 'pg';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { buildPgSslConfig } from './pgSsl.mjs';

if (fs.existsSync('.env')) {
  for (const line of fs.readFileSync('.env', 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim();
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@stryde.fit';
const ADMIN_NAME = process.env.ADMIN_NAME || 'STRYDE Admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;

if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 8) {
  console.error('ADMIN_PASSWORD env var (min 8 chars) is required to bootstrap an admin account.');
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: buildPgSslConfig(process.env.DATABASE_URL, process.env),
});

async function main() {
  const hash = await bcrypt.hash(ADMIN_PASSWORD, 10);
  const existing = await pool.query('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [ADMIN_EMAIL]);
  if (existing.rows.length > 0) {
    await pool.query(
      `UPDATE users SET role = 'admin', status = 'active', password_hash = $1, updated_at = NOW()
       WHERE id = $2`,
      [hash, existing.rows[0].id]
    );
    console.log(`Updated existing admin account: ${ADMIN_EMAIL}`);
  } else {
    const id = `admin-${crypto.randomUUID()}`;
    await pool.query(
      `INSERT INTO users (id, name, email, password_hash, role, status)
       VALUES ($1, $2, $3, $4, 'admin', 'active')`,
      [id, ADMIN_NAME, ADMIN_EMAIL.toLowerCase(), hash]
    );
    console.log(`Bootstrapped initial admin account: ${ADMIN_EMAIL}`);
  }
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
