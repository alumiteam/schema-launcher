import { describe, expect, it } from 'vitest';
import {
  alternativeAuthError,
  validAlternativeAuthAccount,
} from './alternative-auth';

describe('completed alternative profiles', () => {
  const uuid = '7'.repeat(32);
  const ely = {
    type: 'elyby',
    id: `elyby:${uuid}`,
    uuid,
    username: 'ElyPlayer',
  };

  it('accepts a canonical Ely.by profile', () => {
    expect(validAlternativeAuthAccount(ely)).toBe(true);
  });
  it.each([
    null,
    [],
    { ...ely, uuid: ely.id, id: `elyby:${ely.id}` },
    { ...ely, id: `elyby:elyby:${uuid}` },
    { ...ely, id: `microsoft:${uuid}` },
    { ...ely, type: 'microsoft' },
    { ...ely, username: '' },
    { ...ely, uuid: '' },
  ])(
    'rejects invalid metadata before declaring sign-in successful',
    (profile) => {
      expect(validAlternativeAuthAccount(profile)).toBe(false);
    }
  );
  it('rejects invalid Ely.by names', () => {
    expect(validAlternativeAuthAccount({ ...ely, username: '角色名' })).toBe(
      false
    );
  });
});

describe('alternative sign-in errors', () => {
  it.each([
    ['auth.alternativeOTP', 'alternativeErrorOTP'],
    ['auth.alternativeCredentials', 'alternativeErrorCredentials'],
    ['auth.alternativeProfiles', 'alternativeErrorProfiles'],
    ['auth.expired', 'alternativeExpired'],
    ['auth.alternativeResponse: token=private', 'alternativeError'],
    [
      new Error('auth.alternativeService: password=private'),
      'alternativeError',
    ],
  ])('shows a fixed translated message for %s', (reason, expected) => {
    expect(alternativeAuthError(reason)).toBe(expected);
  });
});
