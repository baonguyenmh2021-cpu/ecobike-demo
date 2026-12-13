import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiRequestError } from '../../services/http-client';
import { useOptionalSession } from '../auth/session-context';
import StoreHeader from '../products/StoreHeader';
import OrderDetailPanel from './OrderDetailPanel';
import {
  getTracking,
  requestTrackingCode,
  verifyTrackingCode,
  type TrackingDetail,
} from './tracking.api';
import './tracking.css';

export default function TrackOrderPage() {
  const [params] = useSearchParams();
  const sessionCtx = useOptionalSession();
  const initialCode = params.get('code') ?? '';

  const [code, setCode] = useState(initialCode);
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [challenge, setChallenge] = useState(false);
  const [detail, setDetail] = useState<TrackingDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const autoLoadedCodeRef = useRef('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const queryCode = params.get('code') ?? '';
    if (!queryCode) return;
    setCode(queryCode);
  }, [params]);

  useEffect(() => {
    const clean = code.trim();
    if (!clean) return;
    if (
      sessionCtx?.status !== 'authenticated' ||
      sessionCtx.session?.sessionScope !== 'FULL'
    ) {
      return;
    }
    if (autoLoadedCodeRef.current === clean) return;
    autoLoadedCodeRef.current = clean;
    let active = true;
    setBusy(true);
    setError('');
    getTracking(clean)
      .then((result) => {
        if (!active) return;
        setDetail(result);
        setChallenge(false);
      })
      .catch((cause) => {
        if (!active) return;
        if (sessionCtx.handleAuthError(cause)) return;
        if (cause instanceof ApiRequestError && cause.status === 403) {
          setError('Đơn hàng không thuộc tài khoản đang đăng nhập hoặc cần xác minh email khách mua nhanh.');
        } else {
          setError(cause instanceof Error ? cause.message : 'Không thể tra cứu đơn.');
        }
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [code, sessionCtx]);

  async function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    setDetail(null);
    try {
      const result = await getTracking(code.trim());
      setDetail(result);
      setChallenge(false);
    } catch (cause) {
      if (!(cause instanceof ApiRequestError) || cause.status !== 403) {
        setError(cause instanceof Error ? cause.message : 'Không thể tra cứu đơn.');
        return;
      }
      if (!email.trim()) {
        setError('Nhập email gắn với đơn để nhận mã xác minh, hoặc đăng nhập đúng tài khoản.');
        return;
      }
      try {
        await requestTrackingCode(code.trim(), email.trim());
        setChallenge(true);
        setNotice('Nếu mã đơn và email khớp, mã xác minh đã được gửi.');
      } catch (sendError) {
        setError(sendError instanceof Error ? sendError.message : 'Không thể gửi mã.');
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      await verifyTrackingCode(code.trim(), email.trim(), otp);
      const result = await getTracking(code.trim());
      setDetail(result);
      setChallenge(false);
      setNotice('Email đã được xác minh cho đơn này.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể xác minh.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const isAuthenticatedFull =
    sessionCtx?.status === 'authenticated' &&
    sessionCtx.session?.sessionScope === 'FULL';

  return (
    <div className="store-page">
      <StoreHeader />
      <main className="store-main tracking-main">
        <Link className="back-link" to={isAuthenticatedFull ? '/account/orders' : '/'}>
          {isAuthenticatedFull ? '← Quay lại đơn mua của tôi' : '← Về cửa hàng'}
        </Link>
        <p className="eyebrow">Cửa hàng / Đơn hàng</p>
        <h1>Tra cứu đơn hàng</h1>
        <p>Đăng nhập đúng tài khoản sở hữu đơn, hoặc dùng mã đơn và email đã cung cấp khi đặt hàng.</p>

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

        <form className="tracking-form" onSubmit={(event) => void lookup(event)}>
          <label htmlFor="trackingCode">Mã đơn hàng</label>
          <input
            id="trackingCode"
            required
            maxLength={60}
            value={code}
            onChange={(event) => {
              setCode(event.target.value);
              setDetail(null);
              setChallenge(false);
              autoLoadedCodeRef.current = '';
            }}
          />
          <label htmlFor="trackingEmail">Email gắn với đơn (khách mua nhanh)</label>
          <input
            id="trackingEmail"
            type="email"
            maxLength={254}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setDetail(null);
              setChallenge(false);
            }}
          />
          <button type="submit" className="primary-button" disabled={busy}>
            {busy ? 'Đang tra cứu…' : 'Tra cứu'}
          </button>
        </form>

        {challenge && !detail && (
          <form
            className="tracking-form tracking-challenge"
            onSubmit={(event) => void verify(event)}
          >
            <h2>Xác minh email cho đơn này</h2>
            <label htmlFor="trackingOtp">Mã xác minh 6 chữ số</label>
            <input
              id="trackingOtp"
              required
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              value={otp}
              onChange={(event) => setOtp(event.target.value)}
            />
            <button type="submit" className="primary-button" disabled={busy}>
              {busy ? 'Đang xác minh…' : 'Xác minh và xem đơn'}
            </button>
          </form>
        )}

        {detail && (
          <OrderDetailPanel
            detail={detail}
            onDetailChange={setDetail}
            onNotice={(msg) => setNotice(msg)}
            onError={(msg) => setError(msg)}
          />
        )}
      </main>
    </div>
  );
}
