import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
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

export class WarrantyGuestChallengeDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  frameNumber?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60)
  orderCode?: string;

  @Transform(trim)
  @IsEmail({}, { message: 'Email xác minh quyền tra cứu bảo hành không hợp lệ.' })
  @MaxLength(254)
  email!: string;
}

export class WarrantyGuestVerifyDto extends WarrantyGuestChallengeDto {
  @Transform(trim)
  @IsString()
  @Matches(/^[0-9]{6}$/, { message: 'Mã xác minh phải gồm 6 chữ số.' })
  otp!: string;
}

export class CreateWarrantyRequestDto {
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

  @Transform(trim)
  @IsString()
  @MinLength(5, { message: 'Vui lòng mô tả sự cố tối thiểu 5 ký tự.' })
  @MaxLength(1000)
  description!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  evidenceUrl?: string;

  @IsOptional()
  @IsBoolean()
  verified?: boolean;
}

export class StaffCreateWarrantyRequestDto {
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

  @Transform(trim)
  @IsString()
  @MinLength(5, { message: 'Vui lòng mô tả lỗi cần kiểm tra bảo hành.' })
  @MaxLength(1000)
  description!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  evidenceUrl?: string;
}

export class ReceiveWarrantyDto {
  @IsBoolean({ message: 'Phải xác nhận người mang xe và số khung khớp chứng từ.' })
  verified!: boolean;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  frameNumber?: string;

  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Vui lòng ghi biên bản tình trạng xe khi tiếp nhận.' })
  @MaxLength(500)
  condition!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  accessoriesNote?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  evidenceUrl?: string;
}

export class AssessWarrantyDto {
  @IsBoolean({ message: 'Phải xác định kết luận đủ điều kiện bảo hành hay không.' })
  eligible!: boolean;

  @Transform(trim)
  @IsIn(['VEHICLE', 'BATTERY', 'MOTOR', 'OTHER'], {
    message: 'Phạm vi kiểm tra phải là VEHICLE, BATTERY, MOTOR hoặc OTHER.',
  })
  componentScope!: 'VEHICLE' | 'BATTERY' | 'MOTOR' | 'OTHER';

  @Transform(trim)
  @IsString()
  @MinLength(5, { message: 'Cần ghi rõ bằng chứng kiểm tra kỹ thuật tối thiểu 5 ký tự.' })
  @MaxLength(1000)
  evidence!: string;

  @Transform(trim)
  @IsString()
  @MinLength(5, { message: 'Cần nêu lý do kết luận đánh giá.' })
  @MaxLength(1000)
  reason!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  evidenceUrl?: string;
}

export class EscalateWarrantyExceptionDto {
  @Transform(trim)
  @IsString()
  @MinLength(5, { message: 'Vui lòng nêu rõ căn cứ trình duyệt ngoại lệ bảo hành.' })
  @MaxLength(1000)
  reason!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/, { message: 'Chi phí dự kiến không hợp lệ.' })
  estimatedCost?: string;

  @IsOptional()
  @Transform(trim)
  @IsIn(['STORE_ABSORBED', 'CUSTOMER_SHARED', 'MANUFACTURER_DEFECT'])
  costResponsibility?: 'STORE_ABSORBED' | 'CUSTOMER_SHARED' | 'MANUFACTURER_DEFECT';

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  evidenceUrl?: string;
}

export class AfterSalesExceptionDecisionDto {
  @Transform(trim)
  @IsIn(['APPROVED', 'REJECTED'], { message: 'Quyết định phải là APPROVED hoặc REJECTED.' })
  decision!: 'APPROVED' | 'REJECTED';

  @Transform(trim)
  @IsString()
  @MinLength(5, { message: 'Vui lòng ghi rõ lý do quyết định ngoại lệ tối thiểu 5 ký tự.' })
  @MaxLength(1000)
  reason!: string;

  @IsOptional()
  @Transform(trim)
  @IsIn(['STORE_ABSORBED', 'CUSTOMER_SHARED', 'MANUFACTURER_DEFECT'])
  costResponsibility?: 'STORE_ABSORBED' | 'CUSTOMER_SHARED' | 'MANUFACTURER_DEFECT';

  @IsOptional()
  @IsInt()
  @Min(0)
  approvedQty?: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  evidence?: string;
}
