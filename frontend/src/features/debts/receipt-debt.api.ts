import {requestJson} from '../../services/http-client';
export interface ReceiptDebtContext {
  source:{id:string;code:string;qcStatus:string;purchaseOrderId:string|null;purchaseOrderCode:string|null;purchaseOrderStatus:string|null;supplier:string|null};
  lines:Array<{id:string;sku:string;name:string;received:number;accepted:number;rejected:number;pending:number;unitCost:string|null;acceptedValue:string|null}>;
  snapshot:string;acceptedValue:string|null;blockers:string[];observedAt:string;
  debt:{id:string;total:string;paid:string;status:string;dueAt:string|null}|null;
  proof:{reference:string;evidenceUrl:string;reason:string;confirmedAt:string;acceptedValue:string}|null;
}
export interface ReceiptDebtInput {expectedSnapshot:string;expectedDebtTotal:string|null;reference:string;evidenceUrl:string;dueAt:string|null;reason:string}
export const getReceiptDebt=(id:string)=>requestJson<ReceiptDebtContext>(`/goods-receipts/${encodeURIComponent(id)}/supplier-debt`);
export const confirmReceiptDebt=(id:string,input:ReceiptDebtInput,csrf:string,key:string)=>requestJson<{debtId:string;totalAmount:string}>(`/goods-receipts/${encodeURIComponent(id)}/supplier-debt`,{method:'POST',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify(input)});
export interface DebtSource {
  state:string;recordedTotal:string;recordedPaid:string;observedAt:string;warnings:string[];
  source:null|{purchaseOrderId:string;purchaseOrderCode:string;purchaseOrderStatus:string;orderTotal:string;orderLineTotal:string;
    receipt:null|{id:string;code:string;qcStatus:string};qc:{received:string;accepted:string;rejected:string;pending:string;receivedValue:string|null;acceptedValue:string|null};
    sameSourceCount:number;poDebtCount:number;receiptDebtCount:number};
}
export const getDebtSource=(id:string)=>requestJson<DebtSource>(`/debts/${encodeURIComponent(id)}/source`);
export const receiptDebtWarnings:Record<string,string>={
  PO_REQUIRES_RECONCILIATION:'Tổng PO hoặc nhà cung cấp không khớp nguồn đã duyệt/gửi.',
  SOURCE_NOT_RECEIVED:'Nguồn PO chưa đủ điều kiện nhận hàng hoặc thiếu duyệt.',RECEIPT_REQUIRES_RECONCILIATION:'Dòng nhận, lượng PO hoặc biến động vật lý chưa khớp.',NO_ACCEPTED_VALUE:'Chưa có giá trị QC đạt để ghi nợ.',AMOUNT_EXCEEDS_STORAGE:'Giá trị vượt giới hạn lưu trữ.',
  EXISTING_PO_DEBT:'PO đã có khoản nợ theo toàn đơn. Cần đối soát trước khi ghi theo phiếu nhận.',DUPLICATE_RECEIPT_DEBTS:'Phiếu nhận đang có nhiều khoản nợ.',DEBT_PARTY_MISMATCH:'Khoản nợ không khớp nhà cung cấp của phiếu nhận.',
  DEBT_REQUIRES_RECONCILIATION:'Trạng thái hoặc sổ thanh toán công nợ chưa khớp.',RECORDED_DEBT_EXCEEDS_ACCEPTED:'Nợ đã ghi lớn hơn giá trị QC đạt. Cần xử lý điều chỉnh riêng.',ALREADY_RECORDED:'Đã ghi đủ giá trị QC đạt hiện tại; chưa có phần đạt bổ sung.',
  SOURCE_MISSING:'Không tìm thấy chứng từ nguồn.',RECEIPT_PO_MISSING:'Phiếu nhận chưa liên kết PO.',SOURCE_PARTY_MISMATCH:'Nguồn không thuộc nhà cung cấp của khoản nợ.',PO_APPROVAL_MISSING:'PO thiếu thời điểm duyệt.',PO_NOT_RECEIVING:'Trạng thái PO chưa chứng minh đã gửi/nhận hàng.',
  PO_LINE_TOTAL_MISMATCH:'Tổng PO không khớp các dòng.',RECEIPT_LINE_MISMATCH:'Dòng nhận không thuộc đúng PO/sản phẩm.',RECEIPT_COST_MISSING:'Thiếu giá thực nhập.',PHYSICAL_LEDGER_MISMATCH:'Biến động vật lý chưa khớp phiếu nhận.',DUPLICATE_SOURCE_DEBTS:'Có nhiều khoản nợ cùng chứng từ nguồn.',MIXED_PO_RECEIPT_DEBTS:'Đang có cả nợ theo toàn PO và theo phiếu nhận; cần kiểm tra nghĩa vụ bị ghi hai lần.'
};
