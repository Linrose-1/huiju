import 'reflect-metadata'
import { expect, it } from 'vitest'
import type { SQL } from 'drizzle-orm'
import { MySqlDialect } from 'drizzle-orm/mysql-core'
import { history } from '../src/communities/settlement.js'
import type { Tx } from '../src/communities/common.js'

it.each([true,false])('restricts review history before pagination when archived = %s',async archived=>{
  const calls:(string|number)[]=[]
  const dialect=new MySqlDialect()
  const builder={
    from(){return builder},
    where(condition:SQL){
      const query=dialect.sqlToQuery(condition)
      expect(query.params).toEqual(archived?['group','restore','waiting']:['group'])
      if(archived) expect(query.sql).toMatch(/and \(.+ or .+\)/i)
      calls.push('scope')
      return builder
    },
    orderBy(){return builder},
    offset(n:number){calls.push(n);return builder},
    limit(n:number){calls.push(n);return []},
  }
  const tx={select:()=>builder} as unknown as Tx
  expect(await history(tx,'group',false,{command:'view',offset:20,limit:10},archived)).toEqual({reviews:[],moreReviews:false})
  expect(calls).toEqual(['scope',20,11])
})
