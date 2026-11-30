import { BadRequestException, Body, Controller, Get, Headers, Param, Post } from '@nestjs/common';
import { FeedbackService } from './feedback.service';
import { CreateFeedbackDto } from './dto/create-feedback.dto';

@Controller('feedback')
export class FeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Get(':id')
  detail(@Param('id') id: string, @Headers('cookie') cookie: string | undefined) {
    if (!/^[1-9]\d*$/.test(id) || BigInt(id) > 9223372036854775807n) {
      throw new BadRequestException('Mã phản hồi không hợp lệ.');
    }
    return this.feedback.detail(id, cookie);
  }

  @Post()
  create(@Body() input: CreateFeedbackDto,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined) {
    return this.feedback.create(input, cookie, csrf);
  }
}
