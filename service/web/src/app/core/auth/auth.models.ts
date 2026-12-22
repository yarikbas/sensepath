export type Role = 'user' | 'helper' | 'annotator' | 'admin' | 'support';

/** Mirrors `TokenResponse` of the identity service. */
export interface TokenResponse {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
  tokenType: string;
}

/** Mirrors `UserResponse` of the identity service (`GET /users/me`). */
export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  preferredLanguage: string;
  roles: Role[];
}

export interface RegisterRequest {
  email: string;
  displayName: string;
  preferredLanguage: string;
  /** What the person will do on the site. */
  roles: readonly Role[];
}

/** All identity calls go through the gateway prefix. */
export const IDENTITY_API = '/api/identity';
