import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { formatDateTime, formatMoney } from '../promotions/promotions.api';
import {
  completePosOrder,
  deletePosDraft,
  posDraftDetail,
  posDraftsList,
  posOptions,
  posOrdersList,
  requestDiscountException,
  savePosDraft,
  type PosCompletedOrder,
  type PosCustomerOption,
  type PosDiscountPolicy,
  type PosDraft,
  type PosOrderListItem,
  type PosProductOption,
  type PosVehicleUnitOption,
} from './pos.api';
import './pos.css';
import PosDraftExitGuard from './PosDraftExitGuard';
import BankTransferInstructions from '../payments/BankTransferInstructions';
import { useOrderHold } from './OrderHoldStatus';

interface DraftLineEdit {
  productId: string;
  quantity: number;
}

export default function PosPage() {
  const session = useOutletContext<AuthSession>();
  const canPos = session.sessionScope === 'FULL' && session.permissions.includes('UC21');
  const canInvoice = session.sessionScope === 'FULL' && session.permissions.includes('UC22');

  const [products, setProducts] = useState<PosProductOption[]>([]);
  const [vehicleUnits, setVehicleUnits] = useState<PosVehicleUnitOption[]>([]);
  const [customers, setCustomers] = useState<PosCustomerOption[]>([]);
  const [policy, setPolicy] = useState<PosDiscountPolicy | null>(null);
  const [openDrafts, setOpenDrafts] = useState<PosDraft[]>([]);
  const [recentOrders, setRecentOrders] = useState<PosOrderListItem[]>([]);

  const [activeDraft, setActiveDraft] = useState<PosDraft | null>(null);
  const paymentHold = useOrderHold(activeDraft?.expiresAt ?? null, activeDraft ? 'PLACED' : 'NONE');
  const [customerId, setCustomerId] = useState('');
  const [lines, setLines] = useState<DraftLineEdit[]>([]);
  const [addProductId, setAddProductId] = useState('');
  const [addQty, setAddQty] = useState(1);
  const [promotionCode, setPromotionCode] = useState('');
  const [manualDiscount, setManualDiscount] = useState('');
  const [note, setNote] = useState('');

  // UC56 submission state
  const [exceptionReason, setExceptionReason] = useState('');
  const [exceptionBusy, setExceptionBusy] = useState(false);

  // Payment & handover state
  const [assignments, setAssignments] = useState<Record<string, string[]>>({});
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'BANK_TRANSFER'>('CASH');
  const [bankReference, setBankReference] = useState('');
  const [paidConfirmed, setPaidConfirmed] = useState(false);
  const [issueInvoice, setIssueInvoice] = useState(false);
  const [completedReceipt, setCompletedReceipt] = useState<PosCompletedOrder | null>(null);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  const saveOp = useRef<{ fingerprint: string; key: string } | null>(null);
  const exceptionOp = useRef<{ fingerprint: string; key: string } | null>(null);
  const completeOp = useRef<{ fingerprint: string; key: string } | null>(null);
  const savingRef=useRef(false);
  const [exitAction,setExitAction]=useState<(()=>void)|null>(null);

  useEffect(() => {
    if (!canPos) {
      setLoading(false);
      setError('Tài khoản không có quyền bán hàng tại quầy.');
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([posOptions(''), posDraftsList('OPEN', 1), posOrdersList(1)])
      .then(([opts, draftsRes, ordersRes]) => {
        if (!active) return;
        setProducts(opts.products);
        setVehicleUnits(opts.vehicleUnits);
        setCustomers(opts.customers);
        setPolicy(opts.policy);
        setOpenDrafts(draftsRes.drafts);
        setRecentOrders(ordersRes.orders);
        if (!addProductId && opts.products[0]) {
          setAddProductId(opts.products[0].id);
        }
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Không tải được dữ liệu quầy POS.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [canPos, reloadTick]);

  function loadDraftIntoEditor(draft: PosDraft) {
    setActiveDraft(draft);
    setCustomerId(draft.customerId ?? '');
    setLines(draft.items.map((i) => ({ productId: i.productId, quantity: i.quantity })));
    setPromotionCode(draft.promotionCode ?? '');
    setManualDiscount(Number(draft.manualDiscountAmount) > 0 ? draft.manualDiscountAmount : '');
    setNote(draft.note ?? '');
    setPaidConfirmed(false);
    setCompletedReceipt(null);
    setError('');
    setNotice('');

    const nextAssign: Record<string, string[]> = {};
    const avail = draft.availableVehicles ?? vehicleUnits;
    for (const item of draft.items) {
      if (item.productKind === 'VEHICLE') {
        const candidates = avail.filter((v) => v.productId === item.productId).map((v) => v.id);
        nextAssign[item.productId] = Array.from({ length: item.quantity }, (_, idx) => candidates[idx] ?? '');
      }
    }
    setAssignments(nextAssign);
  }

  function startNewDraft() {
    if(draftDirty||busy||exceptionBusy){setExitAction(()=>resetEditor);return;}
    resetEditor();
  }
  function resetEditor() {
    setActiveDraft(null);
    setCustomerId('');
    setLines(addProductId ? [{ productId: addProductId, quantity: 1 }] : []);
    setPromotionCode('');
    setManualDiscount('');
    setNote('');
    setAssignments({});
    setPaidConfirmed(false);
    setCompletedReceipt(null);
    setError('');
    setNotice('');
  }

  function clearSavedComposer(){
    setCustomerId('');setLines([]);setPromotionCode('');setManualDiscount('');setNote('');setAssignments({});
  }

  async function selectDraft(id: string) {
    if(draftDirty||busy||exceptionBusy){setExitAction(()=>()=>void openDraft(id));return;}
    await openDraft(id);
  }
  async function openDraft(id: string) {
    setError('');
    setNotice('');
    try {
      const detail = await posDraftDetail(id);
      loadDraftIntoEditor(detail);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không tải được chi tiết đơn nháp.');
    }
  }

  function addLine() {
    if (!addProductId || addQty < 1) return;
    setLines((prev) => {
      const existing = prev.find((l) => l.productId === addProductId);
      if (existing) {
        return prev.map((l) =>
          l.productId === addProductId ? { ...l, quantity: Math.min(100, l.quantity + addQty) } : l,
        );
      }
      return [...prev, { productId: addProductId, quantity: addQty }];
    });
    setNotice('');
  }

  function updateLineQty(productId: string, qty: number) {
    if (qty <= 0) {
      setLines((prev) => prev.filter((l) => l.productId !== productId));
      return;
    }
    setLines((prev) => prev.map((l) => (l.productId === productId ? { ...l, quantity: qty } : l)));
  }

  const draftDirty = Boolean(activeDraft ?
      (customerId !== (activeDraft.customerId ?? '') ||
        promotionCode.trim().toUpperCase() !== (activeDraft.promotionCode ?? '') ||
        (manualDiscount.trim() || '0.00') !==
          (Number(activeDraft.manualDiscountAmount) > 0 ? activeDraft.manualDiscountAmount : '0.00') ||
        (note.trim() || '') !== (activeDraft.note ?? '') ||
        JSON.stringify([...lines].sort((a, b) => Number(a.productId) - Number(b.productId))) !==
          JSON.stringify(
            activeDraft.items
              .map((i) => ({ productId: i.productId, quantity: i.quantity }))
              .sort((a, b) => Number(a.productId) - Number(b.productId)),
          )) : customerId||lines.length||promotionCode.trim()||manualDiscount.trim()||note.trim(),
  );

  async function handleSaveDraft(e: FormEvent) {
    e.preventDefault();
    await persistDraft();
  }
  async function persistDraft():Promise<boolean> {
    if (!canPos || busy || savingRef.current) return false;
    savingRef.current=true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const input = {
        customerId: customerId || null,
        items: lines,
        promotionCode: promotionCode.trim() ? promotionCode.trim().toUpperCase() : null,
        manualDiscountAmount: manualDiscount.trim() ? manualDiscount.trim() : null,
        note: note.trim() ? note.trim() : null,
        ...(activeDraft ? { expectedVersion: activeDraft.version } : {}),
      };
      const fp = JSON.stringify({ id: activeDraft?.id ?? null, ...input });
      if (saveOp.current?.fingerprint !== fp) {
        saveOp.current = { fingerprint: fp, key: crypto.randomUUID() };
      }
      const saved = await savePosDraft(activeDraft?.id ?? null, input, session.csrfToken, saveOp.current.key);
      const detail = await posDraftDetail(saved.id);
      loadDraftIntoEditor(detail);
      setNotice(
        activeDraft
          ? `Đã cập nhật đơn nháp #${detail.id} (phiên bản ${detail.version}). Nháp không giữ kho.`
          : `Đã lưu đơn nháp #${detail.id}. Nháp không tự giữ kho và được giữ khi đăng xuất.`,
      );
      setReloadTick((v) => v + 1);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể lưu đơn nháp POS.');
      return false;
    } finally {
      savingRef.current=false;
      setBusy(false);
    }
  }

  async function handleDeleteDraft() {
    if (!activeDraft || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await deletePosDraft(activeDraft.id, session.csrfToken, crypto.randomUUID());
      setActiveDraft(null);
      clearSavedComposer();
      setNotice(`Đã hủy đơn nháp #${activeDraft.id}.`);
      setReloadTick((v) => v + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể hủy đơn nháp.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestException(e: FormEvent) {
    e.preventDefault();
    if (!activeDraft || exceptionBusy || draftDirty) return;
    setExceptionBusy(true);
    setError('');
    setNotice('');
    try {
      const input = {
        draftId: activeDraft.id,
        expectedVersion: activeDraft.version,
        quoteHash: activeDraft.quoteHash,
        reason: exceptionReason.trim(),
      };
      const fp = JSON.stringify(input);
      if (exceptionOp.current?.fingerprint !== fp) {
        exceptionOp.current = { fingerprint: fp, key: crypto.randomUUID() };
      }
      const req = await requestDiscountException(input, session.csrfToken, exceptionOp.current.key);
      setExceptionReason('');
      const refreshed = await posDraftDetail(activeDraft.id);
      loadDraftIntoEditor(refreshed);
      setNotice(`Đã gửi yêu cầu duyệt giảm giá #${req.id} tới Chủ cửa hàng.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không gửi được yêu cầu duyệt giảm giá.');
    } finally {
      setExceptionBusy(false);
    }
  }

  async function handleCompleteOrder(e: FormEvent) {
    e.preventDefault();
    if (!activeDraft || busy || draftDirty) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const vehicleAssignments: Array<{ productId: string; vehicleUnitId: string }> = [];
      for (const item of activeDraft.items) {
        if (item.productKind === 'VEHICLE') {
          const chosen = assignments[item.productId] ?? [];
          for (let idx = 0; idx < item.quantity; idx += 1) {
            vehicleAssignments.push({
              productId: item.productId,
              vehicleUnitId: chosen[idx] ?? '',
            });
          }
        }
      }
      const input = {
        draftId: activeDraft.id,
        expectedVersion: activeDraft.version,
        quoteHash: activeDraft.quoteHash,
        paid: paidConfirmed,
        paymentMethod,
        ...(paymentMethod === 'BANK_TRANSFER' ? { bankReference: bankReference.trim().toUpperCase() } : {}),
        vehicleAssignments,
        issueInvoice,
      };
      const fp = JSON.stringify(input);
      if (completeOp.current?.fingerprint !== fp) {
        completeOp.current = { fingerprint: fp, key: crypto.randomUUID() };
      }
      const res = await completePosOrder(input, session.csrfToken, completeOp.current.key);
      setCompletedReceipt(res);
      setActiveDraft(null);
      clearSavedComposer();
      setPaidConfirmed(false);
      setBankReference('');
      setNotice(`Đã hoàn tất đơn tại quầy ${res.orderCode} và xuất kho thành công.`);
      setReloadTick((v) => v + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể chốt đơn bán tại quầy.');
    } finally {
      setBusy(false);
    }
  }

  const approvalReady =
    !activeDraft?.requiresApproval ||
    (activeDraft.latestApproval?.status === 'APPROVED' &&
      activeDraft.latestApproval.quoteMatches &&
      !activeDraft.latestApproval.expired);

  const unitPool = activeDraft?.availableVehicles ?? vehicleUnits;

  return (
    <main className="management-main pos-page">
      <PosDraftExitGuard dirty={draftDirty} pending={busy||exceptionBusy} onSave={persistDraft} localAction={exitAction} onLocalDone={()=>setExitAction(null)}/>
      <h1>Bán hàng tại quầy (POS)</h1>
      <p>
        Tạo đơn bán hàng tại quầy, áp dụng ưu đãi và nhận thanh toán.
      </p>

      {canPos && (
        <div className="pos-actions">
          <button type="button" className="pos-secondary-button" onClick={startNewDraft}>
            Tạo đơn nháp mới
          </button>
          <button
            type="button"
            className="pos-secondary-button"
            disabled={loading || busy}
            onClick={() => setReloadTick((v) => v + 1)}
          >
            Tải lại dữ liệu quầy
          </button>
        </div>
      )}

      {loading && <p role="status">Đang tải dữ liệu bán tại quầy…</p>}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="form-success">
          {notice}
        </p>
      )}

      {completedReceipt && (
        <section className="management-section pos-success-box" role="status">
          <h2>Biên nhận bán hàng · {completedReceipt.orderCode}</h2>
          <p>
            Trạng thái: <strong>{completedReceipt.status}</strong> · Thanh toán:{' '}
            <strong>{completedReceipt.paymentMethod === 'CASH' ? 'Tiền mặt' : `Chuyển khoản (${completedReceipt.bankReference})`}</strong> ·
            Tổng thu: <strong>{formatMoney(completedReceipt.total)}</strong>
          </p>
          {completedReceipt.promotionCode && (
            <p className="pos-note">
              Khuyến mãi: {completedReceipt.promotionCode} · Tổng giảm: {formatMoney(completedReceipt.discountAmount)}
            </p>
          )}
          {completedReceipt.issuedLines.some((l) => l.frameNumber) && (
            <p className="pos-note">
              Số khung đã xuất:{' '}
              {completedReceipt.issuedLines
                .filter((l) => l.frameNumber)
                .map((l) => l.frameNumber)
                .join(', ')}
            </p>
          )}
          <div className="pos-actions">
            {completedReceipt.invoice ? (
              <Link to={`/management/invoices/${completedReceipt.invoice.id}`}>
                Xem chứng từ {completedReceipt.invoice.code}
              </Link>
            ) : (
              canInvoice && (
                <Link to={`/management/invoices/new?orderId=${completedReceipt.orderId}`}>
                  Lập chứng từ nội bộ
                </Link>
              )
            )}
          </div>
        </section>
      )}

      {canPos && !loading && (
        <div className="pos-layout">
          <section className="pos-card">
            <h2>{activeDraft ? `Đơn nháp #${activeDraft.id} (v${activeDraft.version})` : 'Soạn đơn nháp POS'}</h2>
            {policy && (
              <p className="pos-note">
                Hạn mức nhân viên:{' '}
                {policy.configured
                  ? `${policy.maxAmount ? `tối đa ${formatMoney(policy.maxAmount)}` : ''}${policy.maxAmount && policy.maxPercent ? ' · ' : ''}${policy.maxPercent ? `tối đa ${Number(policy.maxPercent)}%` : ''}`
                  : 'Mọi giảm giá thủ công đều cần Chủ cửa hàng duyệt.'}
              </p>
            )}

            <form onSubmit={(e) => void handleSaveDraft(e)} className="pos-field">
              <div className="pos-field">
                <label htmlFor="pos-customer">Khách hàng (tùy chọn)</label>
                <select
                  id="pos-customer"
                  disabled={busy}
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                >
                  <option value="">Khách lẻ tại quầy</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} {c.phone ? `· ${c.phone}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="pos-grid-2">
                <div className="pos-field">
                  <label htmlFor="pos-add-product">Chọn sản phẩm</label>
                  <select
                    id="pos-add-product"
                    disabled={busy}
                    value={addProductId}
                    onChange={(e) => setAddProductId(e.target.value)}
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku} — {p.name} ({formatMoney(p.listPrice)} · tồn {p.available})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="pos-field">
                  <label htmlFor="pos-add-qty">Số lượng thêm</label>
                  <div className="pos-actions">
                    <input
                      id="pos-add-qty"
                      type="number"
                      min={1}
                      max={100}
                      disabled={busy}
                      value={addQty}
                      onChange={(e) => setAddQty(Math.max(1, Number(e.target.value) || 1))}
                    />
                    <button type="button" className="pos-secondary-button" disabled={busy || !addProductId} onClick={addLine}>
                      Thêm dòng
                    </button>
                  </div>
                </div>
              </div>

              {lines.length === 0 ? (
                <p className="pos-note">Chưa có sản phẩm trong đơn nháp.</p>
              ) : (
                <div>
                  {lines.map((line) => {
                    const prod = products.find((p) => p.id === line.productId);
                    return (
                      <div key={line.productId} className="pos-line-row">
                        <div>
                          <strong>{prod ? `${prod.sku} — ${prod.name}` : `Sản phẩm #${line.productId}`}</strong>
                          <p className="pos-note">
                            {prod ? `${formatMoney(prod.listPrice)} · khả dụng ${prod.available}` : ''}
                          </p>
                        </div>
                        <div className="pos-field">
                          <label htmlFor={`pos-qty-${line.productId}`}>SL</label>
                          <input
                            id={`pos-qty-${line.productId}`}
                            type="number"
                            min={1}
                            max={100}
                            disabled={busy}
                            value={line.quantity}
                            onChange={(e) => updateLineQty(line.productId, Number(e.target.value) || 1)}
                          />
                        </div>
                        <button
                          type="button"
                          className="pos-secondary-button"
                          disabled={busy}
                          onClick={() => updateLineQty(line.productId, 0)}
                        >
                          Xóa
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="pos-grid-2">
                <div className="pos-field">
                  <label htmlFor="pos-promo-code">Mã khuyến mãi (tùy chọn)</label>
                  <input
                    id="pos-promo-code"
                    maxLength={80}
                    disabled={busy}
                    value={promotionCode}
                    onChange={(e) => setPromotionCode(e.target.value)}
                    placeholder="VD: ECO10"
                  />
                </div>
                <div className="pos-field">
                  <label htmlFor="pos-manual-discount">Giảm giá đề xuất thêm (đ)</label>
                  <input
                    id="pos-manual-discount"
                    disabled={busy}
                    value={manualDiscount}
                    onChange={(e) => setManualDiscount(e.target.value)}
                    placeholder="0"
                  />
                </div>
              </div>

              <div className="pos-field">
                <label htmlFor="pos-note">Ghi chú đơn nháp</label>
                <textarea
                  id="pos-note"
                  maxLength={500}
                  disabled={busy}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>

              <div className="pos-actions">
                <button type="submit" className="primary-button" disabled={busy}>
                  {busy ? 'Đang lưu…' : activeDraft ? 'Lưu cập nhật nháp' : 'Lưu đơn nháp'}
                </button>
                {activeDraft && activeDraft.status === 'OPEN' && (
                  <button
                    type="button"
                    className="pos-danger-button"
                    disabled={busy}
                    onClick={() => void handleDeleteDraft()}
                  >
                    Hủy nháp
                  </button>
                )}
              </div>
            </form>
          </section>

          <section className="pos-card">
            <h2>Báo giá, duyệt ngoại lệ & thanh toán</h2>
            {!activeDraft && <p className="pos-note">Lưu đơn nháp hoặc chọn một đơn nháp đang mở để xem báo giá và thu tiền.</p>}

            {activeDraft && (
              <>
                {draftDirty && (
                  <p className="pos-warning" role="status">
                    Bạn đã sửa thông tin đơn nháp. Vui lòng bấm &quot;Lưu cập nhật nháp&quot; để cập nhật báo giá trước khi trình duyệt hoặc thu tiền.
                  </p>
                )}
                {activeDraft.promoError && (
                  <p className="form-error" role="alert">
                    Mã khuyến mãi: {activeDraft.promoError}
                  </p>
                )}

                <dl className="pos-summary-list">
                  <div className="pos-summary-row">
                    <dt>Tạm tính hàng</dt>
                    <dd>{formatMoney(activeDraft.subtotal)}</dd>
                  </div>
                  {Number(activeDraft.promoDiscountAmount) > 0 && (
                    <div className="pos-summary-row">
                      <dt>Giảm khuyến mãi ({activeDraft.promotionCode})</dt>
                      <dd>−{formatMoney(activeDraft.promoDiscountAmount)}</dd>
                    </div>
                  )}
                  {Number(activeDraft.manualDiscountAmount) > 0 && (
                    <div className="pos-summary-row">
                      <dt>Giảm giá đề xuất</dt>
                      <dd>−{formatMoney(activeDraft.manualDiscountAmount)}</dd>
                    </div>
                  )}
                  <div className="pos-summary-row">
                    <dt>Thuế</dt>
                    <dd>{formatMoney(activeDraft.taxAmount)}</dd>
                  </div>
                  <div className="pos-summary-row pos-summary-total">
                    <dt>Tổng thanh toán</dt>
                    <dd>{formatMoney(activeDraft.total)}</dd>
                  </div>
                </dl>

                {activeDraft.requiresApproval && (
                  <div className="pos-warning">
                    <strong>Yêu cầu duyệt giảm giá vượt mức</strong>
                    {activeDraft.latestApproval && activeDraft.latestApproval.quoteMatches ? (
                      <p className="pos-note">
                        Yêu cầu #{activeDraft.latestApproval.id}: trạng thái{' '}
                        <strong>{activeDraft.latestApproval.status}</strong>
                        {activeDraft.latestApproval.expired ? ' (Đã hết hạn)' : ''}
                        {activeDraft.latestApproval.approverUsername
                          ? ` · Duyệt bởi ${activeDraft.latestApproval.approverUsername}`
                          : ''}
                      </p>
                    ) : (
                      <p className="pos-note">
                        Mức giảm {formatMoney(activeDraft.totalDiscountAmount)} vượt thẩm quyền nhân viên; cần Owner duyệt trước khi thu tiền.
                      </p>
                    )}

                    {!approvalReady &&
                      (!activeDraft.latestApproval ||
                        !activeDraft.latestApproval.quoteMatches ||
                        activeDraft.latestApproval.status === 'REJECTED' ||
                        activeDraft.latestApproval.expired) && (
                        <form onSubmit={(e) => void handleRequestException(e)} className="pos-field" style={{ marginTop: 10 }}>
                          <label htmlFor="pos-exc-reason">Lý do trình Owner duyệt giảm giá</label>
                          <textarea
                            id="pos-exc-reason"
                            required
                            minLength={5}
                            maxLength={1000}
                            disabled={exceptionBusy || draftDirty}
                            value={exceptionReason}
                            onChange={(e) => setExceptionReason(e.target.value)}
                            placeholder="VD: Khách mua combo xe + phụ kiện, đề xuất giảm theo thỏa thuận tại quầy"
                          />
                          <button
                            type="submit"
                            className="pos-secondary-button"
                            disabled={exceptionBusy || draftDirty || activeDraft.items.length === 0}
                          >
                            {exceptionBusy ? 'Đang gửi…' : 'Trình Chủ cửa hàng duyệt ngoại lệ'}
                          </button>
                        </form>
                      )}
                  </div>
                )}

                <form onSubmit={(e) => void handleCompleteOrder(e)} className="pos-field">
                  <h3>Xuất kho & thu tiền tại quầy</h3>

                  {activeDraft.items
                    .filter((item) => item.productKind === 'VEHICLE')
                    .map((item) => {
                      const candidates = unitPool.filter((u) => u.productId === item.productId);
                      return Array.from({ length: item.quantity }, (_, idx) => (
                        <div key={`${item.productId}-${idx}`} className="pos-field">
                          <label htmlFor={`pos-unit-${item.productId}-${idx}`}>
                            Số khung xe · {item.sku} (#{idx + 1})
                          </label>
                          <select
                            id={`pos-unit-${item.productId}-${idx}`}
                            required
                            disabled={busy || draftDirty}
                            value={(assignments[item.productId] ?? [])[idx] ?? ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setAssignments((prev) => {
                                const arr = [...(prev[item.productId] ?? [])];
                                arr[idx] = val;
                                return { ...prev, [item.productId]: arr };
                              });
                            }}
                          >
                            <option value="">-- Chọn số khung khả dụng --</option>
                            {candidates.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.frameNumber}
                                {u.motorNumber ? ` · Motor ${u.motorNumber}` : ''}
                              </option>
                            ))}
                          </select>
                        </div>
                      ));
                    })}

                  <div className="pos-field">
                    <label htmlFor="pos-payment-method">Hình thức thanh toán</label>
                    <select
                      id="pos-payment-method"
                      disabled={busy || draftDirty}
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as 'CASH' | 'BANK_TRANSFER')}
                    >
                      <option value="CASH">Tiền mặt tại quầy</option>
                      <option value="BANK_TRANSFER">Chuyển khoản thủ công (đối chiếu mã giao dịch)</option>
                    </select>
                  </div>

                  {paymentMethod === 'BANK_TRANSFER' && (
                    <><BankTransferInstructions key={activeDraft.id} amountDue={activeDraft.total}
                      reference={`ECO POS ${activeDraft.id}`}
                      disabledReason={draftDirty ? 'Lưu cập nhật nháp để lấy đúng số tiền trước khi chuyển khoản.'
                        : !approvalReady ? 'Đơn cần được duyệt trước khi nhận chuyển khoản.'
                          : !paymentHold.valid || paymentHold.expired ? 'Đơn nháp đã hết hạn hoặc thiếu thời hạn. Tải lại đơn trước khi nhận chuyển khoản.' : null} />
                    <div className="pos-field">
                      <label htmlFor="pos-bank-ref">Mã tham chiếu ngân hàng</label>
                      <input
                        id="pos-bank-ref"
                        required
                        minLength={6}
                        maxLength={80}
                        disabled={busy || draftDirty}
                        value={bankReference}
                        onChange={(e) => setBankReference(e.target.value)}
                        placeholder="VD: FT261208001"
                      />
                    </div></>
                  )}

                  <label className="pos-checkbox" htmlFor="pos-paid-confirm">
                    <input
                      id="pos-paid-confirm"
                      type="checkbox"
                      disabled={busy || draftDirty}
                      checked={paidConfirmed}
                      onChange={(e) => setPaidConfirmed(e.target.checked)}
                    />
                    Đã thu đủ {formatMoney(activeDraft.total)} từ khách hàng tại quầy
                  </label>

                  {canInvoice && (
                    <label className="pos-checkbox" htmlFor="pos-issue-invoice">
                      <input
                        id="pos-issue-invoice"
                        type="checkbox"
                        disabled={busy || draftDirty}
                        checked={issueInvoice}
                        onChange={(e) => setIssueInvoice(e.target.checked)}
                      />
                      Phát hành luôn chứng từ nội bộ
                    </label>
                  )}

                  <button
                    type="submit"
                    className="primary-button"
                    disabled={busy || draftDirty || activeDraft.items.length === 0 || !approvalReady}
                  >
                    {busy ? 'Đang chốt đơn…' : 'Chốt bán hàng & xuất kho'}
                  </button>
                </form>
              </>
            )}
          </section>
        </div>
      )}

      {canPos && !loading && (
        <section className="management-section">
          <h2>Đơn nháp đang mở ({openDrafts.length})</h2>
          {openDrafts.length === 0 ? (
            <p className="pos-note">Chưa có đơn nháp POS nào đang mở.</p>
          ) : (
            <div className="management-table-scroll">
              <table className="management-table feedback-table pos-list-table">
                <thead>
                  <tr>
                    <th>Mã nháp</th>
                    <th>Khách hàng</th>
                    <th>Tổng cộng</th>
                    <th>Duyệt giảm giá</th>
                    <th>Cập nhật</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {openDrafts.map((d) => (
                    <tr key={d.id}>
                      <td data-label="Mã nháp">
                        <strong>#{d.id} (v{d.version})</strong>
                        <small>{d.items.length} dòng hàng</small>
                      </td>
                      <td data-label="Khách hàng">{d.customerName ?? 'Khách lẻ tại quầy'}</td>
                      <td data-label="Tổng cộng">
                        {formatMoney(d.total)}
                        <small>Giảm {formatMoney(d.totalDiscountAmount)}</small>
                      </td>
                      <td data-label="Duyệt giảm giá">
                        {d.requiresApproval ? d.latestApproval?.status ?? 'Cần gửi Owner' : 'Trong hạn mức'}
                      </td>
                      <td data-label="Cập nhật">{formatDateTime(d.updatedAt)}</td>
                      <td data-label="Thao tác">
                        <button
                          type="button"
                          className="pos-secondary-button"
                          onClick={() => void selectDraft(d.id)}
                        >
                          Mở nháp #{d.id}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {canPos && !loading && (
        <section className="management-section">
          <h2>Đơn bán tại quầy gần đây ({recentOrders.length})</h2>
          {recentOrders.length === 0 ? (
            <p className="pos-note">Chưa có đơn POS nào hoàn tất.</p>
          ) : (
            <div className="management-table-scroll">
              <table className="management-table feedback-table pos-list-table">
                <thead>
                  <tr>
                    <th>Mã đơn</th>
                    <th>Khách hàng</th>
                    <th>Tổng thu</th>
                    <th>Khuyến mãi</th>
                    <th>Chứng từ</th>
                  </tr>
                </thead>
                <tbody>
                  {recentOrders.map((o) => (
                    <tr key={o.id}>
                      <td data-label="Mã đơn">
                        <strong>{o.code}</strong>
                        <small>{o.completedAt ? formatDateTime(o.completedAt) : ''}</small>
                      </td>
                      <td data-label="Khách hàng">{o.receiverName}</td>
                      <td data-label="Tổng thu">
                        {formatMoney(o.total)}
                        <small>Giảm {formatMoney(o.discountAmount)}</small>
                      </td>
                      <td data-label="Khuyến mãi">{o.promotionCode ?? (o.approvalId ? `Ngoại lệ #${o.approvalId}` : 'Không')}</td>
                      <td data-label="Chứng từ">
                        {o.invoiceId ? (
                          <Link to={`/management/invoices/${o.invoiceId}`}>Xem {o.invoiceCode}</Link>
                        ) : (
                          canInvoice && <Link to={`/management/invoices/new?orderId=${o.id}`}>Lập chứng từ</Link>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
