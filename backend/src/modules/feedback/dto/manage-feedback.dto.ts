import { IsString, Length, Matches } from 'class-validator';

export class AssignFeedbackDto {
  @IsString() @Matches(/^[1-9]\d*$/)
  employeeId!: string;
}

export class FeedbackMessageDto {
  @IsString() @Length(10, 4000)
  message!: string;
}

export class ResolveFeedbackDto {
  @IsString() @Length(10, 4000)
  outcome!: string;
}
