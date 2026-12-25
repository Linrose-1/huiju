import { Body,Controller,Get,Header,Headers,HttpCode,Param,ParseUUIDPipe,Post,Query } from '@nestjs/common'
import { ApiBearerAuth,ApiOkResponse,ApiProperty,ApiPropertyOptional,ApiTags } from '@nestjs/swagger'
import { IsIn,IsOptional,Matches } from 'class-validator'
import { and,eq } from 'drizzle-orm'
import { communityMembers as cm } from '../database/schema/communities.js'
import { favorites,titleRules } from '../database/schema/titles.js'
import { IdentityService } from '../flow/identity.js'
import { MemberCardService } from '../flow/member-card.js'
import { PageQuery } from '../flow/pagination.js'
import { OkDto } from '../flow/dto.js'
import { FlowDatabase,fail } from '../flow/common.js'
import { personal } from './common.js'
import { available } from './subscription-state.js'
import { identityLines } from './title-display.js'

class FavoriteInput {
  @ApiProperty() @Matches(/^(?:c[a-f0-9]{24})?$/) communityId!:string
}
class CardTitlesQuery extends PageQuery {
  @ApiPropertyOptional({enum:['simple','full']}) @IsOptional() @IsIn(['simple','full']) mode?:'simple'|'full'
}
class PersonalTitle {
  @ApiProperty() label!:string
  @ApiPropertyOptional({description:'仅本人设置列表返回社群全名'}) fullName?:string
  @ApiProperty({type:[String]}) names!:string[]
  @ApiPropertyOptional() communityId?:string
  @ApiPropertyOptional() preferred?:boolean
}
class PersonalTitlesPage {
  @ApiProperty({type:[PersonalTitle]}) items!:PersonalTitle[]
  @ApiProperty() hasMore!:boolean
}
@ApiTags('member-titles') @ApiBearerAuth()
@Controller('member-titles')
export class PersonalTitlesController {
  constructor(private readonly db:FlowDatabase,private readonly identity:IdentityService,private readonly cards:MemberCardService) {}
  @Get('mine') @Header('Cache-Control','private, no-store') @ApiOkResponse({type:PersonalTitlesPage})
  async mine(@Query() page:PageQuery,@Headers('authorization') header?:string) {
    const viewer=await personal(this.identity,header)
    return this.list(viewer.id,viewer.id,page,true)
  }
  @Get('card/:id') @Header('Cache-Control','private, no-store') @ApiOkResponse({type:PersonalTitlesPage})
  async card(@Param('id',ParseUUIDPipe) id:string,@Query() page:CardTitlesQuery,@Headers('authorization') header?:string) {
    const viewer=await personal(this.identity,header)
    await this.cards.card(id,header,page.mode)
    return this.list(viewer.id,id,page,false)
  }
  private async list(viewer:string,id:string,page:PageQuery,mine:boolean) {
    const data=await this.db.db.transaction(tx=>identityLines(tx,viewer,[id],undefined,page,mine))
    return {items:data.items.filter(r=>mine||r.names.length).map(r=>({label:r.label,names:r.names,
      ...mine?{communityId:r.group,preferred:r.preferred,fullName:r.fullName}:{}})),hasMore:data.hasMore}
  }
  @Post('favorite') @HttpCode(200) @ApiOkResponse({type:OkDto})
  async favorite(@Body() input:FavoriteInput,@Headers('authorization') header?:string) {
    const {id:memberId}=await personal(this.identity,header)
    const {communityId}=input
    return this.db.db.transaction(async tx=>{
      if (!communityId) await tx.delete(favorites).where(eq(favorites.memberId,memberId))
      else {
        const [row]=await tx.select({id:cm.memberId}).from(cm).innerJoin(titleRules,eq(titleRules.communityId,cm.communityId))
          .where(and(available(cm.communityId),eq(cm.communityId,communityId),eq(cm.memberId,memberId),eq(cm.isRegistered,true))).for('share')
        if (!row) fail('FAVORITE_NOT_REGISTERED','请选择本人当前在册的社群',403)
        await tx.insert(favorites).values({memberId,communityId}).onDuplicateKeyUpdate({set:{communityId}})
      }
      return {ok:true}
    })
  }
}
