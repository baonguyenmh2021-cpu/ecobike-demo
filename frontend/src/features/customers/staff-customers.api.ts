import { requestJson } from '../../services/http-client';

export interface StaffCustomer {
  id: string;
  kind: 'ACCOUNT' | 'GUEST';
  fullName: string;
  phone: string | null;
  email: string | null;
  phoneVerified: boolean;
  emailVerified: boolean;
}

export interface StaffCustomerInput {
  fullName: string;
  phone: string;
  email: string;
  reason: string;
}

export function listStaffCustomers(page: number, q: string) {
  const params = new URLSearchParams({ page: String(page), limit: '20' });
  if (q) params.set('q', q);
  return requestJson<{ items: StaffCustomer[]; meta: {
    page: number; limit: number; totalItems: number; totalPages: number;
  } }>(`/staff/customers?${params}`);
}

export function getStaffCustomer(id: string) {
  return requestJson<StaffCustomer>(`/staff/customers/${encodeURIComponent(id)}`);
}

export function createStaffCustomer(input: StaffCustomerInput, csrfToken: string,
  idempotencyKey: string) {
  return requestJson<StaffCustomer>('/staff/customers', { method: 'POST',
    headers: { 'X-CSRF-Token': csrfToken, 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(input) });
}

export function updateStaffCustomer(id: string, input: StaffCustomerInput,
  csrfToken: string) {
  return requestJson<StaffCustomer>(`/staff/customers/${encodeURIComponent(id)}`, {
    method: 'PATCH', headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify(input),
  });
}
