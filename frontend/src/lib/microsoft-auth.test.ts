import { describe, expect, it } from 'vitest';
import { microsoftAuthDetails, microsoftAuthError } from './microsoft-auth';

describe('Microsoft sign-in failures', () => {
  it('does not report the observed public-client rejection as missing configuration', () => {
    expect(
      microsoftAuthError(
        new Error(
          'auth.publicClient: Microsoft authorization failed (HTTP 401; invalid_client; AADSTS70002)'
        )
      )
    ).toBe('accountPublicClient');
  });

  it('distinguishes missing configuration, rejected registration, and Minecraft access', () => {
    expect(
      microsoftAuthError(
        'auth.clientId: configure your registered Microsoft application client ID'
      )
    ).toBe('accountMicrosoftConfigurationMissing');
    expect(
      microsoftAuthError(
        'auth.clientConfiguration: Microsoft rejected device login'
      )
    ).toBe('accountClientConfiguration');
    expect(
      microsoftAuthError('auth.clientRejected: Minecraft denied app access')
    ).toBe('accountMinecraftAccess');
    expect(
      microsoftAuthError(
        'auth.microsoft: Microsoft authorization failed (HTTP 503)'
      )
    ).toBe('accountAuthError');
  });

  it('keeps ownership, cancelled sessions, and account changes actionable', () => {
    expect(microsoftAuthError('auth.notOwned')).toBe('accountOwnership');
    expect(microsoftAuthError('auth.profileMissing')).toBe('accountOwnership');
    expect(microsoftAuthError('auth.cancelled')).toBe('accountDenied');
    expect(microsoftAuthError('auth.expired')).toBe('accountExpired');
    expect(microsoftAuthError('auth.accountChanged')).toBe('accountReauth');
  });

  it('does not claim app registration rejection for an unspecified Minecraft 403', () => {
    expect(
      microsoftAuthError(
        'auth.minecraftForbidden: Minecraft Services denied sign-in (HTTP 403)'
      )
    ).toBe('accountMinecraftForbidden');
    expect(microsoftAuthError('auth.minecraft: HTTP 401')).toBe(
      'accountAuthError'
    );
    expect(microsoftAuthError('auth.clientRejected: HTTP 403')).toBe(
      'accountMinecraftAccess'
    );
  });
});

describe('Minecraft response diagnostics', () => {
  it('shows the safe server category and response format', () => {
    expect(
      microsoftAuthDetails(
        new Error(
          'auth.minecraftForbidden: access refused (HTTP 403; response=json; provider=Forbidden)'
        )
      )
    ).toBe('HTTP 403; response=json; provider=Forbidden');
    expect(
      microsoftAuthDetails(
        'auth.clientRejected: access refused (HTTP 403; response=json; provider=InvalidAppRegistration)'
      )
    ).toBe('HTTP 403; response=json; provider=InvalidAppRegistration');
  });

  it('does not expose arbitrary fields, token values, or provider text', () => {
    expect(
      microsoftAuthDetails(
        'auth.minecraftForbidden: private-xsts-token (HTTP 403; response=json; provider=Forbidden-private-refresh-token; details=private-client-id)'
      )
    ).toBe('HTTP 403; response=json');
    expect(
      microsoftAuthDetails(
        'auth.minecraftForbidden: access refused (HTTP 403; response=private-token; provider=PrivateSecret)'
      )
    ).toBe('HTTP 403');
    expect(
      microsoftAuthDetails(
        'auth.microsoft: private-access-token (HTTP 401; response=json; provider=Forbidden)'
      )
    ).toBe('');
  });

  it('retains evidence of empty or non-JSON responses without revealing their content', () => {
    expect(
      microsoftAuthDetails(
        'auth.minecraftForbidden: access refused (HTTP 403; response=empty)'
      )
    ).toBe('HTTP 403; response=empty');
    expect(
      microsoftAuthDetails(
        'auth.minecraftForbidden: access refused (HTTP 403; response=non-json)'
      )
    ).toBe('HTTP 403; response=non-json');
  });
});
