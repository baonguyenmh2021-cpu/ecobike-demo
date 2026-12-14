import { requestJson } from '../../services/http-client';

export interface CustomerProfile {
  id: string;
  username: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  emailVerified: boolean;
}

export interface UpdateCustomerProfileInput {
  fullName: string;
  phone?: string | null;
}

export function getCustomerProfile() {
  return requestJson<CustomerProfile>('/customers/me');
}

export function updateCustomerProfile(
  input: UpdateCustomerProfileInput,
  csrfToken: string,
) {
  return requestJson<CustomerProfile>('/customers/me', {
    method: 'PATCH',
    headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify(input),
  });
}

export function updateCustomerName(fullName: string, csrfToken: string) {
  return updateCustomerProfile({ fullName }, csrfToken);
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
