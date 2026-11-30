import { requestJson } from '../../services/http-client';

export interface AuthSession {
  user: { id: string; username: string; roleId: string };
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
