export type Role = 'user' | 'helper' | 'annotator' | 'admin' | 'support';

/** Mirrors `TokenResponse` of the identity service. */
export interface TokenResponse {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
  tokenType: string;
}

/** Mirrors `CodeSentResponse`: a letter with three words may be on its way. */
export interface LetterResponse {
  codeId: string;
}

/** Mirrors `UserResponse` of the identity service (`GET /users/me`). */
export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  preferredLanguage: string;
  roles: Role[];
  /** The person asked an admin to become an annotator. */
  annotatorRequest?: AnnotatorRequest | null;
}

export type AnnotatorRequest = 'Waiting' | 'Declined';

export interface RegisterRequest {
  password: string;
  email: string;
  displayName: string;
  preferredLanguage: string;
}

/** All identity calls go through the gateway prefix. */
export const IDENTITY_API = '/api/identity';
