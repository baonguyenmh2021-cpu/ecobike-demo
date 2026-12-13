import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import PurchaseOrderDetailPage from '../../src/features/procurement/PurchaseOrderDetailPage';
import * as api from '../../src/features/procurement/procurement.api';
import { getSession, type AuthSession } from '../../src/features/auth/auth.api';
import { ApiRequestError } from '../../src/services/http-client';

vi.mock('../../src/features/procurement/procurement.api', async (original) => ({
  ...await original<typeof import('../../src/features/procurement/procurement.api')>(),
  purchaseDetail: vi.fn(), submitPurchase: vi.fn(), cancelApprovedPurchase: vi.fn(), cancelDraftPurchase: vi.fn(), recordSupplierSend: vi.fn(),
}));
vi.mock('../../src/features/auth/auth.api', () => ({ getSession: vi.fn() }));
const actions = [
  { name: 'submit', service: api.submitPurchase, status: 'DRAFT' },
  { name: 'cancel', service: api.cancelApprovedPurchase, status: 'APPROVED' },
  { name: 'cancel-draft', service: api.cancelDraftPurchase, status: 'DRAFT' },
  { name: 'send', service: api.recordSupplierSend, status: 'APPROVED' },
] as const;
type Success = Awaited<ReturnType<typeof api.submitPurchase>> & Awaited<ReturnType<typeof api.cancelDraftPurchase>>;
const success: Success = { approvalUseCase: 'UC50', id: '1', status: 'CANCELED', version: 2, total: '123456.78' };
function detail(id: string, status = 'DRAFT'): api.PurchaseDetail {
  return { id, code: `PO${id}`, status, version: 1, total: '123456.78', supplierId: '9', supplier: 'Test supplier',
    createdAt: '2026-12-01T00:00:00Z', approvedAt: '2026-12-02T00:00:00Z', approval: null, transmission: null,
    lines: [{ id: '1', productId: '3', sku: 'TEST-SKU', name: 'Test accessory', quantity: 1, received: 0, unitCost: '123456.78', total: '123456.78' }] };
}
async function setup(action: typeof actions[number]) {
  vi.mocked(api.purchaseDetail).mockImplementation(async (id) => detail(id, action.status));
  mount();
  await screen.findByRole('heading', { name: 'Chi tiết đơn nhập · PO1' });
  if (action.name === 'cancel') fireEvent.change(screen.getByLabelText('Lý do hủy đơn đã duyệt'), { target: { value: 'Verified cancellation reason' } });
  if (action.name === 'cancel-draft') {
    fireEvent.click(screen.getByText('Hủy bản nháp',{exact:true}));
    fireEvent.change(screen.getByLabelText('Lý do hủy đơn nháp'), { target: { value: 'Verified draft cancellation reason' } });
  }
  if (action.name === 'send') {
    fireEvent.change(screen.getByLabelText('Kênh đã gửi'), { target: { value: 'EMAIL' } });
    fireEvent.change(screen.getByLabelText('Mã tham chiếu gửi'), { target: { value: 'SEND-TEST-123' } });
    fireEvent.change(screen.getByLabelText('Thời điểm thực tế đã gửi'), { target: { value: '2026-12-03T12:00' } });
    fireEvent.change(screen.getByLabelText('URL bằng chứng gửi (HTTPS)'), { target: { value: 'https://example.test/proof' } });
  }
  const button = () => screen.getByRole('button', { name: action.name === 'submit' ? 'Trình duyệt đơn nhập' : action.name === 'cancel' ? 'Hủy đơn và giải phóng ngân sách' : action.name === 'cancel-draft' ? 'Hủy đơn nháp' : 'Ghi nhận đã gửi NCC' });
  const trigger = () => action.name === 'submit' ? fireEvent.click(button()) : fireEvent.submit(button().closest('form')!);
  return { trigger, button };
}
function mount() {
  render(<MemoryRouter initialEntries={['/management/purchase-orders/1']}>
    <Link to="/management/purchase-orders/2">Mở đơn khác</Link>
    <Routes><Route path="/management/purchase-orders/:id" element={<PurchaseOrderDetailPage />} /></Routes>
  </MemoryRouter>);
}

describe('Purchase order mutation/navigation recovery', () => {
  beforeEach(() => { vi.resetAllMocks(); vi.mocked(getSession).mockResolvedValue({ csrfToken: 'test-csrf' } as AuthSession); });

  it.each(actions)('$name ignores late success after switching orders and never refreshes the new order with old intent', async (action) => {
    let resolve!: (value: Success) => void;
    vi.mocked(action.service).mockReturnValueOnce(new Promise<Success>((r) => { resolve = r; }));
    const { trigger } = await setup(action);
    await act(async () => { trigger(); trigger(); });
    expect(action.service).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('link', { name: 'Mở đơn khác' }));
    await screen.findByRole('heading', { name: 'Chi tiết đơn nhập · PO2' });
    await act(async () => { resolve(success); });
    expect(screen.queryByText(/Đã trình Quản lý|Đã hủy đơn và|Đã hủy bản nháp|Đã ghi nhận gửi thủ công/)).toBeNull();
    expect(api.purchaseDetail).toHaveBeenCalledTimes(2);
    if (action.status === 'APPROVED') expect((screen.getByLabelText('Lý do hủy đơn đã duyệt') as HTMLTextAreaElement).value).toBe('');
    if (action.name === 'cancel-draft') {
      fireEvent.click(screen.getByText('Hủy bản nháp',{exact:true}));
      expect((screen.getByLabelText('Lý do hủy đơn nháp') as HTMLTextAreaElement).value).toBe('');
    }
  });

  it.each(actions)('$name does not submit after navigation while the session preflight is pending', async (action) => {
    let resolve!: (value: AuthSession) => void;
    vi.mocked(getSession).mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    const { trigger } = await setup(action);
    await act(async () => { trigger(); });
    fireEvent.click(screen.getByRole('link', { name: 'Mở đơn khác' }));
    await screen.findByRole('heading', { name: 'Chi tiết đơn nhập · PO2' });
    await act(async () => { resolve({ csrfToken: 'test-csrf' } as AuthSession); });
    expect(action.service).not.toHaveBeenCalled();
  });

  it.each(actions)('$name requires a fresh read after uncertain transport and retains the idempotency key for unchanged explicit retry', async (action) => {
    vi.mocked(action.service).mockRejectedValueOnce(new TypeError('Response lost')).mockResolvedValueOnce(success);
    const { trigger, button } = await setup(action);
    await act(async () => { trigger(); });
    expect(screen.getByRole('alert').textContent).toContain('Tải lại đơn để kiểm tra kết quả');
    expect(screen.getByRole('alert').textContent).not.toContain('Response lost');
    expect((button() as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { trigger(); }); expect(action.service).toHaveBeenCalledTimes(1);
    const first = vi.mocked(action.service).mock.calls[0];
    fireEvent.click(screen.getByRole('button', { name: 'Tải lại' }));
    await screen.findByRole('heading', { name: 'Chi tiết đơn nhập · PO1' });
    if (action.name === 'cancel-draft') fireEvent.click(screen.getByText('Hủy bản nháp',{exact:true}));
    await act(async () => { trigger(); });
    expect(action.service).toHaveBeenCalledTimes(2);
    expect(vi.mocked(action.service).mock.calls[1]).toEqual(first);
  });

  it('preserves confirmed submit proof when the following read fails and renders a single live success status', async () => {
    vi.mocked(api.submitPurchase).mockResolvedValue({ approvalUseCase: 'UC50' });
    const { trigger } = await setup(actions[0]);
    vi.mocked(api.purchaseDetail).mockRejectedValueOnce(new ApiRequestError('Read unavailable', 503));
    await act(async () => { trigger(); });
    expect(screen.getByRole('status').textContent).toContain('Đã trình Quản lý duyệt');
    expect(screen.getByRole('alert').textContent).toBe('Read unavailable');
    expect(screen.queryByRole('button', { name: 'Trình duyệt đơn nhập' })).toBeNull();
    expect(api.submitPurchase).toHaveBeenCalledTimes(1);
  });

  it.each([true,false])('shows only source-backed cancellation history (proof=%s), with no new business write', async (proven) => {
    vi.mocked(api.purchaseDetail).mockResolvedValue({...detail('1','CANCELED'),cancellation:proven
      ?{kind:'DRAFT',reason:'Original source reason',actorId:'9',recordedAt:'2026-12-13T17:00:00Z'}:null});
    mount();await screen.findByRole('heading',{name:'Thông tin hủy đơn'});
    if(proven){expect(screen.getByText('Original source reason')).toBeDefined();expect(screen.getByText('Tài khoản #9')).toBeDefined();}
    else expect(screen.getByText('Chưa có thông tin chi tiết về lần hủy này.')).toBeDefined();
    expect(screen.queryByRole('button',{name:'Trình duyệt đơn nhập'})).toBeNull();
    expect(screen.queryByRole('button',{name:'Hủy đơn nháp'})).toBeNull();
    expect(screen.queryByRole('button',{name:'Hủy đơn và giải phóng ngân sách'})).toBeNull();
    expect(getSession).not.toHaveBeenCalled();expect(api.cancelDraftPurchase).not.toHaveBeenCalled();
  });
});
