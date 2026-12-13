import { requestJson } from '../../services/http-client';

export interface AuthSession {
  user: {
    id: string;
    username: string;
    roleId: string;
    roleCode?: string;
    roleName?: string;
    fullName?: string;
  };
  sessionScope: 'FULL' | 'PASSWORD_CHANGE_ONLY';
  permissions: string[];
  csrfToken: string;
  expiresAt: string;
}

export function login(identifier: string, password: string) {
  return requestJson<Omit<AuthSession, 'csrfToken'>>('/auth/login', {
    method: 'POST', body: JSON.stringify({ identifier, password }),
  });
}

export function registerAccount(input: { username: string; email: string;
  fullName: string; password: string; confirmPassword: string }) {
  return requestJson<{ status: string }>('/auth/register', {
    method: 'POST', body: JSON.stringify(input),
  });
}

export function verifyAccount(email: string, code: string) {
  return requestJson<{ status: string }>('/auth/verify', {
    method: 'POST', body: JSON.stringify({ email, code }),
  });
}

export function resendVerification(email: string) {
  return requestJson<{ status: string }>('/auth/resend-verification', {
    method: 'POST', body: JSON.stringify({ email }),
  });
}

export function requestPasswordReset(email: string) {
  return requestJson<{ status: string }>('/auth/request-password-reset', {
    method: 'POST', body: JSON.stringify({ email }),
  });
}

export function resetPassword(input: { email: string; code: string;
  newPassword: string; confirmPassword: string }) {
  return requestJson<{ status: string }>('/auth/reset-password', {
    method: 'POST', body: JSON.stringify(input),
  });
}

export function getSession() {
  return requestJson<AuthSession>('/auth/me');
}

export function logout(csrfToken: string) {
  return requestJson<void>('/auth/logout', {
    method: 'POST', headers: { 'X-CSRF-Token': csrfToken },
  });
}

export function changePassword(
  csrfToken: string,
  currentPassword: string,
  newPassword: string,
  confirmPassword: string,
) {
  return requestJson<{ status: string; reauthenticationRequired: boolean }>(
    '/auth/change-password', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken },
      body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
    },
  );
}
