import type { paths } from '../../../../packages/api-client/src/generated'
import { client, options, session, unwrap } from './admin'

type LegalRoute = paths['/api/v1/admin/platform/legal']
type HistoryRoute = paths['/api/v1/admin/platform/legal/history']['get']
export type LegalDocuments = LegalRoute['get']['responses'][200]['content']['application/json']
export type LegalInput = paths['/api/v1/admin/platform/legal/draft']['patch']['requestBody']['content']['application/json']
type Publication = LegalRoute['put']['requestBody']['content']['application/json']
export type LegalHistory = HistoryRoute['responses'][200]['content']['application/json']

export const historyPageSize = 10
export const legalApi = {
  current: () => unwrap(client.GET('/api/v1/admin/platform/legal', options())),
  saveDraft: (body: LegalInput) => unwrap(client.PATCH('/api/v1/admin/platform/legal/draft', {
    ...options(), params: { header: { 'X-CSRF-Token': session.csrfToken } }, body,
  })),
  publish: (body: Publication) => unwrap(client.PUT('/api/v1/admin/platform/legal', {
    ...options(), params: { header: { 'X-CSRF-Token': session.csrfToken } }, body,
  })),
  history: (offset: number) => unwrap(client.GET('/api/v1/admin/platform/legal/history', {
    ...options(), params: { query: { offset, limit: historyPageSize } },
  })),
}
