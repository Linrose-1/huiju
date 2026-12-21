import type { components } from '../../../../packages/api-client/src/generated'
import { adminApi, client, options, session, unwrap } from './admin'

export type Opening = components['schemas']['OpeningDto']
export type Pilot = components['schemas']['PilotInput']
const headers = () => ({ 'X-CSRF-Token': session.csrfToken })
export const openingsApi = {
  async owner(number: string) {
    const result = await adminApi.members({ q: number, profile: 'complete', offset: 0 })
    return result.items.find(row => row.memberNumber === number)
  },
  list(offset: number, state?: Opening['state']) {
    return unwrap(client.GET('/api/v1/admin/community-openings', { ...options(), params: { query: { offset, limit: 15, state } } }))
  },
  toggle(enabled: boolean, version: number) {
    return unwrap(client.PUT('/api/v1/admin/community-openings/settings', { ...options(), params: { header: headers() }, body: { enabled, version } }))
  },
  pilot(body: Pilot) {
    return unwrap(client.POST('/api/v1/admin/community-openings/pilot', { ...options(), params: { header: headers() }, body }))
  },
  decide(row: Opening, approve: boolean, reason?: string) {
    return unwrap(client.POST('/api/v1/admin/community-openings/{id}/review', { ...options(),
      params: { header: headers(), path: { id: row.id } }, body: { version: row.version, approve, reason } }))
  },
}
