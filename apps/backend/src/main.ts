import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe } from '@nestjs/common';
import { json } from 'express';
import { mkdirSync } from 'fs';
import { join } from 'path';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });

  // Tệp được gửi bằng Data URL trước khi Backend chuyển vào Supabase Storage.
  app.use(json({ limit: '12mb' }));

  app.setGlobalPrefix('api');

  const localUploadsDir = join(process.cwd(), 'uploads', 'evidence');
  mkdirSync(localUploadsDir, { recursive: true });
  app.useStaticAssets(localUploadsDir, { prefix: '/api/local-evidence/' });

  // Cho phép CORS từ Frontend Web
  const configuredOrigins = (process.env.CORS_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean);
  app.enableCors({
    origin: configuredOrigins.length ? configuredOrigins : [
      'http://localhost:5173',
      'http://localhost:3000',
      'http://127.0.0.1:5173',
      'http://127.0.0.1:3000',
    ],
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept'],
  });

  // Global Pipes & Interceptors & Filters
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(new ResponseInterceptor());

  // Swagger Documentation
  const config = new DocumentBuilder()
    .setTitle('EduPoint API Service')
    .setDescription('Tài liệu RESTful API cho Hệ thống Đánh giá Điểm rèn luyện Sinh viên (EduPoint)')
    .setVersion('1.0')
    .addBearerAuth()
    .build();

  if (process.env.NODE_ENV !== 'production' || process.env.ENABLE_SWAGGER === 'true') {
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = Number(process.env.PORT) || 3001;
  await app.listen(port, '0.0.0.0');
  console.log(`🚀 Backend EduPoint đang chạy tại: http://0.0.0.0:${port}/api`);
  console.log(`📑 Swagger Documentation sẵn sàng tại: http://0.0.0.0:${port}/api/docs`);
}

bootstrap();
