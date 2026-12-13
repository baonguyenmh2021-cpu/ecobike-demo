import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiRequestError } from '../../services/http-client';

// One local action at a time, shared by verify/reset and resend controls.
// Unmounting ignores UI callbacks; it cannot undo a committed server request.
export function useAccountAction() {
  const [busy, setBusy] = useState(false);
  const locked = useRef(false), mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const run = useCallback(async (operation: (current: () => boolean) => Promise<void>) => {
    if (locked.current || !mounted.current) return;
    locked.current = true;
    setBusy(true);
    try { await operation(() => mounted.current); }
    finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }, []);
  return { busy, run };
}

export function accountActionError(cause: unknown, fallback: string, action: 'request' | 'verify' | 'reset' = 'request') {
  if (cause instanceof ApiRequestError) {
    if (action === 'verify' && cause.status === 400 && cause.message === 'Dữ liệu yêu cầu không hợp lệ.') {
      return 'Không thể xác minh. Kiểm tra email và mã; mã có thể sai, hết hạn hoặc đã sử dụng. Bạn có thể yêu cầu gửi lại mã.';
    }
    if (action === 'reset' && cause.status === 400 && cause.message === 'Dữ liệu yêu cầu không hợp lệ.') {
      return 'Không thể đặt lại mật khẩu. Kiểm tra email, mã khôi phục và yêu cầu mật khẩu. Mã có thể hết hạn hoặc đã sử dụng; bạn có thể yêu cầu mã mới.';
    }
    return cause.message;
  }
  if (cause instanceof TypeError || (cause instanceof Error && ['AbortError', 'TimeoutError'].includes(cause.name))) {
    if (action === 'reset') return 'Chưa nhận được kết quả. Yêu cầu có thể đã được xử lý; thử đăng nhập bằng mật khẩu mới hoặc dùng quy trình khôi phục trước khi gửi lại.';
    if (action === 'verify') return 'Chưa nhận được kết quả xác minh. Bạn có thể thử đăng nhập để kiểm tra trước khi xác minh lại.';
    return 'Chưa nhận được kết quả. Kiểm tra email trước khi gửi lại; thông tin đã nhập được giữ nguyên.';
  }
  return cause instanceof Error ? cause.message : fallback;
}
