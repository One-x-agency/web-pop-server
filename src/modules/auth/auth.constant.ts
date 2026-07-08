export enum TOKEN_TYPES {
    USER_REGISTRATION_TOKEN = 'user_registration_token',
    USER_ACCESS_TOKEN = 'user_access_token',
    USER_REFRESH_TOKEN = 'user_refresh_token',
}

// Single source of truth — login, registration and Google sign-in previously
// issued the same token type with three different lifetimes (24h/1h/7d).
export const ACCESS_TOKEN_TTL = '7d';
