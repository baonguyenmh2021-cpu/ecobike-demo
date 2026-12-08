import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export const EXPENSE_CATEGORIES = [
  'RENT',
  'SALARY',
  'UTILITIES',
  'SOFTWARE',
  'MAINTENANCE',
  'MARKETING',
  'OTHER',
] as const;

export const EXPENSE_CHANNEL_SCOPES = ['ONLINE', 'POS', 'SHARED'] as const;

export class ExpenseScheduleLineDto {
  @Transform(trim)
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'Ngày ghi nhận dịch vụ phải theo định dạng YYYY-MM-DD.',
  })
  serviceDate!: string;

  @Transform(trim)
  @IsString()
  @Matches(/^-?(0|[1-9]\d{0,15})(\.\d{1,2})?$/, {
    message: 'Số tiền từng kỳ phân bổ không hợp lệ.',
  })
  amount!: string;
}

export class ConfirmExpenseDto {
  @Transform(trim)
  @IsString()
  @Matches(/^[A-Z0-9_]{3,50}$/, {
    message: 'Loại chứng từ nguồn không hợp lệ.',
  })
  sourceType!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(/^[1-9]\d{0,18}$/, {
    message: 'ID nguồn phải là số nguyên dương.',
  })
  sourceId?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(/^[A-Z0-9_-]{1,40}$/, {
    message: 'Mã dòng nguồn không hợp lệ.',
  })
  sourceLine?: string;

  @Transform(trim)
  @IsString()
  @IsIn(EXPENSE_CATEGORIES, { message: 'Nhóm chi phí không hợp lệ.' })
  expenseCategory!: (typeof EXPENSE_CATEGORIES)[number];

  @Transform(trim)
  @IsString()
  @IsIn(EXPENSE_CHANNEL_SCOPES, { message: 'Phạm vi kênh phân bổ không hợp lệ.' })
  channelScope!: (typeof EXPENSE_CHANNEL_SCOPES)[number];

  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Số hiệu chứng từ tối thiểu 2 ký tự.' })
  @MaxLength(120)
  documentRef!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  evidenceUrl?: string;

  @Transform(trim)
  @IsString()
  @MinLength(5, { message: 'Nội dung chi phí tối thiểu 5 ký tự.' })
  @MaxLength(1000)
  description!: string;

  @Transform(trim)
  @IsString()
  @Matches(/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/, {
    message: 'Tổng tiền chứng từ phải là số dương.',
  })
  amount!: string;

  @IsArray({ message: 'Cần ít nhất một dòng lịch ghi nhận dịch vụ.' })
  @ArrayMinSize(1)
  @ArrayMaxSize(36)
  @ValidateNested({ each: true })
  @Type(() => ExpenseScheduleLineDto)
  schedule!: ExpenseScheduleLineDto[];
}

export class AdjustExpenseDto {
  @IsInt({ message: 'expectedVersion phải là số nguyên dương.' })
  @Min(1)
  expectedVersion!: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsIn(EXPENSE_CHANNEL_SCOPES, { message: 'Phạm vi kênh phân bổ không hợp lệ.' })
  channelScope?: (typeof EXPENSE_CHANNEL_SCOPES)[number];

  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Số hiệu chứng từ điều chỉnh tối thiểu 2 ký tự.' })
  @MaxLength(120)
  documentRef!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  evidenceUrl?: string;

  @Transform(trim)
  @IsString()
  @MinLength(5, { message: 'Lý do điều chỉnh tối thiểu 5 ký tự.' })
  @MaxLength(1000)
  description!: string;

  @Transform(trim)
  @IsString()
  @Matches(/^-?(0|[1-9]\d{0,15})(\.\d{1,2})?$/, {
    message: 'Số tiền điều chỉnh không hợp lệ.',
  })
  amount!: string;

  @IsArray({ message: 'Cần ít nhất một dòng lịch điều chỉnh.' })
  @ArrayMinSize(1)
  @ArrayMaxSize(36)
  @ValidateNested({ each: true })
  @Type(() => ExpenseScheduleLineDto)
  schedule!: ExpenseScheduleLineDto[];
}

export class CloseExpensePeriodDto {
  @IsInt({ message: 'expectedVersion phải là số nguyên >= 0.' })
  @Min(0)
  expectedVersion!: number;
}
