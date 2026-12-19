import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

if (fs.existsSync('.env')) {
  for (const line of fs.readFileSync('.env', 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      let v = trimmed.slice(eq + 1).trim();
      if (
        (v.startsWith('"') && v.endsWith('"')) ||
        (v.startsWith("'") && v.endsWith("'"))
      ) {
        v = v.slice(1, -1);
      }
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

// Safe startup validation without logging any secret values
if (!process.env.DATABASE_URL?.trim()) {
  console.warn('[startup] DATABASE_URL is not set. Database-backed endpoints will be unavailable.');
} else {
  try {
    const parsedDbUrl = new URL(process.env.DATABASE_URL.trim());
    if (parsedDbUrl.protocol !== 'postgres:' && parsedDbUrl.protocol !== 'postgresql:') {
      console.warn('[startup] DATABASE_URL must use postgres:// or postgresql:// protocol.');
    } else if (!parsedDbUrl.password) {
      console.warn(
        '[startup] DATABASE_URL has no password component. SCRAM/password-authenticated PostgreSQL servers will reject connections.'
      );
    }
  } catch {
    console.warn('[startup] DATABASE_URL is not a valid URL.');
  }
}

const outDir = path.resolve('.netlify-local-fn');
fs.mkdirSync(outDir, { recursive: true });

const fnNames = [
  'health',
  'auth-login',
  'auth-logout',
  'auth-me',
  'auth-register',
  'auth-accept-invite',
  'auth-switch-context',
  'account-password',
  'admin-users',
  'admin-overview',
  'admin-audit',
  'admin-sync',
  'admin-maintenance',
  'mutate',
  'sessions',
];
execFileSync(
  'npx',
  [
    'esbuild',
    ...fnNames.map((n) => path.resolve(`netlify/functions/${n}.ts`)),
    `--outdir=${outDir}`,
    '--bundle',
    '--platform=node',
    '--format=cjs',
    '--out-extension:.js=.cjs',
    '--packages=external',
  ],
  { stdio: 'inherit' }
);

const ROUTES = {};
for (const name of fnNames) {
  const mod = await import(path.join(outDir, `${name}.cjs`));
  ROUTES[`/.netlify/functions/${name}`] = mod.handler || mod.default?.handler;
}

const PORT = Number(process.env.FUNCTIONS_PORT || 9999);

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  const handler = ROUTES[urlPath];

  if (!handler) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: `Function not found: ${urlPath}` }));
    return;
  }

  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length > 0 ? Buffer.concat(chunks).toString('utf8') : null;

  const parsedUrl = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const queryStringParameters = Object.fromEntries(parsedUrl.searchParams.entries());

  try {
    const result = await handler(
      {
        httpMethod: req.method || 'GET',
        headers: req.headers,
        body,
        path: urlPath,
        rawUrl: `http://127.0.0.1:${PORT}${req.url}`,
        rawQuery: parsedUrl.search.replace(/^\?/, ''),
        queryStringParameters,
        multiValueQueryStringParameters: {},
        multiValueHeaders: {},
        isBase64Encoded: false,
      },
      {}
    );

    res.writeHead(result?.statusCode || 200, result?.headers || { 'Content-Type': 'application/json' });
    res.end(result?.body || '');
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Internal error' }));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`STRYDE local Netlify Functions running at http://127.0.0.1:${PORT}/.netlify/functions`);
});
