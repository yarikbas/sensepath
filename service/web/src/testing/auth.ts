import { signal } from '@angular/core';
import { Role, UserProfile } from '../app/core/auth/auth.models';

/** Stand-in for AuthService: a signed-in person in this mode, who has the other roles as well (a guest without any). */
export function fakeAuth(current?: Role, ...others: Role[]) {
  const mode = signal<Role | null>(current ?? null);
  return {
    mode,
    roles: signal<readonly Role[]>(current ? [current, ...others] : []),
    isAuthenticated: signal(current !== undefined),
    user: signal<Pick<UserProfile, 'id' | 'displayName' | 'annotatorRequest'> | null>(
      current ? { id: 'u1', displayName: 'Олена' } : null,
    ),
    hasAnyRole: (some: readonly Role[]) => some.some((r) => r === mode()),
  };
}
