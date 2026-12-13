import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiRequestError } from '../../services/http-client';
import { getSession, type AuthSession } from '../auth/auth.api';
import { useOptionalSession } from '../auth/session-context';
import StoreHeader from '../products/StoreHeader';
import {
  eligibilityLabels,
  formatWarrantyDateTime,
  getMyWarranties,
  lookupWarrantyByFrame,
  requestWarrantyGuestChallenge,
  verifyWarrantyGuestOtp,
  warrantyRequestStatusLabels,
  warrantyStatusLabels,
  type MyWarrantiesResponse,
  type PublicWarrantyLookup,
} from './warranties.api';
import '../orders/tracking.css';
import './warranties.css';

export default function WarrantyLookupPage() {
  const [params, setParams] = useSearchParams();
  const initialFrame = params.get('frame') ?? '';

  const sessionCtx = useOptionalSession();
  const [fallbackSession, setFallbackSession] = useState<AuthSession | null>(null);
  const session = sessionCtx ? sessionCtx.session : fallbackSession;
  const [myData, setMyData] = useState<MyWarrantiesResponse | null>(null);
  const [frameNumber, setFrameNumber] = useState(initialFrame);
  const [lookup, setLookup] = useState<PublicWarrantyLookup | null>(null);

  const [needsOtp, setNeedsOtp] = useState(false);
  const [guestEmail, setGuestEmail] = useState('');
  const [guestOrderCode, setGuestOrderCode] = useState('');
  const [guestOtp, setGuestOtp] = useState('');
  const [challengeSent, setChallengeSent] = useState(false);

  const [loading, setLoading] = useState(false);
  const [submittingOtp, setSubmittingOtp] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function runLookup(targetFrame: string, preserveNotice = false) {
    const clean = targetFrame.trim();
    if (!clean) return;
    setLoading(true);
    setError('');
    if (!preserveNotice) setNotice('');
    setNeedsOtp(false);
    try {
      const res = await lookupWarrantyByFrame(clean);
      setLookup(res);
    } catch (cause) {
      setLookup(null);
      if (cause instanceof ApiRequestError && cause.status === 403) {
        setNeedsOtp(true);
        setError(
          'Số khung đơn lẻ chưa đủ xác thực quyền xem bảo hành. Vui lòng đăng nhập tài khoản mua hàng hoặc xác minh OTP qua email.',
        );
      } else {
        setError(cause instanceof Error ? cause.message : 'Không thể tra cứu bảo hành.');
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    const loadMine = async (s: AuthSession) => {
      if (s.sessionScope === 'FULL' && s.permissions.includes('UC18')) {
        try {
          const mine = await getMyWarranties();
          if (active) setMyData(mine);
        } catch {
          if (active) setMyData(null);
        }
      } else if (active) {
        setMyData(null);
      }
    };

    if (sessionCtx) {
      if (sessionCtx.status === 'authenticated' && sessionCtx.session) {
        void loadMine(sessionCtx.session);
      } else if (sessionCtx.status !== 'checking') {
        setMyData(null);
      }
      return () => {
        active = false;
      };
    }

    getSession()
      .then(async (s) => {
        if (!active) return;
        setFallbackSession(s);
        await loadMine(s);
      })
      .catch(() => {
        if (active) setFallbackSession(null);
      });
    return () => {
      active = false;
    };
  }, [sessionCtx]);

  useEffect(() => {
    const queryFrame = params.get('frame');
    if (queryFrame) {
      setFrameNumber(queryFrame);
      void runLookup(queryFrame, true);
    }
  }, [params]);

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean = frameNumber.trim();
    if (!clean) return;
    setNotice('');
    if (params.get('frame') !== clean) {
      setParams({ frame: clean });
    } else {
      void runLookup(clean);
    }
  }

  async function handleChallengeSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingOtp || !frameNumber.trim() || !guestEmail.trim()) return;
    setSubmittingOtp(true);
    setError('');
    setNotice('');
    try {
      await requestWarrantyGuestChallenge({
        frameNumber: frameNumber.trim(),
        orderCode: guestOrderCode.trim() || undefined,
        email: guestEmail.trim(),
      });
      setChallengeSent(true);
      setNotice('Nếu thông tin khớp, mã OTP 6 chữ số đã được gửi tới email mua hàng.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể gửi yêu cầu xác minh.');
    } finally {
      setSubmittingOtp(false);
    }
  }

  async function handleVerifyOtpSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingOtp || !frameNumber.trim() || !guestEmail.trim() || !guestOtp.trim()) return;
    setSubmittingOtp(true);
    setError('');
    setNotice('');
    try {
      const res = await verifyWarrantyGuestOtp({
        frameNumber: frameNumber.trim(),
        orderCode: guestOrderCode.trim() || undefined,
        email: guestEmail.trim(),
        otp: guestOtp.trim(),
      });
      setNotice('Xác minh email bảo hành thành công.');
      await runLookup(res.frameNumber || frameNumber.trim(), true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Mã xác minh không hợp lệ hoặc đã hết hạn.');
    } finally {
      setSubmittingOtp(false);
    }
  }

  return (
    <div className="store-page">
      <StoreHeader />
      <main className="store-main tracking-main">
        <div className="management-title-row">
          <div>
            <p className="eyebrow">Hậu mãi EcoBike · UC18</p>
            <h1>Tra cứu bảo hành theo số khung</h1>
            <p className="warranty-note">
              Kiểm tra thời hạn bảo hành xe, pin, động cơ và điều khoản chính sách áp dụng tại thời điểm mua.
            </p>
          </div>
          <Link className="warranty-secondary-button" to="/warranty/request">
            Gửi yêu cầu bảo hành (UC17)
          </Link>
        </div>

        <section className="warranty-card" aria-label="Tìm kiếm số khung bảo hành">
          <form className="management-form" onSubmit={handleSearchSubmit}>
            <label>
              Số khung xe (Frame number)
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
                {loading ? 'Đang tra cứu…' : 'Tra cứu bảo hành'}
              </button>
              <Link className="warranty-secondary-button" to="/track-order">
                Tra cứu đơn hàng
              </Link>
            </div>
          </form>
        </section>

        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="form-success" role="status">{notice}</p>}

        {needsOtp && (
          <section className="warranty-card" style={{ marginTop: 18 }} aria-label="Xác minh khách mua nhanh">
            <p className="eyebrow">Xác minh quyền xem bảo hành</p>
            <h2>Nhập email đặt hàng để nhận mã OTP</h2>
            <form className="management-form" onSubmit={handleChallengeSubmit}>
              <label>
                Email đặt hàng / chủ sở hữu
                <input
                  type="email"
                  value={guestEmail}
                  onChange={(e) => setGuestEmail(e.target.value)}
                  placeholder="khachhang@example.test"
                  required
                />
              </label>
              <label>
                Mã đơn hàng (tùy chọn)
                <input
                  type="text"
                  value={guestOrderCode}
                  onChange={(e) => setGuestOrderCode(e.target.value)}
                  placeholder="VD: EB-202612..."
                />
              </label>
              <button className="primary-button" type="submit" disabled={submittingOtp}>
                {submittingOtp ? 'Đang xử lý…' : 'Gửi mã OTP xác minh'}
              </button>
            </form>

            {challengeSent && (
              <form className="management-form" style={{ marginTop: 14 }} onSubmit={handleVerifyOtpSubmit}>
                <label>
                  Mã OTP 6 chữ số
                  <input
                    type="text"
                    value={guestOtp}
                    onChange={(e) => setGuestOtp(e.target.value)}
                    placeholder="Nhập 6 chữ số"
                    maxLength={6}
                    required
                  />
                </label>
                <button className="primary-button" type="submit" disabled={submittingOtp}>
                  {submittingOtp ? 'Đang xác minh…' : 'Xác nhận OTP & mở thông tin bảo hành'}
                </button>
              </form>
            )}
          </section>
        )}

        {lookup && (
          <section className="warranty-grid" style={{ marginTop: 20 }} aria-label="Kết quả bảo hành">
            <article className="warranty-card">
              <p className="eyebrow">Thông tin xe &amp; hiệu lực bảo hành</p>
              <h2>{lookup.vehicle.productName}</h2>
              <div className="warranty-meta-grid">
                <div className="warranty-meta-item">
                  <span>Số khung</span>
                  <strong>{lookup.vehicle.frameNumber}</strong>
                </div>
                <div className="warranty-meta-item">
                  <span>SKU</span>
                  <strong>{lookup.vehicle.sku}</strong>
                </div>
                <div className="warranty-meta-item">
                  <span>Đơn hàng liên kết</span>
                  <strong>{lookup.vehicle.orderCode ?? '—'}</strong>
                </div>
                <div className="warranty-meta-item">
                  <span>Phiên bản chính sách</span>
                  <strong>{lookup.warranty?.policyVersion ?? 'Chưa kích hoạt'}</strong>
                </div>
              </div>

              {lookup.warranty ? (
                <>
                  <p>
                    <span className={`warranty-badge ${lookup.warranty.vehicleActive ? '' : 'warn'}`}>
                      Trạng thái sổ bảo hành: {warrantyStatusLabels[lookup.warranty.status] ?? lookup.warranty.status}
                    </span>
                  </p>
                  <div className="warranty-meta-grid">
                    <div className="warranty-meta-item">
                      <span>Khung xe ({lookup.policySnapshot?.vehicleMonths ?? 0} tháng)</span>
                      <strong>
                        {lookup.warranty.startDate} → {lookup.warranty.endDate} (
                        {lookup.warranty.vehicleActive ? 'Còn hạn' : 'Hết hạn'})
                      </strong>
                    </div>
                    <div className="warranty-meta-item">
                      <span>Pin ({lookup.policySnapshot?.batteryMonths ?? '—'} tháng)</span>
                      <strong>
                        {lookup.warranty.batteryWarrantyEnd
                          ? `${lookup.warranty.batteryWarrantyEnd} (${lookup.warranty.batteryActive ? 'Còn hạn' : 'Hết hạn'})`
                          : 'Không áp dụng'}
                      </strong>
                    </div>
                    <div className="warranty-meta-item">
                      <span>Động cơ ({lookup.policySnapshot?.motorMonths ?? '—'} tháng)</span>
                      <strong>
                        {lookup.warranty.motorWarrantyEnd
                          ? `${lookup.warranty.motorWarrantyEnd} (${lookup.warranty.motorActive ? 'Còn hạn' : 'Hết hạn'})`
                          : 'Không áp dụng'}
                      </strong>
                    </div>
                  </div>
                  {lookup.policySnapshot && (
                    <div className="warranty-policy-box">
                      <p>
                        <strong>Điều khoản ({lookup.policySnapshot.versionCode}):</strong>{' '}
                        {lookup.policySnapshot.terms}
                      </p>
                      <p>
                        <strong>Lịch bảo dưỡng:</strong>{' '}
                        {lookup.policySnapshot.maintenanceSchedule ?? 'Theo tiêu chuẩn cửa hàng.'}
                      </p>
                    </div>
                  )}
                </>
              ) : (
                <p className="warranty-note">
                  Xe này chưa có sổ bảo hành kích hoạt (đơn cũ không có policy snapshot hoặc chưa giao hoàn tất).
                </p>
              )}

              <div className="warranty-actions-row">
                <Link
                  className="primary-button"
                  to={`/warranty/request?frame=${encodeURIComponent(lookup.vehicle.frameNumber)}`}
                >
                  Gửi yêu cầu bảo hành cho xe này
                </Link>
              </div>
            </article>

            <article className="warranty-card">
              <p className="eyebrow">Lịch sử bảo hành &amp; sửa chữa</p>
              <h2>Phiếu đã ghi nhận</h2>
              {lookup.warrantyRequests.length === 0 ? (
                <p className="warranty-note">Chưa có yêu cầu bảo hành nào cho xe này.</p>
              ) : (
                <ul className="warranty-timeline">
                  {lookup.warrantyRequests.map((req) => (
                    <li key={req.id}>
                      <strong>{req.code}</strong> ·{' '}
                      <span>{warrantyRequestStatusLabels[req.status] ?? req.status}</span>
                      {req.eligibilityStatus && (
                        <span> · {eligibilityLabels[req.eligibilityStatus] ?? req.eligibilityStatus}</span>
                      )}
                      <p>{req.description}</p>
                      <small>Tiếp nhận: {formatWarrantyDateTime(req.receivedAt)}</small>
                    </li>
                  ))}
                </ul>
              )}

              {lookup.repairTickets.length > 0 && (
                <>
                  <h3 style={{ marginTop: 18 }}>Tiến độ sửa chữa</h3>
                  <ul className="warranty-timeline">
                    {lookup.repairTickets.map((ticket) => (
                      <li key={ticket.id}>
                        <strong>{ticket.code}</strong> ({ticket.isWarranty ? 'Bảo hành' : 'Dịch vụ'}) ·{' '}
                        <span>{ticket.status}</span>
                        {ticket.progress.map((step, idx) => (
                          <div key={`${ticket.id}-${idx}`}>
                            <small>
                              {formatWarrantyDateTime(step.occurredAt)} · {step.status}
                              {step.note ? `: ${step.note}` : ''}
                            </small>
                          </div>
                        ))}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </article>
          </section>
        )}

        {session?.permissions.includes('UC18') && myData && (
          <section className="warranty-card" style={{ marginTop: 20 }} aria-label="Bảo hành của tài khoản">
            <p className="eyebrow">Tài khoản {session.user.username}</p>
            <h2>Sổ bảo hành đã kích hoạt của tôi</h2>
            {myData.warranties.length === 0 ? (
              <p className="warranty-note">Tài khoản chưa có xe nào được kích hoạt bảo hành.</p>
            ) : (
              <div className="warranty-table-wrap">
                <table className="management-table">
                  <thead>
                    <tr>
                      <th>Số khung</th>
                      <th>Sản phẩm</th>
                      <th>Chính sách</th>
                      <th>Hạn xe</th>
                      <th>Trạng thái</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {myData.warranties.map((item) => (
                      <tr key={item.id}>
                        <td>{item.frameNumber}</td>
                        <td>{item.productName} ({item.sku})</td>
                        <td>{item.policyVersion}</td>
                        <td>{item.startDate} → {item.endDate}</td>
                        <td>{warrantyStatusLabels[item.status] ?? item.status}</td>
                        <td>
                          <button
                            type="button"
                            className="warranty-secondary-button"
                            onClick={() => {
                              setNotice('');
                              setFrameNumber(item.frameNumber);
                              if (params.get('frame') !== item.frameNumber) {
                                setParams({ frame: item.frameNumber });
                              } else {
                                void runLookup(item.frameNumber);
                              }
                            }}
                          >
                            Xem chi tiết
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
      </main>
    </div>
  );
}
