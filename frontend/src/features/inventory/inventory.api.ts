import { requestJson } from '../../services/http-client';

export interface ReservationRow {
  id: string; status: string; quantity: number; orderCode: string;
  orderStatus: string; sku: string; name: string; productKind: string;
  expiresAt: string;
}
export interface ReservationDetail extends ReservationRow {
  vehicleUnitId: string | null; vehicleFrameNumber: string | null;
}
export interface VehicleCandidate { id: string; frameNumber: string; status: string }
export const statusLabel = (value: string) => ({
  CONFIRMED: 'Đã xác nhận', PICKED: 'Đã soạn hàng', HELD: 'Chờ xuất',
  ISSUED: 'Đã xuất', AVAILABLE: 'Khả dụng', RESERVED: 'Đã giữ',
} as Record<string, string>)[value] ?? value;

export const listReservations = (page: number) => requestJson<{
  page: number; pageSize: number; total: number; reservations: ReservationRow[]
}>(`/inventory/reservations?page=${page}`);
export const getReservation = (id: string) =>
  requestJson<ReservationDetail>(`/inventory/reservations/${encodeURIComponent(id)}`);
export const getVehicleCandidates = (id: string) => requestJson<{ vehicles: VehicleCandidate[] }>(
  `/inventory/reservations/${encodeURIComponent(id)}/vehicles`);
export const issueReservation = (id: string, vehicleUnitId: string | undefined, csrf: string) =>
  requestJson<{ status: string; changed: boolean }>(
    `/inventory/reservations/${encodeURIComponent(id)}/issue`, {
      method: 'POST', headers: { 'X-CSRF-Token': csrf },
      body: JSON.stringify(vehicleUnitId ? { vehicleUnitId } : {}),
    });
