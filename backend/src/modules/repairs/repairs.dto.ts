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

export class CreateRepairTicketDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(/^[1-9]\d{0,18}$/)
  warrantyRequestId?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(/^[1-9]\d{0,18}$/)
  vehicleUnitId?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  frameNumber?: string;

  @IsBoolean({ message: 'Cần xác định đây là sửa chữa bảo hành hay sửa dịch vụ có phí.' })
  isWarranty!: boolean;

  @Transform(trim)
  @IsString()
  @MinLength(5, { message: 'Vui lòng mô tả chẩn đoán ban đầu tối thiểu 5 ký tự.' })
  @MaxLength(1000)
  diagnosis!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  intakeNote?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/, { message: 'Chi phí báo giá không hợp lệ.' })
  quotedCost?: string;
}

export class QuoteRepairDto {
  @Transform(trim)
  @IsString()
  @Matches(/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/, { message: 'Số tiền báo giá phải là số >= 0.' })
  quotedCost!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  diagnosis?: string;
}

export class RepairConsentDto {
  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Cần ghi rõ mã hoặc bằng chứng xác nhận của khách hàng.' })
  @MaxLength(250)
  customerApprovalRef!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedQuoteVersion?: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class UpdateRepairStatusDto {
  @Transform(trim)
  @IsIn(['IN_PROGRESS', 'QC_DONE', 'READY', 'DELIVERED'], {
    message: 'Trạng thái phải là IN_PROGRESS, QC_DONE, READY hoặc DELIVERED.',
  })
  status!: 'IN_PROGRESS' | 'QC_DONE' | 'READY' | 'DELIVERED';

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  note?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  oldComponentSerial?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  newComponentSerial?: string;
}

export class IssueRepairPartDto {
  @Transform(trim)
  @IsString()
  @Matches(/^[1-9]\d{0,18}$/, { message: 'ID phụ tùng không hợp lệ.' })
  productId!: string;

  @IsInt({ message: 'Số lượng xuất phải là số nguyên.' })
  @Min(1, { message: 'Số lượng xuất tối thiểu là 1.' })
  quantity!: number;

  @IsOptional()
  @Transform(trim)
  @IsIn(['STORE', 'CUSTOMER'], { message: 'Bên chịu chi phí phải là STORE hoặc CUSTOMER.' })
  chargeParty?: 'STORE' | 'CUSTOMER';
}

export class ReturnRepairPartDto {
  @Transform(trim)
  @IsString()
  @Matches(/^[1-9]\d{0,18}$/, { message: 'ID phụ tùng hoàn trả không hợp lệ.' })
  productId!: string;

  @IsInt({ message: 'Số lượng hoàn phải là số nguyên.' })
  @Min(1, { message: 'Số lượng hoàn tối thiểu là 1.' })
  quantity!: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class RecordRepairProgressDto {
  @Transform(trim)
  @IsIn(['RECEIVED', 'WAITING_APPROVAL', 'IN_PROGRESS', 'QC_DONE', 'READY', 'DELIVERED'], {
    message: 'Trạng thái tiến độ sửa chữa không hợp lệ.',
  })
  status!: 'RECEIVED' | 'WAITING_APPROVAL' | 'IN_PROGRESS' | 'QC_DONE' | 'READY' | 'DELIVERED';

  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Vui lòng ghi chú nội dung tiến độ sửa chữa tối thiểu 3 ký tự.' })
  @MaxLength(1000)
  note!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  oldComponentSerial?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  newComponentSerial?: string;
}
