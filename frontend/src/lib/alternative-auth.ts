import type { TranslationKey } from './i18n';
import type { Account } from './native';
import { validAlternativeUsername } from './model';

/** A completed sign-in must identify the selected provider and one canonical profile. */
export function validAlternativeAuthAccount(
  account: unknown
): account is Account {
  if (!account || typeof account !== 'object' || Array.isArray(account))
    return false;
  const profile = account as Record<string, unknown>;
  return (
    profile.type === 'elyby' &&
    typeof profile.uuid === 'string' &&
    /^[a-f0-9]{32}$/i.test(profile.uuid) &&
    profile.id === `elyby:${profile.uuid.toLowerCase()}` &&
    typeof profile.username === 'string' &&
    validAlternativeUsername(profile.username)
  );
}

/** Never display raw provider responses or credentials in the frontend. */
export function alternativeAuthError(reason: unknown): TranslationKey {
  const code = reason instanceof Error ? reason.message : String(reason);
  if (code.includes('auth.alternativeOTP')) return 'alternativeErrorOTP';
  if (code.includes('auth.alternativeCredentials'))
    return 'alternativeErrorCredentials';
  if (code.includes('auth.alternativeProfiles'))
    return 'alternativeErrorProfiles';
  if (code.includes('auth.expired')) return 'alternativeExpired';
  return 'alternativeError';
}
