import {requestJson} from '../../services/http-client';
export interface InventoryRow {
  id: string; sku: string; name: string; kind: string; status: string;
  onHand: number | null; reserved: number | null; quarantine: number | null; minimum: number | null;
  available: string | null; state: 'OK' | 'LOW' | 'INCONSISTENT';
  incoming: string; outgoing: string; net: string; ledgerBalance: string; ledgerMatches: boolean | null;
}
export interface InventoryReport {
  at: string; from: string; to: string; timezone: string; page: number; pageSize: number; total: number;
  entries: InventoryRow[]; movementTotal?: number; unitTotal?: number;
  movementPage?: number; unitPage?: number;
  physicalUnits?: number; serialMatches?: boolean | null;
  movements?: {id: string; type: string; quantity: number; source: string; sourceId: string; at: string; vehicleUnitId: string | null}[];
  units?: {id: string; frame: string; status: string; physical: boolean}[];
  unitStates?: {status: string; quantity: number}[];
}
export const inventoryReport = (query: URLSearchParams, id?: string) =>
  requestJson<InventoryReport>(`/reports/inventory${id ? '/' + encodeURIComponent(id) : ''}?${query}`);
