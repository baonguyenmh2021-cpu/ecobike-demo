import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateReturnDto {
  @Transform(trim)
  @IsString()
  @Matches(/^[A-Za-z0-9-]{3,60}$/, { message: 'Mã đơn hàng không hợp lệ.' })
  orderCode!: string;

  @Transform(trim)
  @IsString()
  @Matches(/^[1-9]\d{0,18}$/, { message: 'ID dòng đơn hàng không hợp lệ.' })
  orderItemId!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(/^[1-9]\d{0,18}$/, { message: 'ID xe không hợp lệ.' })
  vehicleUnitId?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  frameNumber?: string;

  @IsOptional()
  @Transform(trim)
  @IsIn(['RETURN', 'EXCHANGE'], { message: 'Loại yêu cầu phải là RETURN hoặc EXCHANGE.' })
  requestType?: 'RETURN' | 'EXCHANGE';

  @IsInt({ message: 'Số lượng yêu cầu đổi trả phải là số nguyên dương.' })
  @Min(1, { message: 'Số lượng đổi trả tối thiểu là 1.' })
  quantity!: number;

  @Transform(trim)
  @IsString()
  @MinLength(5, { message: 'Vui lòng mô tả lý do đổi trả ít nhất 5 ký tự.' })
  @MaxLength(1000, { message: 'Lý do đổi trả tối đa 1000 ký tự.' })
  reason!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  evidenceUrl?: string;

  @IsOptional()
  @IsBoolean()
  verified?: boolean;
}

export class StaffCreateReturnDto {
  @Transform(trim)
  @IsString()
  @Matches(/^[1-9]\d{0,18}$/, { message: 'ID đơn hàng không hợp lệ.' })
  orderId!: string;

  @Transform(trim)
  @IsString()
  @Matches(/^[1-9]\d{0,18}$/, { message: 'ID dòng đơn hàng không hợp lệ.' })
  orderItemId!: string;

  @IsOptional()
  @Transform(trim)
  @IsIn(['RETURN', 'EXCHANGE'])
  requestType?: 'RETURN' | 'EXCHANGE';

  @IsInt()
  @Min(1)
  quantity!: number;

  @Transform(trim)
  @IsString()
  @MinLength(5, { message: 'Cần mô tả lý do đổi trả tối thiểu 5 ký tự.' })
  @MaxLength(1000)
  reason!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  evidenceUrl?: string;
}

export class ReceiveReturnDto {
  @IsBoolean({ message: 'Phải xác nhận kết quả đối chiếu chứng từ và hàng thực nhận.' })
  proofValid!: boolean;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  frameNumber?: string;

  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Vui lòng ghi nhận tình trạng thực tế khi tiếp nhận.' })
  @MaxLength(500)
  conditionNote!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  evidenceUrl?: string;
}

export class RecordReturnQcDto {
  @Transform(trim)
  @IsIn(['RESTOCKABLE', 'UNSELLABLE', 'REJECT_RETURN'], {
    message: 'Kết quả QC phải là RESTOCKABLE, UNSELLABLE hoặc REJECT_RETURN.',
  })
  disposition!: 'RESTOCKABLE' | 'UNSELLABLE' | 'REJECT_RETURN';

  @Transform(trim)
  @IsString()
  @MinLength(5, { message: 'Vui lòng ghi chú kết quả kiểm tra QC ít nhất 5 ký tự.' })
  @MaxLength(500)
  qcNote!: string;
}

export class EscalateReturnExceptionDto {
  @Transform(trim)
  @IsString()
  @MinLength(5, { message: 'Vui lòng nêu rõ lý do trình duyệt ngoại lệ.' })
  @MaxLength(1000)
  reason!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  evidenceUrl?: string;

  @IsOptional()
  @IsIn(['STORE_ABSORBED', 'CUSTOMER_SHARED', 'MANUFACTURER_DEFECT'])
  costResponsibility?: 'STORE_ABSORBED' | 'CUSTOMER_SHARED' | 'MANUFACTURER_DEFECT';
}

export class ReturnDecisionDto {
  @Transform(trim)
  @IsIn(['APPROVED', 'REJECTED'], { message: 'Quyết định phải là APPROVED hoặc REJECTED.' })
  decision!: 'APPROVED' | 'REJECTED';

  @Transform(trim)
  @IsString()
  @MinLength(5, { message: 'Vui lòng ghi rõ lý do quyết định tối thiểu 5 ký tự.' })
  @MaxLength(1000)
  reason!: string;

  @IsOptional()
  @IsInt({ message: 'Số lượng duyệt phải là số nguyên.' })
  @Min(0)
  approvedQty?: number;
}
