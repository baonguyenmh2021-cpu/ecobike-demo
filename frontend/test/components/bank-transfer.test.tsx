import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import BankTransferInstructions from '../../src/features/payments/BankTransferInstructions';
import { bankTransferConfig } from '../../src/features/payments/bank-transfer-config';

vi.mock('../../src/features/payments/bank-transfer-config', () => ({ bankTransferConfig: {
  bankName: 'BIDV', accountName: 'TRAN THI BAO NGUYEN', accountNumber: '8893454322',
  qrImageUrl: '/component-test-only-qr.jpg' as string | null,
} }));

describe('Manual bank-transfer instructions', () => {
  beforeEach(() => { bankTransferConfig.qrImageUrl = '/component-test-only-qr.jpg'; });

  it('keeps exact large amounts and copies the amount/memo separately from the fixed QR', async () => {
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    render(<BankTransferInstructions amountDue="9007199254740993.00" reference="ECO ORD123" />);
    expect(screen.getByText('9.007.199.254.740.993 ₫')).toBeTruthy();
    expect(screen.getByRole('img').getAttribute('src')).toBe('/component-test-only-qr.jpg');
    expect(screen.getByRole('link', { name: 'Tải ảnh QR' }).getAttribute('download'))
      .toBe('ecobike-bidv-qr-co-dinh.jpg');
    expect(screen.getByText(/QR cố định: nhập số tiền/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Sao chép nội dung' }));
    expect(write).toHaveBeenLastCalledWith('ECO ORD123');
    await user.click(screen.getByRole('button', { name: 'Sao chép thông tin thanh toán' }));
    expect(write).toHaveBeenLastCalledWith(expect.stringContaining('Số tiền: 9007199254740993 VND\nNội dung: ECO ORD123'));
    expect(screen.getByText(/Cửa hàng xác nhận thanh toán sau khi đối chiếu/)).toBeTruthy();
  });

  it.each(['0', '-1', 'NaN', '22.000.000', '100.25', '10000000000000000'])
  ('does not offer a QR or a copy action for invalid/non-integral amount %s', amount => {
    render(<BankTransferInstructions amountDue={amount} reference="ECO ORD123" />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('Chưa xác định');
  });

  it('removes payment actions for expired holds or dirty POS quotes', () => {
    render(<BankTransferInstructions amountDue="22000000.00" reference="ECO POS 12"
      disabledReason="Lưu cập nhật nháp để lấy đúng số tiền trước khi chuyển khoản." />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('Lưu cập nhật nháp');
  });

  it('keeps bank details usable when the original image has not been provided', () => {
    bankTransferConfig.qrImageUrl = null;
    render(<BankTransferInstructions amountDue="22000000.00" reference="ECO ORD123" />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('8893454322')).toBeTruthy();
    expect(screen.getByText(/Ảnh QR chưa sẵn sàng/)).toBeTruthy();
  });

  it('downloads the supplied lossless PNG with its original format', () => {
    bankTransferConfig.qrImageUrl = '/assets/bidv-qr-reviewed.png';
    render(<BankTransferInstructions amountDue="22000000.00" reference="ECO ORD123" />);
    expect(screen.getByRole('img').getAttribute('src')).toBe('/assets/bidv-qr-reviewed.png');
    expect(screen.getByRole('link', { name: 'Tải ảnh QR' }).getAttribute('download'))
      .toBe('ecobike-bidv-qr-co-dinh.png');
  });

  it('removes the download after an image error and gives a copy fallback', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('Permission denied'));
    render(<BankTransferInstructions amountDue="22000000.00" reference="ECO ORD123" />);
    fireEvent.error(screen.getByRole('img'));
    expect(screen.queryByRole('link')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Sao chép nội dung' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Chưa sao chép được'));
    expect(screen.getByText('ECO ORD123')).toBeTruthy();
  });
});
