import { boolean, char, datetime, index, int, json, mysqlEnum, mysqlTable, primaryKey, uniqueIndex, varchar } from 'drizzle-orm/mysql-core'
import { members } from './members.js'
import { offices } from './community-office.js'

const group = () => varchar('community_id',{length:32}).notNull().references(()=>offices.communityId)
const member = () => char('member_id',{length:36}).notNull().references(()=>members.id)
const uuid = (name:string)=>char(name,{length:36})
export const titleScopes=['public','platform','registered','private'] as const
export const titles=mysqlTable('office_titles',{
  id:uuid('id').primaryKey(), communityId:group(), name:varchar('name',{length:48}).notNull(),
  sort:int('sort').notNull(), active:boolean('active').notNull().default(true),
},t=>[uniqueIndex('title_name_uq').on(t.communityId,t.name),index('title_sort_idx').on(t.communityId,t.sort,t.id)])

export const titleRules=mysqlTable('title_rules',{
  communityId:group().primaryKey(), shortName:varchar('short_name',{length:32}).notNull().default(''),
  automatic:boolean('automatic').notNull().default(true), defaultId:uuid('default_id').references(()=>titles.id),
  scope:mysqlEnum('scope',titleScopes).notNull().default('registered'),
  circle:boolean('circle').notNull().default(true), version:int('version').notNull().default(1),
})

// One ordered set per membership. The first ID is the primary title. Keep a fresh revision even after clearing.
export const assignments=mysqlTable('member_titles',{
  communityId:group(),memberId:member(),ids:json('title_ids').$type<string[]>().notNull(),
  revision:uuid('revision').notNull(), updatedAt:datetime('updated_at',{mode:'date',fsp:3}).notNull(),
},t=>[primaryKey({columns:[t.communityId,t.memberId]}),index('member_titles_idx').on(t.memberId,t.communityId)])
export const favorites=mysqlTable('favorite_offices',{
  memberId:member().primaryKey(),communityId:group(),
})
