import type { INestApplication } from '@nestjs/common'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'

export function createOpenApiDocument(app: INestApplication) {
  const config = new DocumentBuilder()
    .setTitle('有聚点 API')
    .setVersion('1.0')
    .addBearerAuth()
    .addCookieAuth('huiju_admin_session', { type: 'apiKey', in: 'cookie' }, 'admin_session')
    .build()

  const document = SwaggerModule.createDocument(app, config)
  // Nest 把 @Headers('authorization') 推断成必填，即使操作已声明允许匿名。
  for (const path of Object.values(document.paths)) {
    for (const method of ['get', 'post', 'put', 'patch', 'delete', 'options', 'head', 'trace'] as const) {
      const operation = path[method]
      const security = operation?.security
      if (!security?.some(rule => !Object.keys(rule).length) || !security.some(rule => 'bearer' in rule)) continue
      for (const param of operation?.parameters ?? []) {
        if ('in' in param && param.in === 'header' && param.name.toLowerCase() === 'authorization') {
          param.required = false
        }
      }
    }
  }
  return document
}
