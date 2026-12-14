import { requestJson } from '../../services/http-client';

export interface CartItem {
  id: string;
  sku: string;
  name: string;
  quantity: number;
  unitPrice: string;
  available: number;
  canCheckout: boolean;
  imageUrl: string | null;
  lineTotal: string;
}

export interface Cart {
  guest?: boolean;
  items: CartItem[];
  subtotal: string;
  canCheckout: boolean;
  csrfToken: string;
  note: string;
}

export const getCart = () => requestJson<Cart>('/carts');

export const addCartItem = (sku: string, quantity: number, csrfToken: string) =>
  requestJson<Cart>('/carts/items', { method: 'POST',
    headers: { 'X-CSRF-Token': csrfToken }, body: JSON.stringify({ sku, quantity }) });

export const updateCartItem = (sku: string, quantity: number, csrfToken: string) =>
  requestJson<Cart>(`/carts/items/${encodeURIComponent(sku)}`, { method: 'PATCH',
    headers: { 'X-CSRF-Token': csrfToken }, body: JSON.stringify({ quantity }) });

export const removeCartItem = (sku: string, csrfToken: string) =>
  requestJson<Cart>(`/carts/items/${encodeURIComponent(sku)}`, { method: 'DELETE',
    headers: { 'X-CSRF-Token': csrfToken } });
