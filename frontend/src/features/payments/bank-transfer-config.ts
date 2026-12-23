// Public receiving details supplied and approved by the user on 23 December 2026.
// Keep the original QR image; never draw or generate a replacement for a missing file.
const images = import.meta.glob<string>([
  '../../assets/payments/bidv-qr.jpg', '../../assets/payments/bidv-qr.png',
], {
  eager: true, query: '?url', import: 'default',
});

export const bankTransferConfig: {
  bankName: string; accountName: string; accountNumber: string; qrImageUrl: string | null;
} = {
  bankName: 'BIDV',
  accountName: 'TRAN THI BAO NGUYEN',
  accountNumber: '8893454322',
  // Multiple receiving images are ambiguous: keep the text fallback until reviewed.
  qrImageUrl: Object.keys(images).length === 1 ? Object.values(images)[0] : null,
};
