import { useEffect, useRef, useState, type FormEvent } from 'react';
import { getSession } from '../auth/auth.api';
import {
  fromVnDateTimeLocal,
  promotionOptions,
  savePromotion,
  toVnDateTimeLocal,
  type Promotion,
  type PromotionInput,
  type PromotionProduct,
} from './promotions.api';

function defaultStartLocal(): string {
  return toVnDateTimeLocal(new Date().toISOString());
}

function defaultEndLocal(): string {
  return toVnDateTimeLocal(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString());
}

export default function PromotionForm({
  promotion,
  onSaved,
}: {
  promotion?: Promotion;
  onSaved: (saved: Promotion) => void;
}) {
  const [code, setCode] = useState(promotion?.code ?? '');
  const [discountType, setDiscountType] = useState<'PERCENTAGE' | 'FIXED'>(
    promotion?.discountType ?? 'PERCENTAGE',
  );
  const [discountValue, setDiscountValue] = useState(promotion?.discountValue ?? '10');
  const [startLocal, setStartLocal] = useState(() =>
    promotion ? toVnDateTimeLocal(promotion.startDate) : defaultStartLocal(),
  );
  const [endLocal, setEndLocal] = useState(() =>
    promotion ? toVnDateTimeLocal(promotion.endDate) : defaultEndLocal(),
  );
  const [minOrder, setMinOrder] = useState(promotion?.minOrder ?? '');
  const [maxDiscount, setMaxDiscount] = useState(promotion?.maxDiscount ?? '');
  const [channelScope, setChannelScope] = useState<'ALL' | 'ONLINE' | 'POS'>(
    promotion?.channelScope ?? 'ALL',
  );
  const [maxUses, setMaxUses] = useState(promotion?.maxUses !== null && promotion?.maxUses !== undefined ? String(promotion.maxUses) : '');
  const [scopeType, setScopeType] = useState<'ALL' | 'SKU'>(promotion?.scopeType ?? 'ALL');
  const [isPublic, setIsPublic] = useState(promotion?.isPublic ?? true);
  const [productIds, setProductIds] = useState<string[]>(promotion?.productIds ?? []);
  const [skuSearch, setSkuSearch] = useState('');
  const [availableProducts, setAvailableProducts] = useState<PromotionProduct[]>(
    promotion?.products ?? [],
  );
  const [optionsError, setOptionsError] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const running = useRef(false);
  const operation = useRef<{ fingerprint: string; key: string } | null>(null);

  useEffect(() => {
    if (scopeType !== 'SKU') return;
    let active = true;
    setOptionsError('');
    promotionOptions(skuSearch.trim())
      .then((res) => {
        if (!active) return;
        const map = new Map<string, PromotionProduct>();
        for (const p of promotion?.products ?? []) map.set(p.id, p);
        for (const p of res.products) map.set(p.id, p);
        setAvailableProducts(Array.from(map.values()));
      })
      .catch((cause) => {
        if (active) {
          setOptionsError(cause instanceof Error ? cause.message : 'Không tải được danh sách SKU.');
        }
      });
    return () => {
      active = false;
    };
  }, [scopeType, skuSearch, promotion]);

  function toggleProduct(id: string) {
    setProductIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (running.current) return;
    setError('');
    const startIso = fromVnDateTimeLocal(startLocal);
    const endIso = fromVnDateTimeLocal(endLocal);
    if (!startIso || !endIso || new Date(endIso) <= new Date(startIso)) {
      setError('Thời gian kết thúc phải sau thời gian bắt đầu.');
      return;
    }
    if (scopeType === 'SKU' && productIds.length === 0) {
      setError('Vui lòng chọn ít nhất một sản phẩm cho phạm vi SKU.');
      return;
    }
    const parsedMaxUses = maxUses.trim() ? Number(maxUses.trim()) : null;
    if (parsedMaxUses !== null && (!Number.isInteger(parsedMaxUses) || parsedMaxUses <= 0)) {
      setError('Số lượt tối đa phải là số nguyên dương.');
      return;
    }

    const input: PromotionInput & { expectedRevision?: string; reason?: string } = {
      code: code.trim().toUpperCase(),
      discountType,
      discountValue: discountValue.trim(),
      startDate: startIso,
      endDate: endIso,
      minOrder: minOrder.trim() ? minOrder.trim() : null,
      maxDiscount: maxDiscount.trim() ? maxDiscount.trim() : null,
      channelScope,
      maxUses: parsedMaxUses,
      stackable: false,
      scopeType,
      isPublic,
      productIds: scopeType === 'SKU' ? [...productIds].sort() : [],
      ...(promotion ? { expectedRevision: promotion.revision, reason: reason.trim() } : {}),
    };

    const fingerprint = JSON.stringify({ id: promotion?.id ?? null, ...input });
    if (operation.current?.fingerprint !== fingerprint) {
      operation.current = { fingerprint, key: crypto.randomUUID() };
    }

    running.current = true;
    setBusy(true);
    try {
      const session = await getSession();
      const saved = await savePromotion(
        promotion?.id ?? null,
        input,
        session.csrfToken,
        operation.current.key,
      );
      onSaved(saved);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Không thể lưu chương trình khuyến mãi.',
      );
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <form className="management-form promotions-form" onSubmit={submit}>
      {error && (
        <p className="form-error promotions-field-wide" role="alert">
          {error}
        </p>
      )}
      <div className="promotions-grid">
        <div className="promotions-field">
          <label htmlFor="promo-code">Mã khuyến mãi</label>
          <input
            id="promo-code"
            required
            minLength={2}
            maxLength={80}
            disabled={busy}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="VD: ECO10"
          />
        </div>

        <div className="promotions-field">
          <label htmlFor="promo-type">Kiểu giảm</label>
          <select
            id="promo-type"
            disabled={busy}
            value={discountType}
            onChange={(e) => setDiscountType(e.target.value as 'PERCENTAGE' | 'FIXED')}
          >
            <option value="PERCENTAGE">Phần trăm (%)</option>
            <option value="FIXED">Số tiền cố định (đ)</option>
          </select>
        </div>

        <div className="promotions-field">
          <label htmlFor="promo-value">
            {discountType === 'PERCENTAGE' ? 'Mức giảm (%)' : 'Số tiền giảm (đ)'}
          </label>
          <input
            id="promo-value"
            required
            disabled={busy}
            value={discountValue}
            onChange={(e) => setDiscountValue(e.target.value)}
            placeholder={discountType === 'PERCENTAGE' ? '10' : '500000'}
          />
        </div>

        <div className="promotions-field">
          <label htmlFor="promo-max-discount">Mức giảm tối đa (đ, tùy chọn)</label>
          <input
            id="promo-max-discount"
            disabled={busy}
            value={maxDiscount}
            onChange={(e) => setMaxDiscount(e.target.value)}
            placeholder="VD: 1000000"
          />
        </div>

        <div className="promotions-field">
          <label htmlFor="promo-start">Bắt đầu (giờ Việt Nam)</label>
          <input
            id="promo-start"
            type="datetime-local"
            required
            disabled={busy}
            value={startLocal}
            onChange={(e) => setStartLocal(e.target.value)}
          />
        </div>

        <div className="promotions-field">
          <label htmlFor="promo-end">Kết thúc (giờ Việt Nam)</label>
          <input
            id="promo-end"
            type="datetime-local"
            required
            disabled={busy}
            value={endLocal}
            onChange={(e) => setEndLocal(e.target.value)}
          />
        </div>

        <div className="promotions-field">
          <label htmlFor="promo-min-order">Đơn tối thiểu (đ, tùy chọn)</label>
          <input
            id="promo-min-order"
            disabled={busy}
            value={minOrder}
            onChange={(e) => setMinOrder(e.target.value)}
            placeholder="0"
          />
        </div>

        <div className="promotions-field">
          <label htmlFor="promo-max-uses">Số lượt tối đa (tùy chọn)</label>
          <input
            id="promo-max-uses"
            type="number"
            min={1}
            step={1}
            disabled={busy}
            value={maxUses}
            onChange={(e) => setMaxUses(e.target.value)}
            placeholder="Không giới hạn"
          />
        </div>

        <div className="promotions-field">
          <label htmlFor="promo-channel">Kênh áp dụng</label>
          <select
            id="promo-channel"
            disabled={busy}
            value={channelScope}
            onChange={(e) => setChannelScope(e.target.value as 'ALL' | 'ONLINE' | 'POS')}
          >
            <option value="ALL">Tất cả kênh</option>
            <option value="ONLINE">Đơn online</option>
            <option value="POS">Tại quầy (POS)</option>
          </select>
        </div>

        <div className="promotions-field">
          <label htmlFor="promo-scope">Phạm vi sản phẩm</label>
          <select
            id="promo-scope"
            disabled={busy}
            value={scopeType}
            onChange={(e) => setScopeType(e.target.value as 'ALL' | 'SKU')}
          >
            <option value="ALL">Toàn danh mục</option>
            <option value="SKU">Theo danh sách SKU</option>
          </select>
        </div>

        <div className="promotions-field promotions-field-wide">
          <label className="promotions-checkbox-row" htmlFor="promo-public">
            <input
              id="promo-public"
              type="checkbox"
              disabled={busy}
              checked={isPublic}
              onChange={(e) => setIsPublic(e.target.checked)}
            />
            Hiển thị ưu đãi tham khảo công khai trên trang sản phẩm (khi kích hoạt)
          </label>
          <p className="promotions-note">
            Quy định cộng dồn: mỗi đơn áp dụng tối đa một mã khuyến mãi, không cộng dồn.
          </p>
        </div>

        {scopeType === 'SKU' && (
          <div className="promotions-field promotions-field-wide promotions-sku-box">
            <label htmlFor="promo-sku-search">Chọn sản phẩm áp dụng ({productIds.length} đã chọn)</label>
            <input
              id="promo-sku-search"
              disabled={busy}
              value={skuSearch}
              onChange={(e) => setSkuSearch(e.target.value)}
              placeholder="Tìm theo SKU hoặc tên sản phẩm…"
            />
            {optionsError && (
              <p className="form-error" role="alert">
                {optionsError}
              </p>
            )}
            <div className="promotions-sku-list">
              {availableProducts.map((p) => (
                <label className="promotions-sku-item" key={p.id}>
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={productIds.includes(p.id)}
                    onChange={() => toggleProduct(p.id)}
                  />
                  <span>
                    <strong>{p.sku}</strong> — {p.name} ({p.status})
                  </span>
                </label>
              ))}
              {availableProducts.length === 0 && !optionsError && (
                <p className="promotions-note">Không tìm thấy sản phẩm phù hợp.</p>
              )}
            </div>
          </div>
        )}

        {promotion && (
          <div className="promotions-field promotions-field-wide">
            <label htmlFor="promo-reason">Lý do cập nhật</label>
            <textarea
              id="promo-reason"
              required
              minLength={5}
              maxLength={1000}
              disabled={busy}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ghi rõ lý do thay đổi điều kiện khuyến mãi…"
            />
          </div>
        )}
      </div>

      <button type="submit" className="primary-button" disabled={busy}>
        {busy ? 'Đang lưu…' : promotion ? 'Lưu thay đổi' : 'Lưu chương trình nháp'}
      </button>
    </form>
  );
}
