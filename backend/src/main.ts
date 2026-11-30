import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';

import { AppModule } from './app.module';

import { configureHttpApp } from
  './common/bootstrap/configure-http-app';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  configureHttpApp(app);

  app.enableShutdownHooks();

  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid PORT');
  }

  await app.listen(port, process.env.HOST ?? '0.0.0.0');
}

void bootstrap().catch(() => {
  console.error(
    'Backend startup failed.',
  );

  process.exitCode = 1;
});
