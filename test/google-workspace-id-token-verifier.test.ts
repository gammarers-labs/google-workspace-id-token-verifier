import * as fs from 'fs';
import { createRequire } from 'module';
import * as path from 'path';
import { OAuth2Client, type TokenPayload } from 'google-auth-library';
import {
  GoogleWorkspaceIdTokenVerifier,
  GoogleWorkspaceIdTokenVerifierCertificateFetchError,
  GoogleWorkspaceIdTokenVerifierInvalidIdTokenError,
  GoogleWorkspaceIdTokenVerifierValidateError,
  INVALID_ID_TOKEN_REASON,
  type GoogleWorkspaceIdTokenPolicy,
} from '../src';

jest.mock('google-auth-library', () => {
  const actual = jest.requireActual('google-auth-library');
  return {
    ...actual,
    OAuth2Client: jest.fn(),
  };
});

/**
 * Prefix locked here, not imported from the verifier.
 * The installed library must still contain it, or a dependency update changed the signal.
 */
const CERTIFICATE_FETCH_MESSAGE_PREFIX = 'Failed to retrieve verification certificates';

const requireFromTest = createRequire(__filename);

const idToken = 'header.payload.signature';

const policy: GoogleWorkspaceIdTokenPolicy = {
  clientIds: ['client-a', 'client-b'],
  workspaceDomains: ['example.com', 'other.example'],
};

const acceptedPayload = (): TokenPayload => ({
  iss: 'https://accounts.google.com',
  aud: 'client-a',
  sub: 'user-1',
  email: 'user@gmail.com',
  email_verified: true,
  hd: 'example.com',
  iat: 1,
  exp: 2,
});

// TokenPayload requires sub. Missing and empty claims are passed to lock the runtime rejection.
const payloadWith = (overrides: Record<string, unknown>): TokenPayload => ({
  ...acceptedPayload(),
  ...overrides,
}) as TokenPayload;

const stubClient = (verifyIdToken: jest.Mock): OAuth2Client => {
  // The verifier only calls verifyIdToken. This stub stands in for OAuth2Client.
  return { verifyIdToken } as unknown as OAuth2Client;
};

const verifyReturning = (payload: TokenPayload | undefined): jest.Mock =>
  jest.fn().mockResolvedValue({
    getPayload: () => payload,
  });

const caughtFrom = async (
  verifyIdToken: jest.Mock,
  verifyPolicy: GoogleWorkspaceIdTokenPolicy = policy,
): Promise<unknown> => {
  const verifier = new GoogleWorkspaceIdTokenVerifier(verifyPolicy, {
    client: stubClient(verifyIdToken),
  });
  try {
    await verifier.verify(idToken);
  } catch (error) {
    return error;
  }
  return undefined;
};

describe('GoogleWorkspaceIdTokenVerifier', () => {
  beforeEach(() => {
    jest.mocked(OAuth2Client).mockClear();
  });

  test.each(['example.com', 'other.example'])('accepts hosted domain %s with a verified email', async (hd) => {
    const payload = payloadWith({ hd, email: 'user@gmail.com' });
    const verifyIdToken = verifyReturning(payload);
    const verifier = new GoogleWorkspaceIdTokenVerifier(policy, {
      client: stubClient(verifyIdToken),
    });

    const identity = await verifier.verify(idToken);

    expect(identity).toEqual({
      sub: 'user-1',
      email: 'user@gmail.com',
      hd,
      payload,
    });
    expect(verifyIdToken).toHaveBeenCalledWith({
      idToken,
      audience: ['client-a', 'client-b'],
    });
    expect(OAuth2Client).not.toHaveBeenCalled();
  });

  test('accepts an unverified email when requireEmailVerified is false', async () => {
    const payload = payloadWith({ email_verified: false });
    const verifier = new GoogleWorkspaceIdTokenVerifier(
      { ...policy, requireEmailVerified: false },
      { client: stubClient(verifyReturning(payload)) },
    );

    await expect(verifier.verify(idToken)).resolves.toMatchObject({
      sub: 'user-1',
      email: 'user@gmail.com',
      hd: 'example.com',
    });
  });

  test.each([
    {
      label: 'a different hosted domain',
      overrides: { hd: 'nope.com' },
      reason: INVALID_ID_TOKEN_REASON.HOSTED_DOMAIN_MISMATCH,
      message: 'hd is "nope.com", expected one of example.com, other.example',
    },
    {
      label: 'a missing hosted domain',
      overrides: { hd: undefined },
      reason: INVALID_ID_TOKEN_REASON.HOSTED_DOMAIN_MISSING,
      message: 'hd is undefined, expected one of example.com, other.example',
    },
    {
      label: 'an empty hosted domain',
      overrides: { hd: '' },
      reason: INVALID_ID_TOKEN_REASON.HOSTED_DOMAIN_MISSING,
      message: 'hd is "", expected one of example.com, other.example',
    },
    {
      label: 'an unverified email',
      overrides: { email_verified: false },
      reason: INVALID_ID_TOKEN_REASON.EMAIL_NOT_VERIFIED,
      message: 'email_verified is false, expected true',
    },
    {
      label: 'a missing email_verified claim',
      overrides: { email_verified: undefined },
      reason: INVALID_ID_TOKEN_REASON.EMAIL_NOT_VERIFIED,
      message: 'email_verified is undefined, expected true',
    },
    {
      label: 'an empty sub',
      overrides: { sub: '' },
      reason: INVALID_ID_TOKEN_REASON.SUBJECT_EMPTY,
      message: 'sub is "", expected a non-empty string',
    },
    {
      label: 'a missing sub',
      overrides: { sub: undefined },
      reason: INVALID_ID_TOKEN_REASON.SUBJECT_EMPTY,
      message: 'sub is undefined, expected a non-empty string',
    },
    {
      label: 'an empty email',
      overrides: { email: '' },
      reason: INVALID_ID_TOKEN_REASON.EMAIL_EMPTY,
      message: 'email is "", expected a non-empty string',
    },
    {
      label: 'a missing email',
      overrides: { email: undefined },
      reason: INVALID_ID_TOKEN_REASON.EMAIL_EMPTY,
      message: 'email is undefined, expected a non-empty string',
    },
  ])('rejects $label', async ({ overrides, reason, message }) => {
    const caught = await caughtFrom(verifyReturning(payloadWith(overrides)));

    expect(caught).toBeInstanceOf(GoogleWorkspaceIdTokenVerifierInvalidIdTokenError);
    expect(caught).toMatchObject({ reason, message });
    expect((caught as GoogleWorkspaceIdTokenVerifierInvalidIdTokenError).message).not.toContain(idToken);
  });

  test('rejects a missing payload', async () => {
    const caught = await caughtFrom(verifyReturning(undefined));

    expect(caught).toBeInstanceOf(GoogleWorkspaceIdTokenVerifierInvalidIdTokenError);
    expect(caught).toMatchObject({
      reason: INVALID_ID_TOKEN_REASON.VERIFICATION_FAILED,
      message: 'id token payload is missing',
    });
  });

  test('rejects a token verifyIdToken rejects', async () => {
    const verifyIdToken = jest.fn().mockRejectedValue(new Error(`Wrong number of segments in token: ${idToken}`));
    const caught = await caughtFrom(verifyIdToken);

    expect(caught).toBeInstanceOf(GoogleWorkspaceIdTokenVerifierInvalidIdTokenError);
    expect(caught).toMatchObject({
      reason: INVALID_ID_TOKEN_REASON.VERIFICATION_FAILED,
      message: 'id token verification failed',
    });
    expect((caught as GoogleWorkspaceIdTokenVerifierInvalidIdTokenError).message).not.toContain(idToken);
  });

  test('rejects a non-Error failure from verifyIdToken', async () => {
    const verifyIdToken = jest.fn().mockRejectedValue(`${CERTIFICATE_FETCH_MESSAGE_PREFIX}: 500`);
    const caught = await caughtFrom(verifyIdToken);

    expect(caught).toBeInstanceOf(GoogleWorkspaceIdTokenVerifierInvalidIdTokenError);
    expect(caught).toMatchObject({
      reason: INVALID_ID_TOKEN_REASON.VERIFICATION_FAILED,
    });
  });

  test('rejects a certificate fetch failure', async () => {
    const cause = new Error(`${CERTIFICATE_FETCH_MESSAGE_PREFIX}: connect ETIMEDOUT`);
    const caught = await caughtFrom(jest.fn().mockRejectedValue(cause));

    expect(caught).toBeInstanceOf(GoogleWorkspaceIdTokenVerifierCertificateFetchError);
    expect(caught).toMatchObject({ cause });
    expect((caught as GoogleWorkspaceIdTokenVerifierCertificateFetchError).message).not.toContain(idToken);
  });

  test('does not treat a later occurrence of the certificate prefix as a fetch failure', async () => {
    const cause = new Error(`status ${CERTIFICATE_FETCH_MESSAGE_PREFIX}: 500`);
    const caught = await caughtFrom(jest.fn().mockRejectedValue(cause));

    expect(caught).toBeInstanceOf(GoogleWorkspaceIdTokenVerifierInvalidIdTokenError);
    expect(caught).not.toBeInstanceOf(GoogleWorkspaceIdTokenVerifierCertificateFetchError);
  });

  test('reuses one OAuth2Client', async () => {
    const verifyIdToken = verifyReturning(acceptedPayload());
    // mockImplementation must return the client. Jest's constructed this is not that object.
    jest.mocked(OAuth2Client).mockImplementation(() => stubClient(verifyIdToken));
    const verifier = new GoogleWorkspaceIdTokenVerifier(policy);

    await verifier.verify(idToken);
    await verifier.verify(idToken);

    expect(OAuth2Client).toHaveBeenCalledTimes(1);
    expect(verifyIdToken).toHaveBeenCalledTimes(2);
  });

  test('creates a default OAuth2Client with a certificate request timeout and retry limit', () => {
    new GoogleWorkspaceIdTokenVerifier(policy);

    // Values locked here, not imported from the verifier.
    expect(OAuth2Client).toHaveBeenCalledWith({
      transporterOptions: {
        timeout: 30_000,
        retry: true,
        retryConfig: {
          retry: 2,
        },
      },
    });
  });
});

describe('policy validation', () => {
  const validClientIds = ['client-a'];
  const validWorkspaceDomains = ['example.com'];

  test.each([
    {
      label: 'clientIds as a string',
      policy: {
        // GoogleWorkspaceIdTokenPolicy.clientIds accepts only readonly string[].
        // A string is passed to lock the runtime rejection.
        clientIds: 'client-a' as unknown as readonly string[],
        workspaceDomains: validWorkspaceDomains,
      },
      message: 'clientIds must be a non-empty array of non-empty strings',
    },
    {
      label: 'workspaceDomains as a string',
      policy: {
        clientIds: validClientIds,
        // GoogleWorkspaceIdTokenPolicy.workspaceDomains accepts only readonly string[].
        // A string is passed to lock the runtime rejection of substring matches such as hd ample.co.
        workspaceDomains: 'example.com' as unknown as readonly string[],
      },
      message: 'workspaceDomains must be a non-empty array of non-empty strings',
    },
    {
      label: 'an empty clientIds array',
      policy: {
        clientIds: [],
        workspaceDomains: validWorkspaceDomains,
      },
      message: 'clientIds must be a non-empty array of non-empty strings',
    },
    {
      label: 'an empty workspaceDomains array',
      policy: {
        clientIds: validClientIds,
        workspaceDomains: [],
      },
      message: 'workspaceDomains must be a non-empty array of non-empty strings',
    },
    {
      label: 'an empty clientIds element',
      policy: {
        clientIds: [''],
        workspaceDomains: validWorkspaceDomains,
      },
      message: 'clientIds must be a non-empty array of non-empty strings',
    },
    {
      label: 'an empty workspaceDomains element',
      policy: {
        clientIds: validClientIds,
        workspaceDomains: [''],
      },
      message: 'workspaceDomains must be a non-empty array of non-empty strings',
    },
    {
      label: 'a non-string clientIds element',
      policy: {
        // GoogleWorkspaceIdTokenPolicy.clientIds accepts only readonly string[].
        // A number element is passed to lock the runtime rejection.
        clientIds: [1] as unknown as readonly string[],
        workspaceDomains: validWorkspaceDomains,
      },
      message: 'clientIds must be a non-empty array of non-empty strings',
    },
    {
      label: 'a non-string workspaceDomains element',
      policy: {
        clientIds: validClientIds,
        // GoogleWorkspaceIdTokenPolicy.workspaceDomains accepts only readonly string[].
        // A number element is passed to lock the runtime rejection.
        workspaceDomains: [1] as unknown as readonly string[],
      },
      message: 'workspaceDomains must be a non-empty array of non-empty strings',
    },
  ])('rejects $label', ({ policy: invalidPolicy, message }) => {
    expect(() => new GoogleWorkspaceIdTokenVerifier(invalidPolicy)).toThrow(GoogleWorkspaceIdTokenVerifierValidateError);
    expect(() => new GoogleWorkspaceIdTokenVerifier(invalidPolicy)).toThrow(message);
  });
});

describe('certificate fetch message prefix', () => {
  test('google-auth-library still prefixes certificate fetch failures', () => {
    const packageJsonPath = requireFromTest.resolve('google-auth-library/package.json');
    const sourcePath = path.join(path.dirname(packageJsonPath), 'build/src/auth/oauth2client.js');
    const source = fs.readFileSync(sourcePath, 'utf8');

    expect(source).toContain(CERTIFICATE_FETCH_MESSAGE_PREFIX);
  });
});
