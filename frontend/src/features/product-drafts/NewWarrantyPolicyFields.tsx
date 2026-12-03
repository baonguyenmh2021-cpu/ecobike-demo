import type {NewWarrantyPolicy} from './product-drafts.api';
export default function NewWarrantyPolicyFields({value,onChange,disabled}:{value:NewWarrantyPolicy;onChange:(value:NewWarrantyPolicy)=>void;disabled:boolean}){
 return <fieldset className="new-policy-fields" disabled={disabled}><legend>Phiên bản bảo hành mới đề xuất</legend><p>Chưa tạo chính sách đã duyệt. Chủ cửa hàng quyết định cùng gói; hiệu lực bằng thời điểm kích hoạt đề xuất. Để trống pin/động cơ nếu không quy định; 0 là không có tháng bảo hành.</p>
 <label htmlFor="new-policy-code">Mã phiên bản mới</label><input id="new-policy-code" required maxLength={40} pattern={String.raw`[A-Za-z0-9][A-Za-z0-9._\-]{0,39}`} value={value.versionCode} onChange={e=>onChange({...value,versionCode:e.target.value})}/>
 {(['vehicleMonths','batteryMonths','motorMonths'] as const).map((key,i)=><div key={key}><label htmlFor={'new-policy-'+key}>{['Bảo hành xe/sản phẩm (tháng)','Bảo hành pin (tháng, tùy chọn)','Bảo hành động cơ (tháng, tùy chọn)'][i]}</label><input id={'new-policy-'+key} type="number" required={key==='vehicleMonths'} min={0} max={2147483647} step={1} value={value[key]??''} onChange={e=>onChange({...value,[key]:e.target.value===''?null:Number(e.target.value)})}/></div>)}
 <label htmlFor="new-policy-terms">Điều khoản bảo hành mới</label><textarea id="new-policy-terms" required minLength={5} maxLength={10000} rows={5} value={value.terms} onChange={e=>onChange({...value,terms:e.target.value})}/>
 <label htmlFor="new-policy-maintenance">Lịch bảo dưỡng (tùy chọn)</label><textarea id="new-policy-maintenance" maxLength={10000} rows={3} value={value.maintenanceSchedule??''} onChange={e=>onChange({...value,maintenanceSchedule:e.target.value||null})}/>
 </fieldset>;
}
