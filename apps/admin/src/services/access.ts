import { canReviewMembershipApplications, session } from './admin'

export const membershipApplicationsPath = '/membership-applications'
// Match Vue Router's static paths without altering the actual URL, IDs or query parameters.
export function routeKey(path: string) {
  return path.replace(/\/$/, '').toLowerCase()
}

export function isMembershipApplicationsRoute(path: string) {
  return routeKey(path) === membershipApplicationsPath
}

export function allowedRoute(path: string) {
  const route = routeKey(path)
  if (route === '/office') return undefined
  if (!session.account) return route === '/login' ? undefined : '/login'
  if (route === '/community-openings' && session.account.openingAccess && session.account.openingAccess !== 'none') return undefined
  if (session.account.role === 'basic') {
    return route === '/activities' || route === '/password' ? undefined : '/activities'
  }
  if (route === '/login') return '/analytics'
  if (route === membershipApplicationsPath && !canReviewMembershipApplications.value) return '/analytics'
  if (['/accounts', '/brand', '/mcp-settings', '/community-openings'].includes(route) && session.account.role !== 'super_admin') return '/analytics'
  return undefined
}
