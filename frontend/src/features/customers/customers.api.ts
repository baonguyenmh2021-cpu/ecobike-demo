import { requestJson } from '../../services/http-client';

export interface CustomerProfile {
  id: string;
  username: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  emailVerified: boolean;
}

export function getCustomerProfile() {
  return requestJson<CustomerProfile>('/customers/me');
}

export function updateCustomerName(fullName: string, csrfToken: string) {
  return requestJson<CustomerProfile>('/customers/me', {
    method: 'PATCH', headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({ fullName }),
  });
}

export function requestCustomerEmailChange(newEmail: string, csrfToken: string) {
  return requestJson<{ status: string; newEmail: string }>('/customers/me/email-change', {
    method: 'POST', headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({ newEmail }),
  });
}

export function verifyCustomerEmailChange(code: string, csrfToken: string) {
  return requestJson<CustomerProfile>('/customers/me/email-change/verify', {
    method: 'POST', headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({ code }),
  });
}
