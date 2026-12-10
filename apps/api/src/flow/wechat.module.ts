import { Module } from '@nestjs/common'
import { WechatAdapter } from './wechat.js'

@Module({ providers: [WechatAdapter], exports: [WechatAdapter] })
export class WechatModule {}
