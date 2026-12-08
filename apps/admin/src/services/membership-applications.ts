import { client, options, session, unwrap } from './admin'

export const membershipApplicationPageSize = 20
export type MembershipApplicationMode = 'paid' | 'free'

export const membershipApplicationsApi = {
  organizations(offset: number, mode: MembershipApplicationMode = 'paid') {
    return unwrap(client.GET('/api/v1/admin/membership-applications/organizations', {
      ...options(), params: { query: { offset, limit: membershipApplicationPageSize, mode } },
    }))
  },
  pending(communityId: string, offset: number, mode: MembershipApplicationMode = 'paid') {
    return unwrap(client.GET('/api/v1/admin/membership-applications/organizations/{communityId}', {
      ...options(), params: { path: { communityId }, query: { offset, limit: membershipApplicationPageSize, mode } },
    }))
  },
  proof(communityId: string, applicationId: string) {
    return unwrap<Blob>(client.GET('/api/v1/admin/membership-applications/organizations/{communityId}/{applicationId}/proof', {
      credentials: 'include', cache: 'no-store', parseAs: 'blob' as const, params: { path: { communityId, applicationId } },
    }))
  },
  approve(communityId: string, applicationId: string) {
    return unwrap(client.POST('/api/v1/admin/membership-applications/organizations/{communityId}/{applicationId}/approve', {
      ...options(), params: { path: { communityId, applicationId }, header: { 'X-CSRF-Token': session.csrfToken } },
    }))
  },
}
