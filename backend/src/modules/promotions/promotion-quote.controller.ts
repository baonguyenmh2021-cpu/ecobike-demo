import { Body, Controller, Header, Headers, HttpCode, Post } from '@nestjs/common';
import { PromotionQuoteDto } from './promotion-quote.dto';
import { PromotionQuoteService } from './promotion-quote.service';

@Controller('promotions')
export class PromotionQuoteController {
  constructor(private readonly quotes: PromotionQuoteService) {}

  @Post('quote')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  quote(@Headers('cookie') cookie: string | undefined, @Body() body: PromotionQuoteDto) {
    return this.quotes.quoteFromHttp(cookie, body);
  }
}
