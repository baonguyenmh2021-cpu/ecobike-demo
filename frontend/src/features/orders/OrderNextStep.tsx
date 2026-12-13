export default function OrderNextStep({ status, paymentStatus, fulfillmentMethod, holdExpired = false }: {
  status: string; paymentStatus: string; fulfillmentMethod: string; holdExpired?: boolean;
}) {
  let message = 'Theo dõi thông tin đơn và liên hệ cửa hàng nếu cần hỗ trợ.';
  if (status === 'PLACED') {
    message = holdExpired
      ? 'Thời hạn giữ hàng đã qua. Liên hệ cửa hàng để kiểm tra trạng thái và được hướng dẫn đặt lại; chưa thể xác nhận theo lượt giữ này.'
      : paymentStatus === 'PAID'
      ? 'Đã ghi nhận thanh toán. Đơn đang chờ cửa hàng kiểm tra và xác nhận.'
      : paymentStatus === 'PARTIALLY_PAID'
        ? 'Khoản thanh toán chưa đủ tổng đơn. Cửa hàng cần đối chiếu trước khi xác nhận.'
        : 'Đơn đang chờ cửa hàng kiểm tra và xác nhận. Kiểm tra phương thức thanh toán đã chọn; trạng thái đặt đơn không thay thế xác nhận đã thu tiền.';
  } else if (status === 'CONFIRMED' || status === 'PICKED' || status === 'PROCESSING') {
    message = fulfillmentMethod === 'PICKUP'
      ? 'Cửa hàng tiếp tục chuẩn bị hàng. Chờ hướng dẫn nhận tại cửa hàng trước khi đến lấy.'
      : 'Cửa hàng tiếp tục chuẩn bị hàng và bàn giao vận chuyển. Theo dõi thông tin giao hàng bên dưới.';
  } else if (status === 'SHIPPED' || status === 'HANDED_OVER') {
    message = 'Đã ghi nhận bàn giao. Theo dõi thông tin nhận hàng và các cập nhật vận chuyển của cửa hàng.';
  } else if (status === 'DELIVERED' || status === 'COMPLETED') {
    message = 'Đã ghi nhận giao hoặc hoàn tất đơn. Kiểm tra chứng từ và thông tin hậu mãi của sản phẩm nếu có.';
  } else if (status === 'CANCEL_REQUESTED') {
    message = 'Yêu cầu hủy đã ghi nhận, khoản đã thu đang chờ xử lý hoàn tiền. Đơn chưa hủy hoàn tất.';
  } else if (status === 'CANCELED') {
    message = 'Đơn đã hủy. Kiểm tra riêng trạng thái thanh toán và hoàn tiền nếu trước đó đã có khoản thu.';
  }
  return <section className="order-next-step" aria-label="Bước tiếp theo"><h2>Bước tiếp theo</h2><p>{message}</p></section>;
}
