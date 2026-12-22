import type { NestExpressApplication } from '@nestjs/platform-express'
import { NestFactory } from '@nestjs/core'
import { SwaggerModule } from '@nestjs/swagger'
import { SettlementWorker } from './communities/settlement-worker.js'
import { BoardRollup } from './communities/board-daily.js'
import { AppModule } from './app.module.js'
import { createOpenApiDocument } from './openapi.js'

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule,{rawBody:true})
  app.setGlobalPrefix('api/v1')
  app.useBodyParser('json', { limit: '8mb' })

  SwaggerModule.setup('api/docs', app, () => createOpenApiDocument(app))

  const port = Number(process.env.PORT ?? 3000)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535')
  }
  await app.listen(port)
  app.get(BoardRollup).start()
  app.get(SettlementWorker).start()
}

void bootstrap()
