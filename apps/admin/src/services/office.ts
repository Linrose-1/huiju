import type { components } from '../../../../packages/api-client/src/generated'
export type OfficeTypes = components['schemas']
export class OfficeError extends Error {
  constructor(public status: number, message: string) { super(message) }
}
export function readOffice<T>(result: { data?: T; response: { status: number }; error?: unknown }): T {
  if (result.data !== undefined) return result.data
  const message = (result.error as { message?: unknown })?.message
  throw new OfficeError(result.response.status, typeof message === 'string' ? message : '操作失败，请稍后重试')
}
export function officeError(err: unknown) {
  return err instanceof OfficeError ? err.message : '网络异常，请重试'
}
export function bearer(token: string) { return { authorization: 'Bearer ' + token } }
