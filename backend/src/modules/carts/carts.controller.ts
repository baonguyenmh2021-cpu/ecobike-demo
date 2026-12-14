import { Body, Controller, Delete, Get, Header, Headers, Param, Patch, Post, Res } from '@nestjs/common';
import { CartsService } from './carts.service';
import { CartItemDto, CartQuantityDto } from './dto/cart-item.dto';

interface CookieResponse { cookie(name: string, value: string,
  options: Record<string, unknown>): unknown }

@Controller('carts')
export class CartsController {
  constructor(private readonly carts: CartsService) {}

  @Get()
  @Header('Cache-Control','private, no-store')
  async get(@Headers('cookie') cookie: string | undefined,
    @Res({ passthrough: true }) response: CookieResponse) {
    const identity = await this.carts.identity(cookie, true);
    if (identity.guest) {
      response.cookie('ecobike_cart', identity.token, {
        httpOnly: true, secure: process.env.NODE_ENV === 'production',
        sameSite: process.env.NODE_ENV === 'production' &&
          process.env.COOKIE_SAME_SITE === 'none' ? 'none' : 'lax',
        path: '/api', maxAge: 30 * 24 * 60 * 60 * 1000,
      });
    }
    return this.carts.read(identity);
  }

  @Post('items')
  @Header('Cache-Control','private, no-store')
  async add(@Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Body() input: CartItemDto) {
    const identity = await this.carts.identity(cookie, false);
    this.carts.requireCsrf(identity, csrf);
    return this.carts.set(identity, input.sku, input.quantity);
  }

  @Patch('items/:sku')
  @Header('Cache-Control','private, no-store')
  async update(@Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Param('sku') sku: string, @Body() input: CartQuantityDto) {
    const identity = await this.carts.identity(cookie, false);
    this.carts.requireCsrf(identity, csrf);
    return this.carts.set(identity, sku, input.quantity);
  }

  @Delete('items/:sku')
  @Header('Cache-Control','private, no-store')
  async remove(@Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Param('sku') sku: string) {
    const identity = await this.carts.identity(cookie, false);
    this.carts.requireCsrf(identity, csrf);
    return this.carts.remove(identity, sku);
  }
}
