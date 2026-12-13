import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import RegisterPage from '../../src/features/auth/RegisterPage';
import ForgotPasswordPage from '../../src/features/auth/ForgotPasswordPage';
import VerifyAccountPage from '../../src/features/auth/VerifyAccountPage';
import ResetPasswordPage from '../../src/features/auth/ResetPasswordPage';
import * as api from '../../src/features/auth/auth.api';
import { ApiRequestError } from '../../src/services/http-client';

vi.mock('../../src/features/auth/auth.api', () => ({
  registerAccount: vi.fn(), requestPasswordReset: vi.fn(), verifyAccount: vi.fn(),
  resendVerification: vi.fn(), resetPassword: vi.fn(),
}));

const scenarios = [
  { id: 'register', route: '/register', service: api.registerAccount, element: <RegisterPage />, resend: false },
  { id: 'forgot', route: '/forgot-password', service: api.requestPasswordReset, element: <ForgotPasswordPage />, resend: false },
  { id: 'verify', route: '/verify-account', service: api.verifyAccount, element: <VerifyAccountPage />, resend: false },
  { id: 'verify-resend', route: '/verify-account', service: api.resendVerification, element: <VerifyAccountPage />, resend: true },
  { id: 'reset', route: '/reset-password', service: api.resetPassword, element: <ResetPasswordPage />, resend: false },
  { id: 'reset-resend', route: '/reset-password', service: api.requestPasswordReset, element: <ResetPasswordPage />, resend: true },
] as const;
type Scenario = typeof scenarios[number];
const EMAIL = 'customer@example.test', PASSWORD = 'Testing!1234';

function Echo() { const location = useLocation(); return <div data-testid="route">{location.pathname}</div>; }
async function setup(spec: Scenario) {
  const user = userEvent.setup();
  render(<MemoryRouter initialEntries={[spec.route]}>
    <Link to="/away">Rời biểu mẫu</Link>
    <Routes><Route path={spec.route} element={spec.element} /><Route path="*" element={<Echo />} /></Routes>
  </MemoryRouter>);
  if (spec.id === 'register') {
    await user.type(screen.getByLabelText('Họ và tên'), 'Test customer');
    await user.type(screen.getByLabelText('Tên đăng nhập'), 'test_customer');
    await user.type(screen.getByLabelText('Email', { exact: true }), EMAIL);
    await user.type(screen.getByLabelText('Mật khẩu', { exact: true }), PASSWORD);
    await user.type(screen.getByLabelText('Xác nhận mật khẩu', { exact: true }), PASSWORD);
  } else if (spec.id.startsWith('verify')) {
    await user.type(screen.getByLabelText('Email đăng ký'), EMAIL);
    await user.type(screen.getByLabelText('Mã xác minh'), '123456');
  } else {
    await user.type(screen.getByLabelText('Email đã xác minh'), EMAIL);
    if (spec.id.startsWith('reset')) {
      await user.type(screen.getByLabelText('Mã khôi phục'), '123456');
      await user.type(screen.getByLabelText('Mật khẩu mới', { exact: true }), PASSWORD);
      await user.type(screen.getByLabelText('Xác nhận mật khẩu mới'), PASSWORD);
    }
  }
  const submit = () => spec.resend
    ? fireEvent.click(screen.getByRole('button', { name: 'Gửi lại mã' }))
    : fireEvent.submit(document.querySelector('form')!);
  return { user, submit };
}

describe('Account request isolation and uncertain network results', () => {
  beforeEach(() => { vi.resetAllMocks(); });

  it.each(scenarios)('$id submits once, preserves inputs after response loss and permits an explicit retry', async (spec) => {
    let reject!: (error: Error) => void;
    vi.mocked(spec.service).mockReturnValueOnce(new Promise((_resolve, r) => { reject = r; }));
    const { submit } = await setup(spec);
    const inputs = Array.from(document.querySelectorAll('input'));
    const values = inputs.map((input) => input.value);
    act(() => { submit(); submit(); });
    expect(spec.service).toHaveBeenCalledTimes(1);
    expect(inputs.every((input) => input.disabled)).toBe(true);
    await act(async () => { reject(new TypeError('Response lost')); });
    expect((await screen.findByRole('alert')).textContent).toContain('Chưa nhận được kết quả');
    expect(inputs.map((input) => input.value)).toEqual(values);
    expect(inputs.every((input) => !input.disabled)).toBe(true);
    vi.mocked(spec.service).mockResolvedValueOnce({ status: 'ACCEPTED' });
    await act(async () => { submit(); });
    expect(spec.service).toHaveBeenCalledTimes(2);
  });

  it.each(scenarios)('$id cannot navigate or change the next screen after unmount', async (spec) => {
    let resolve!: (value: { status: string }) => void;
    vi.mocked(spec.service).mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    const { user, submit } = await setup(spec);
    act(() => { submit(); });
    await user.click(screen.getByRole('link', { name: 'Rời biểu mẫu' }));
    expect(screen.getByTestId('route').textContent).toBe('/away');
    await act(async () => { resolve({ status: 'ACCEPTED' }); });
    expect(screen.getByTestId('route').textContent).toBe('/away');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it.each([scenarios[2], scenarios[4]])('$id shares its operation lock with resend', async (spec) => {
    let resolve!: (value: { status: string }) => void;
    vi.mocked(spec.service).mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    const { submit } = await setup(spec);
    act(() => {
      submit();
      fireEvent.click(screen.getByRole('button', { name: 'Gửi lại mã' }));
    });
    expect(spec.service).toHaveBeenCalledTimes(1);
    expect(api.resendVerification).not.toHaveBeenCalled();
    expect(api.requestPasswordReset).not.toHaveBeenCalled();
    await act(async () => { resolve({ status: 'ACCEPTED' }); });
  });

  it.each([scenarios[0], scenarios[4]])('$id validates password confirmation without sending a request', async (spec) => {
    const { user, submit } = await setup(spec);
    const confirmation = screen.getByLabelText(spec.id === 'register' ? 'Xác nhận mật khẩu' : 'Xác nhận mật khẩu mới', { exact: true });
    await user.clear(confirmation); await user.type(confirmation, 'Different!1234');
    await act(async () => { submit(); });
    expect(screen.getByRole('alert').textContent).toContain('không khớp');
    expect(spec.service).not.toHaveBeenCalled();
    expect((confirmation as HTMLInputElement).disabled).toBe(false);
  });

  it('retains entered OTP on a generic resend response and does not claim delivery or a new challenge', async () => {
    vi.mocked(api.resendVerification).mockResolvedValue({ status: 'ACCEPTED' });
    const { submit } = await setup(scenarios[3]);
    await act(async () => { submit(); });
    expect((screen.getByLabelText('Mã xác minh') as HTMLInputElement).value).toBe('123456');
    expect(screen.getByRole('status').textContent).toContain('Nếu tài khoản');
    expect(screen.getByRole('status').textContent).toContain('gửi lại quá sớm sẽ không tạo mã mới');
  });

  it('keeps a server validation error distinct from an uncertain network result', async () => {
    vi.mocked(api.verifyAccount).mockRejectedValue(new ApiRequestError('Mã xác minh không hợp lệ.', 400));
    const { submit } = await setup(scenarios[2]);
    await act(async () => { submit(); });
    expect(screen.getByRole('alert').textContent).toBe('Mã xác minh không hợp lệ.');
    expect((screen.getByLabelText('Mã xác minh') as HTMLInputElement).value).toBe('123456');
  });

  it('explains a generic verification 400 without guessing whether the email, code, expiry or replay caused it', async () => {
    vi.mocked(api.verifyAccount).mockRejectedValue(new ApiRequestError('Dữ liệu yêu cầu không hợp lệ.', 400));
    const { submit } = await setup(scenarios[2]);
    await act(async () => { submit(); });
    expect(screen.getByRole('alert').textContent).toBe('Không thể xác minh. Kiểm tra email và mã; mã có thể sai, hết hạn hoặc đã sử dụng. Bạn có thể yêu cầu gửi lại mã.');
    expect((screen.getByLabelText('Email đăng ký') as HTMLInputElement).value).toBe(EMAIL);
    expect((screen.getByLabelText('Mã xác minh') as HTMLInputElement).value).toBe('123456');
    expect(api.resendVerification).not.toHaveBeenCalled();
  });

  it('explains a generic reset 400 without claiming that the password has changed or requesting another code automatically', async () => {
    vi.mocked(api.resetPassword).mockRejectedValue(new ApiRequestError('Dữ liệu yêu cầu không hợp lệ.', 400));
    const { submit } = await setup(scenarios[4]);
    await act(async () => { submit(); });
    expect(screen.getByRole('alert').textContent).toBe('Không thể đặt lại mật khẩu. Kiểm tra email, mã khôi phục và yêu cầu mật khẩu. Mã có thể hết hạn hoặc đã sử dụng; bạn có thể yêu cầu mã mới.');
    expect((screen.getByLabelText('Mã khôi phục') as HTMLInputElement).value).toBe('123456');
    expect((screen.getByLabelText('Mật khẩu mới', { exact: true }) as HTMLInputElement).value).toBe(PASSWORD);
    expect(api.requestPasswordReset).not.toHaveBeenCalled();
  });
});
