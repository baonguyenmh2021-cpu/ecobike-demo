import {purchaseMoney} from '../procurement/procurement.api';
import type {MonthlyBudget} from './approvals.api';
export default function BudgetSummary({budget,orderTotal}:{budget:MonthlyBudget;orderTotal?:string}){
 return <section className="management-section"><h2>Ngân sách nhập hàng · {budget.period}</h2>
  <p>Theo tháng dương lịch, giờ Việt Nam. Ngân sách được cam kết khi duyệt, không trừ thêm khi gửi hoặc nhận hàng.</p>
  {budget.state!=='CONFIGURED'&&<p role="alert" className="form-error">{budget.state==='MISSING'?'Chưa cấu hình ngân sách tháng.':'Cấu hình ngân sách không hợp lệ.'} Không thể phê duyệt.</p>}
  <dl className="purchase-order-summary"><dt>Ngân sách được cấp</dt><dd>{budget.allocated===null?'Chưa có':purchaseMoney(budget.allocated)}</dd>
   <dt>Đã cam kết</dt><dd>{purchaseMoney(budget.used)}</dd><dt>Còn lại</dt><dd>{budget.remaining===null?'Chưa xác định':purchaseMoney(budget.remaining)}</dd>
   {orderTotal!==undefined&&<><dt>Giá trị đơn</dt><dd>{purchaseMoney(orderTotal)}</dd><dt>Dự kiến còn lại sau duyệt</dt><dd>{budget.projectedRemaining===null?'Chưa xác định':purchaseMoney(budget.projectedRemaining)}</dd></>}
   <dt>Tỷ lệ sử dụng</dt><dd>{budget.utilizationPercent===null?'Không xác định khi chưa có ngân sách dương':`${budget.utilizationPercent}%`}</dd>
   {orderTotal!==undefined&&<><dt>Dự kiến sử dụng sau duyệt</dt><dd>{budget.projectedUtilizationPercent===null?'Chưa xác định':`${budget.projectedUtilizationPercent}%`}</dd></>}
  </dl>
 </section>;
}
