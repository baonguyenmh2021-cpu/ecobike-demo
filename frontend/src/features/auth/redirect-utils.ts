const AUTH_ENTRY_PATHS = new Set([
  '/login',
  '/register',
  '/verify-account',
  '/forgot-password',
  '/reset-password',
]);

export function sanitizeInternalRedirect(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return null;
  }
  if (trimmed.includes('\\') || /[\u0000-\u001F\u007F]/.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed, 'https://ecobike.local');
    if (parsed.origin !== 'https://ecobike.local') {
      return null;
    }
    if (AUTH_ENTRY_PATHS.has(parsed.pathname)) {
      return null;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

export function buildLoginPath(pathname: string, search = ''): string {
  if ((pathname === '/account' || pathname === '/change-password') && !search) {
    return '/login';
  }
  const safeTarget = sanitizeInternalRedirect(`${pathname}${search}`);
  if (!safeTarget) {
    return '/login';
  }
  return `/login?redirect=${encodeURIComponent(safeTarget)}`;
}

export function resolvePostLoginPath(
  sessionScope: 'FULL' | 'PASSWORD_CHANGE_ONLY',
  redirectTarget: string | null,
): string {
  if (sessionScope === 'PASSWORD_CHANGE_ONLY') {
    return '/change-password';
  }
  return redirectTarget ?? '/account';
}
