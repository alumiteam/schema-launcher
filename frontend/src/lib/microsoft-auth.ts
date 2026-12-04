import type { TranslationKey } from './i18n';

const minecraftProviderCodes = new Set([
  'ForbiddenOperationException',
  'Forbidden',
  'InvalidAppRegistration',
  'UnauthorizedOperationException',
  'Unauthorized',
  'AuthenticationException',
  'IllegalArgumentException',
  'BadRequest',
  'NotFound',
  'TooManyRequests',
  'ServiceUnavailable',
  'InternalServerError',
]);

/** Display only the metadata from the native authentication command. */
export function microsoftAuthDetails(reason: unknown): string {
  const message = String(reason);
  if (!/auth\.(?:minecraft(?:Forbidden)?|clientRejected)\b/.test(message))
    return '';
  const details: string[] = [];
  const status = /\bHTTP ([1-5]\d{2})(?=[;)])/.exec(message)?.[1];
  if (status) details.push(`HTTP ${status}`);
  const response = /\bresponse=(json|empty|non-json)(?=[;)])/.exec(
    message
  )?.[1];
  if (response) details.push(`response=${response}`);
  const provider = /\bprovider=([A-Za-z]+)(?=[;)])/.exec(message)?.[1];
  if (provider && minecraftProviderCodes.has(provider))
    details.push(`provider=${provider}`);
  return details.join('; ');
}

/** Keep app-registration failures distinct from a missing build configuration. */
export function microsoftAuthError(reason: unknown): TranslationKey {
  const code = String(reason);
  if (/auth\.publicClient\b/i.test(code)) return 'accountPublicClient';
  if (/auth\.clientConfiguration\b/i.test(code))
    return 'accountClientConfiguration';
  if (/auth\.clientRejected\b/i.test(code)) return 'accountMinecraftAccess';
  if (/auth\.minecraftForbidden\b/i.test(code))
    return 'accountMinecraftForbidden';
  if (/auth\.clientId\b/i.test(code))
    return 'accountMicrosoftConfigurationMissing';
  if (/expired/i.test(code)) return 'accountExpired';
  if (/denied|cancelled/i.test(code)) return 'accountDenied';
  if (/notOwned|profileMissing/i.test(code)) return 'accountOwnership';
  if (/xboxProfile|xboxRegion|xboxChild/i.test(code)) return 'accountXbox';
  if (/signInRequired|accountMissing|accountChanged/i.test(code))
    return 'accountReauth';
  return 'accountAuthError';
}
