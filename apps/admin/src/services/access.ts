import { canReviewMembershipApplications, session } from './admin'

export const membershipApplicationsPath = '/membership-applications'
export function isMembershipApplicationsRoute(path: string) {
  return path.replace(/\/$/, '').toLowerCase() === membershipApplicationsPath
}

export function allowedRoute(path: string) {
  if (path === '/office') return undefined
  if (!session.account) return path === '/login' ? undefined : '/login'
  if (path.replace(/\/$/, '').toLowerCase() === '/community-openings' && session.account.openingAccess && session.account.openingAccess !== 'none') return undefined
  if (session.account.role === 'basic') {
    const route = path.replace(/\/$/, '').toLowerCase()
    return route === '/activities' || route === '/password' ? undefined : '/activities'
  }
  if (path === '/login') return '/analytics'
  if (isMembershipApplicationsRoute(path) && !canReviewMembershipApplications.value) return '/analytics'
  if (path.replace(/\/$/, '').toLowerCase() === '/community-openings' && session.account.role !== 'super_admin') return '/analytics'
  if (['/accounts', '/brand', '/mcp-settings'].includes(path) && session.account.role !== 'super_admin') return '/analytics'
  return undefined
}
