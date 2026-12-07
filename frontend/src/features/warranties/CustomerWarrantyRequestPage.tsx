import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiRequestError } from '../../services/http-client';
import { getSession, type AuthSession } from '../auth/auth.api';
import StoreHeader from '../products/StoreHeader';
import {
  createPublicWarrantyRequest,
  getMyWarranties,
  lookupWarrantyByFrame,
  warrantyStatusLabels,
  type MyWarrantiesResponse,
  type PublicWarrantyLookup,
} from './warranties.api';
import '../orders/tracking.css';
import './warranties.css';

export default function CustomerWarrantyRequestPage() {
  const [params, setParams] = useSearchParams();
  const [frameNumber, setFrameNumber] = useState(params.get('frame') ?? '');
  const [session, setSession] = useState<AuthSession | null>(null);
  const [myData, setMyData] = useState<MyWarrantiesResponse | null>(null);
  const [lookup, setLookup] = useState<PublicWarrantyLookup | null>(null);

  const [description, setDescription] = useState('');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [createdResult, setCreatedResult] = useState<{ id: string; code: string; status: string } | null>(null);
  const opRef = useRef<{ fingerprint: string; key: string } | null>(null);

  async function loadVehicle(targetFrame: string, preserveNotice = false) {
    const clean = targetFrame.trim();
    if (!clean) return;
    setLoading(true);
    setError('');
    if (!preserveNotice) setNotice('');
    try {
      const data = await lookupWarrantyByFrame(clean);
      setLookup(data);
    } catch (cause) {
      setLookup(null);
      if (cause instanceof ApiRequestError && cause.status === 403) {
        setError(
          'Chưa xác minh quyền sở hữu xe. Nếu bạn mua nhanh không đăng nhập, vui lòng xác minh OTP qua email tại trang Tra cứu bảo hành trước.',
        );
      } else {
        setError(cause instanceof Error ? cause.message : 'Không tải được thông tin bảo hành xe.');
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    getSession()
      .then(async (s) => {
        if (!active) return;
        setSession(s);
        if (s.sessionScope === 'FULL' && s.permissions.includes('UC18')) {
          try {
            const mine = await getMyWarranties();
            if (active) setMyData(mine);
          } catch {
            if (active) setMyData(null);
          }
        }
      })
      .catch(() => {
        if (active) setSession(null);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const initialFrame = params.get('frame');
    if (initialFrame) {
      setFrameNumber(initialFrame);
      void loadVehicle(initialFrame, true);
    }
  }, [params]);

  function handleCheckFrame(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean = frameNumber.trim();
    if (!clean) return;
    setNotice('');
    setCreatedResult(null);
    if (params.get('frame') !== clean) {
      setParams({ frame: clean });
    } else {
      void loadVehicle(clean);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!lookup || submitting) return;

    const proofToken = session?.csrfToken || lookup.warrantyActionToken;
    if (!proofToken) {
      setError('Thiếu mã xác thực phiên để gửi yêu cầu bảo hành. Vui lòng tải lại thông tin xe.');
      return;
    }

    const payload = {
      vehicleUnitId: lookup.vehicle.vehicleUnitId,
      frameNumber: lookup.vehicle.frameNumber,
      description: description.trim(),
      evidenceUrl: evidenceUrl.trim() || undefined,
      verified: true,
    };
    const fp = JSON.stringify(payload);
    if (opRef.current?.fingerprint !== fp) {
      opRef.current = { fingerprint: fp, key: crypto.randomUUID() };
    }

    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const created = await createPublicWarrantyRequest(payload, proofToken, opRef.current.key);
      setCreatedResult({ id: created.id, code: created.code, status: created.status });
      setNotice(`Đã gửi yêu cầu bảo hành ${created.code} thành công (trạng thái SUBMITTED).`);
      setDescription('');
      setEvidenceUrl('');
      opRef.current = null;
      await loadVehicle(lookup.vehicle.frameNumber, true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể gửi yêu cầu bảo hành.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="store-page">
      <StoreHeader />
      <main className="store-main tracking-main">
        <div className="management-title-row">
          <div>
            <p className="eyebrow">Hậu mãi EcoBike · UC17</p>
            <h1>Gửi yêu cầu bảo hành</h1>
            <p className="warranty-note">
              Mô tả triệu chứng hư hỏng của xe theo đúng số khung đã mua để kỹ thuật viên tiếp nhận và kiểm tra.
            </p>
          </div>
          <Link className="warranty-secondary-button" to="/warranty/lookup">
            Về trang tra cứu bảo hành
          </Link>
        </div>

        {session?.permissions.includes('UC18') && myData && myData.warranties.length > 0 && (
          <section className="warranty-card" style={{ marginBottom: 18 }} aria-label="Chọn nhanh xe đã mua">
            <h2>Chọn xe từ sổ bảo hành của tôi</h2>
            <div className="warranty-actions-row">
              {myData.warranties.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="warranty-secondary-button"
                  onClick={() => {
                    setNotice('');
                    setFrameNumber(item.frameNumber);
                    setCreatedResult(null);
                    if (params.get('frame') !== item.frameNumber) {
                      setParams({ frame: item.frameNumber });
                    } else {
                      void loadVehicle(item.frameNumber);
                    }
                  }}
                >
                  {item.frameNumber} · {item.productName} ({warrantyStatusLabels[item.status] ?? item.status})
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="warranty-card" aria-label="Tải thông tin xe theo số khung">
          <form className="management-form" onSubmit={handleCheckFrame}>
            <label>
              Số khung xe cần bảo hành
              <input
                type="text"
                value={frameNumber}
                onChange={(e) => setFrameNumber(e.target.value)}
                placeholder="VD: EBM-DEMO-0001"
                required
              />
            </label>
            <div className="warranty-actions-row">
              <button className="primary-button" type="submit" disabled={loading}>
                {loading ? 'Đang tải…' : 'Kiểm tra xe & điều kiện bảo hành'}
              </button>
              <Link className="warranty-secondary-button" to={`/warranty/lookup${frameNumber ? `?frame=${encodeURIComponent(frameNumber)}` : ''}`}>
                Xác minh OTP nếu là khách mua nhanh
              </Link>
            </div>
          </form>
        </section>

        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="form-success" role="status">{notice}</p>}

        {createdResult && (
          <section className="warranty-card" style={{ marginTop: 18 }} aria-label="Kết quả tạo yêu cầu">
            <p className="eyebrow">Phiếu bảo hành mới</p>
            <h2>Mã yêu cầu: {createdResult.code}</h2>
            <p>
              Trạng thái hiện tại: <span className="warranty-badge">{createdResult.status}</span>
            </p>
            <Link className="warranty-secondary-button" to={`/warranty/lookup?frame=${encodeURIComponent(frameNumber)}`}>
              Theo dõi trạng thái yêu cầu trên trang tra cứu
            </Link>
          </section>
        )}

        {lookup && (
          <section className="warranty-grid" style={{ marginTop: 20 }} aria-label="Biểu mẫu gửi yêu cầu bảo hành">
            <article className="warranty-card">
              <p className="eyebrow">Xe đã xác minh</p>
              <h2>{lookup.vehicle.productName}</h2>
              <div className="warranty-meta-grid">
                <div className="warranty-meta-item">
                  <span>Số khung</span>
                  <strong>{lookup.vehicle.frameNumber}</strong>
                </div>
                <div className="warranty-meta-item">
                  <span>Mã SKU</span>
                  <strong>{lookup.vehicle.sku}</strong>
                </div>
                <div className="warranty-meta-item">
                  <span>Sổ bảo hành</span>
                  <strong>
                    {lookup.warranty
                      ? `${lookup.warranty.policyVersion} (đến ${lookup.warranty.endDate})`
                      : 'Chưa có sổ bảo hành — vẫn ghi nhận để kỹ thuật kiểm tra'}
                  </strong>
                </div>
              </div>
              <form className="management-form" onSubmit={handleSubmit}>
                <label>
                  Mô tả hiện tượng / lỗi gặp phải (tối thiểu 5 ký tự)
                  <textarea
                    rows={4}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="VD: Pin tụt nhanh bất thường khi sạc đầy, đèn báo lỗi nhấp nháy..."
                    minLength={5}
                    required
                  />
                </label>
                <label>
                  Đường dẫn ảnh / video minh chứng (tùy chọn)
                  <input
                    type="text"
                    value={evidenceUrl}
                    onChange={(e) => setEvidenceUrl(e.target.value)}
                    placeholder="https://... hoặc reference:anh-loi-xe"
                  />
                </label>
                <button className="primary-button" type="submit" disabled={submitting}>
                  {submitting ? 'Đang gửi yêu cầu…' : 'Gửi yêu cầu bảo hành'}
                </button>
              </form>
            </article>

            <article className="warranty-card">
              <p className="eyebrow">Phiếu trước đó của xe</p>
              <h2>Danh sách đã gửi</h2>
              {lookup.warrantyRequests.length === 0 ? (
                <p className="warranty-note">Chưa có phiếu bảo hành nào trước đó.</p>
              ) : (
                <ul className="warranty-timeline">
                  {lookup.warrantyRequests.map((item) => (
                    <li key={item.id}>
                      <strong>{item.code}</strong> · {item.status}
                      <p>{item.description}</p>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          </section>
        )}
      </main>
    </div>
  );
}
