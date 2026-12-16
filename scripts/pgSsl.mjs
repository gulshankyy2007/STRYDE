const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function buildPgSslConfig(connectionString, env = process.env) {
  if (!connectionString) {
    throw new Error('DATABASE_URL environment variable is not configured');
  }

  let hostname = '';
  let sslMode = '';
  try {
    const parsed = new URL(connectionString);
    hostname = parsed.hostname.toLowerCase();
    sslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
  } catch {
    hostname = '';
    sslMode = '';
  }

  const isLocalHost = LOCAL_HOSTS.has(hostname);
  const isProduction = env.CONTEXT === 'production' || env.NODE_ENV === 'production';
  const wantsPlaintext = env.DATABASE_SSL === 'false' || sslMode === 'disable';

  if (wantsPlaintext) {
    if (isProduction || !isLocalHost) {
      throw new Error(
        'Refusing to disable PostgreSQL TLS for production or non-local database connections.'
      );
    }
    return false;
  }

  const rawCa = env.DATABASE_SSL_CA?.trim();
  if (rawCa) {
    return {
      rejectUnauthorized: true,
      ca: rawCa.replace(/\\n/g, '\n'),
    };
  }

  return { rejectUnauthorized: true };
}
