export type AccessMode = 'authenticated_cloud' | 'guest_unauthenticated';

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  role: 'athlete' | 'admin';
  hasAthleteAccess?: boolean;
  createdAt?: string;
  lastLoginAt?: string | null;
  passwordChangedAt?: string | null;
}

export async function checkServerSession(fetchFn: typeof fetch = fetch): Promise<{
  authenticated: boolean;
  roleContext?: 'admin' | 'athlete';
  user?: AuthenticatedUser;
}> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { authenticated: false };
  }
  try {
    const res = await fetchFn('/.netlify/functions/auth-me', {
      method: 'GET',
      credentials: 'include',
    });
    if (!res.ok) return { authenticated: false };
    const data = await res.json();
    if (data.authenticated && data.user) {
      const hasAthleteAccess = Boolean(data.user.hasAthleteAccess || data.user.role === 'athlete');
      const roleContext: 'admin' | 'athlete' =
        data.roleContext === 'athlete' && hasAthleteAccess
          ? 'athlete'
          : data.user.role === 'admin'
          ? 'admin'
          : 'athlete';
      return {
        authenticated: true,
        roleContext,
        user: { ...data.user, hasAthleteAccess },
      };
    }
    return { authenticated: false };
  } catch {
    return { authenticated: false };
  }
}

export async function switchServerRoleContext(
  context: 'admin' | 'athlete',
  fetchFn: typeof fetch = fetch
): Promise<{ ok: boolean; roleContext?: 'admin' | 'athlete'; error?: string }> {
  const res = await fetchFn('/.netlify/functions/auth-switch-context', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ context }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, error: data.error || 'Context switch denied' };
  }
  return { ok: true, roleContext: data.roleContext };
}

export async function logoutServerSession(fetchFn: typeof fetch = fetch): Promise<void> {
  await fetchFn('/.netlify/functions/auth-logout', {
    method: 'POST',
    credentials: 'include',
  }).catch(() => {});

  if (typeof caches !== 'undefined') {
    try {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => !k.startsWith('workbox-precache')).map((k) => caches.delete(k))
      );
    } catch {
      // ignore cache cleanup errors
    }
  }
}
