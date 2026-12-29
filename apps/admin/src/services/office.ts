import { client, options, session, unwrap } from './admin'
import type { components } from '../../../../packages/api-client/src/generated'
export type OfficeTypes = components['schemas']
export class OfficeError extends Error {
  constructor(public status: number, message: string, public code?:string) { super(message) }
}
export function readOffice<T>(result: { data?: T; response: { status: number }; error?: unknown }): T {
  if (result.data !== undefined) return result.data
  const { message,code } = (result.error ?? {}) as { message?:unknown;code?:unknown }
  throw new OfficeError(result.response.status, typeof message === 'string' ? message : '操作失败，请稍后重试', typeof code==='string'?code:undefined)
}
export function officeError(err: unknown) {
  return err instanceof OfficeError ? err.message : '网络异常，请重试'
}
export function bearer(token: string) { return { authorization: 'Bearer ' + token } }

function csrf() { return { header: { 'X-CSRF-Token': session.csrfToken } } }
export const officeLogin = {
  async signIn(body: OfficeTypes['OfficeLoginInput']) { return readOffice(await client.POST('/api/v1/office/login',{body})) },
  async code(binding = false) {
    return binding ? readOffice(await client.POST('/api/v1/admin/office-binding/code',{params:csrf()}))
      : readOffice(await client.POST('/api/v1/office/code'))
  },
  async poll(secret: string,binding = false,accept?: boolean) {
    return binding ? readOffice(await client.POST('/api/v1/admin/office-binding/poll',{params:csrf(),body:{secret,accept}}))
      : readOffice(await client.POST('/api/v1/office/poll',{body:{secret}}))
  },
}
export const assistedApi = {
  list(offset:number) { return unwrap(client.GET('/api/v1/admin/handovers',{ ...options(),params:{query:{offset,limit:10}} })) },
  intake(body:OfficeTypes['AssistedInput']) { return unwrap(client.POST('/api/v1/admin/handovers',{ ...options(),params:csrf(),body })) },
  decide(body:OfficeTypes['AssistedDecision']) { return unwrap(client.POST('/api/v1/admin/handovers/review',{ ...options(),params:csrf(),body })) },
}
export function officeApi(token:string) {
  const header = bearer(token)
  const params = (id:string) => ({ path:{id},header })
  return {
    async officeAccess(id:string) { return readOffice(await client.GET('/api/v1/office/communities/{id}/access',{params:params(id)})) },
    async candidate(id:string,number:string) { return readOffice(await client.GET('/api/v1/office/communities/{id}/candidate',{params:{...params(id),query:{number}}})) },
    async candidates(id:string,offset:number,limit:number,search?:string) { return readOffice(await client.GET('/api/v1/office/communities/{id}/candidates',{params:{...params(id),query:{offset,limit,search}}})) },
    async delegates(id:string,offset:number,limit:number,search?:string,role?:OfficeTypes['DelegateDto']['role']) { return readOffice(await client.GET('/api/v1/office/communities/{id}/delegates',{params:{...params(id),query:{offset,limit,search,role}}})) },
    async grantHistory(id:string,offset:number,limit:number) { return readOffice(await client.GET('/api/v1/office/communities/{id}/history',{params:{...params(id),query:{offset,limit}}})) },
    async changeDelegate(id:string,body:OfficeTypes['DelegateChange']) { return readOffice(await client.POST('/api/v1/office/communities/{id}/delegates',{params:params(id),body})) },
    async subscription(id:string,body:OfficeTypes['PlanRequest']) { return readOffice(await client.POST('/api/v1/office/communities/{id}/subscription',{params:params(id),body})) },
    async board(id:string,body:OfficeTypes['BoardInput']) { return readOffice(await client.POST('/api/v1/office/communities/{id}/board',{params:params(id),body})) },
    async officeWork(id:string,body:OfficeTypes['WorkInput']) { return readOffice(await client.POST('/api/v1/office/communities/{id}/work',{params:params(id),body})) },
    async officeAct(id:string,body:OfficeTypes['WorkAction']) { return readOffice(await client.POST('/api/v1/office/communities/{id}/act',{params:params(id),body})) },
    async officeProof(id:string,body:OfficeTypes['ProofInput']) { return readOffice(await client.POST('/api/v1/office/communities/{id}/proof',{params:params(id),body})) },
    async officeFee(id:string,body:OfficeTypes['OfficeFeeInput']) { return readOffice(await client.POST('/api/v1/office/communities/{id}/fee',{params:params(id),body})) },
    async titleCatalog(id:string,offset:number,limit?:number) { return readOffice(await client.GET('/api/v1/office/communities/{id}/titles',{params:{...params(id),query:{offset,limit}}})) },
    async titleRoster(id:string,offset:number,limit?:number,memberId?:string,search?:string) { return readOffice(await client.GET('/api/v1/office/communities/{id}/title-members',{params:{...params(id),query:{offset,limit,memberId,search}}})) },
    async titleAssign(id:string,body:OfficeTypes['Appointment']) { return readOffice(await client.POST('/api/v1/office/communities/{id}/title-members',{params:params(id),body})) },
    async titleEdit(id:string,body:OfficeTypes['TitleEdit']) { return readOffice(await client.POST('/api/v1/office/communities/{id}/titles',{params:params(id),body})) },
    async titleSettings(id:string,body:OfficeTypes['TitleSettings']) { return readOffice(await client.POST('/api/v1/office/communities/{id}/title-settings',{params:params(id),body})) },
    async titleHistory(id:string,offset:number,limit?:number) { return readOffice(await client.GET('/api/v1/office/communities/{id}/title-history',{params:{...params(id),query:{offset,limit}}})) },
    async logout() { return readOffice(await client.POST('/api/v1/office/logout',{params:{header}})) },
    async groups(offset:number) { return readOffice(await client.GET('/api/v1/office/communities',{params:{header,query:{offset,limit:20}}})) },
    async joinQueue(id:string,offset:number,limit?:number,target?:string) { return readOffice(await client.GET('/api/v1/admissions/{id}/queue',{params:{...params(id),query:{offset,limit,target,order:'newest'}}})) },
    async decideJoin(group:string,id:string,approve:boolean) { return readOffice(await client.POST('/api/v1/admissions/{id}/queue',{params:params(group),body:{id,approve}})) },
    async chairs(id: string, offset: number, limit?:number) { return readOffice(await client.GET('/api/v1/office/communities/{id}/chairs', { params: { path: { id }, header, query:{ offset,limit } } })) },
    async handovers(offset: number) { return readOffice(await client.GET('/api/v1/office/handovers', { params: { header, query:{ offset } } })) },
    async changeChair(id: string, body: OfficeTypes['ChairInput']) { return readOffice(await client.POST('/api/v1/office/communities/{id}/chairs', { params: { path: { id }, header }, body })) },
    async replyHandover(id: string, body: OfficeTypes['HandoverReply']) { return readOffice(await client.POST('/api/v1/office/communities/{id}/handovers', { params: { path: { id }, header }, body })) },
    async policy(id: string) { return readOffice(await client.GET('/api/v1/office/communities/{id}/policy',{params:params(id)})) },
    async savePolicy(id: string, input: OfficeTypes['PolicyDto']) { return readOffice(await client.POST('/api/v1/office/communities/{id}/policy',{params:params(id),body:{...input,confirmed:true}})) },
  }
}
