import { useEffect, useState } from 'react';
import { getApiNow } from '../../services/http-client';
import './order-experience.css';

export function useOrderHold(expiresAt: string | null, status: string) {
  const [now, setNow] = useState(getApiNow);
  useEffect(() => {
    const update = () => setNow(getApiNow());
    update();
    if (status !== 'PLACED') return;
    const timer = window.setInterval(update, 1000);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [expiresAt, status]);
  const deadline = expiresAt ? Date.parse(expiresAt) : NaN;
  const applicable = status === 'PLACED';
  const valid = Number.isFinite(deadline);
  const remaining = valid ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null;
  return {
    applicable, valid, remaining,
    expired: applicable && valid && remaining === 0,
    expiring: applicable && valid && remaining !== null && remaining > 0 && remaining <= 120,
  };
}

export default function OrderHoldStatus({ expiresAt, status, customer = false }: {
  expiresAt: string | null; status: string; customer?: boolean;
}) {
  const hold = useOrderHold(expiresAt, status);
  if (!hold.applicable) return null;
  const title = !hold.valid ? 'Chưa xác định được thời hạn giữ hàng'
    : hold.expired ? 'Đã hết hạn giữ hàng'
    : hold.expiring ? 'Sắp hết hạn giữ hàng' : 'Đang trong thời hạn giữ hàng';
  return <section className={`order-hold-notice${hold.expired || !hold.valid ? ' is-expired' : hold.expiring ? ' is-expiring' : ''}`} aria-label="Thời hạn giữ hàng">
    <h2>{title}</h2>
    {hold.valid && <p>Giữ hàng đến <strong>{new Date(expiresAt!).toLocaleString('vi-VN')}</strong>.</p>}
    {hold.valid && !hold.expired && <p>Thời gian còn lại khoảng <strong>{Math.floor(hold.remaining! / 60)} phút {hold.remaining! % 60} giây</strong>.</p>}
    <p>{hold.expired
      ? customer ? 'Đơn chưa được xác nhận trong thời hạn giữ hàng. Liên hệ cửa hàng để kiểm tra và hướng dẫn đặt lại. Hết hạn không có nghĩa đơn đã tự hủy hoặc đã hoàn tiền.'
        : 'Không xác nhận đơn theo lượt giữ hàng đã hết hạn. Kiểm tra lại trạng thái với kho và hướng dẫn khách theo quy trình; không tự gia hạn hoặc giải phóng hàng từ màn hình này.'
      : !hold.valid ? 'Tải lại thông tin đơn trước khi tiếp tục. Cửa hàng cần kiểm tra tình trạng giữ hàng.'
        : customer ? 'Cửa hàng cần kiểm tra và xác nhận đơn trong thời hạn này. Đặt hàng thành công chưa có nghĩa đã thanh toán.'
          : 'Kiểm tra thanh toán, thông tin nhận và tình trạng giữ hàng trước khi xác nhận. Thời gian hiển thị là tham khảo; hệ thống kiểm tra lại khi xử lý.'}</p>
  </section>;
}
