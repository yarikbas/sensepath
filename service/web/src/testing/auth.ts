import { signal } from '@angular/core';
import { Role } from '../app/core/auth/auth.models';

/** Stand-in for AuthService: a signed-in person with these roles (a guest without any). */
export function fakeAuth(...initial: Role[]) {
  const roles = signal<Role[]>(initial);
  return {
    roles,
    isAuthenticated: signal(initial.length > 0),
    user: signal<{ id: string; displayName: string } | null>(
      initial.length > 0 ? { id: 'u1', displayName: 'Олена' } : null,
    ),
    hasAnyRole: (some: readonly Role[]) => some.some((r) => roles().includes(r)),
  };
}
