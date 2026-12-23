import { useState } from 'react';
import { catalogPriceCents, money } from '../products/products.api';
import { bankTransferConfig } from './bank-transfer-config';
import './bank-transfer.css';

export default function BankTransferInstructions({ amountDue, reference, disabledReason }: {
  amountDue: string;
  reference: string;
  disabledReason?: string | null;
}) {
  const [notice, setNotice] = useState('');
  const [imageFailed, setImageFailed] = useState(false);
  const cents = catalogPriceCents(amountDue);
  const valid = cents !== null && cents > 0n && cents % 100n === 0n
    && /^ECO (?:ORD[A-Za-z0-9-]{1,60}|POS [1-9]\d{0,19})$/.test(reference);
  const amount = cents === null ? '' : (cents / 100n).toString();
  const { bankName, accountName, accountNumber, qrImageUrl } = bankTransferConfig;
  const imageAvailable = Boolean(qrImageUrl) && !imageFailed;
  const downloadName = `ecobike-bidv-qr-co-dinh${qrImageUrl && /\.png(?:$|[?#])/.test(qrImageUrl) ? '.png' : '.jpg'}`;

  async function copy(text: string) {
    setNotice('');
    try {
      await navigator.clipboard.writeText(text);
      setNotice('Đã sao chép.');
    } catch {
      setNotice('Chưa sao chép được. Bạn có thể chọn và sao chép thông tin hiển thị bên dưới.');
    }
  }

  return <section className="bank-transfer" aria-label="Hướng dẫn chuyển khoản">
    <h2>Chuyển khoản ngân hàng</h2>
    {disabledReason || !valid ? <p role="status">{disabledReason
      ?? 'Chưa xác định được số tiền cần chuyển. Tải lại đơn hoặc liên hệ cửa hàng để kiểm tra.'}</p>
      : <>
        <div className="bank-transfer-layout">
          <div className="bank-transfer-details">
            <dl>
              <div><dt>Ngân hàng</dt><dd>{bankName}</dd></div>
              <div><dt>Người nhận</dt><dd>{accountName}</dd></div>
              <div><dt>Số tài khoản</dt><dd>{accountNumber}</dd></div>
              <div><dt>Số tiền cần chuyển</dt><dd className="bank-transfer-amount">{money(amount)}</dd></div>
              <div><dt>Nội dung chuyển khoản</dt><dd>{reference}</dd></div>
            </dl>
            <div className="bank-transfer-actions">
              <button type="button" onClick={() => void copy(reference)}>Sao chép nội dung</button>
              <button type="button" onClick={() => void copy([
                `Ngân hàng: ${bankName}`, `Người nhận: ${accountName}`,
                `Số tài khoản: ${accountNumber}`, `Số tiền: ${amount} VND`,
                `Nội dung: ${reference}`,
                'QR cố định: nhập số tiền và nội dung trên trong ứng dụng ngân hàng.',
              ].join('\n'))}>Sao chép thông tin thanh toán</button>
            </div>
          </div>
          {imageAvailable && <figure className="bank-transfer-qr">
            <img src={qrImageUrl!} alt={`QR nhận tiền ${bankName}, ${accountName}, tài khoản ${accountNumber}`}
              width={280} height={344} onError={() => setImageFailed(true)} />
            <figcaption>QR cố định: nhập số tiền và nội dung chuyển khoản được ghi bên cạnh.</figcaption>
            <a href={qrImageUrl!} download={downloadName}>Tải ảnh QR</a>
          </figure>}
        </div>
        {!imageAvailable && <p className="bank-transfer-note">Ảnh QR chưa sẵn sàng. Bạn có thể dùng thông tin tài khoản bên trên và kiểm tra người nhận trong ứng dụng ngân hàng.</p>}
        <p className="bank-transfer-note">Cửa hàng xác nhận thanh toán sau khi đối chiếu tiền thực nhận. Quét QR hoặc gửi ảnh giao dịch chưa phải xác nhận đã thanh toán.</p>
        <p role="status" aria-live="polite">{notice}</p>
      </>}
  </section>;
}
