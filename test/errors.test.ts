import {
  GoogleWorkspaceIdTokenVerifierCertificateFetchError,
  GoogleWorkspaceIdTokenVerifierError,
  GoogleWorkspaceIdTokenVerifierInvalidIdTokenError,
  GoogleWorkspaceIdTokenVerifierValidateError,
  INVALID_ID_TOKEN_REASON,
} from '../src';

describe('GoogleWorkspaceIdTokenVerifierError', () => {
  test.each(Object.values(INVALID_ID_TOKEN_REASON))('invalid id token error keeps reason %s', (reason) => {
    const error = new GoogleWorkspaceIdTokenVerifierInvalidIdTokenError('id token was rejected', reason);

    expect(error).toBeInstanceOf(GoogleWorkspaceIdTokenVerifierInvalidIdTokenError);
    expect(error).toBeInstanceOf(GoogleWorkspaceIdTokenVerifierError);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('GoogleWorkspaceIdTokenVerifierInvalidIdTokenError');
    expect(error.reason).toBe(reason);
    expect(error.message).toBe('id token was rejected');
  });

  test('certificate fetch error keeps the cause', () => {
    const cause = new Error('Failed to retrieve verification certificates: 500');
    const error = new GoogleWorkspaceIdTokenVerifierCertificateFetchError(cause);

    expect(error).toBeInstanceOf(GoogleWorkspaceIdTokenVerifierCertificateFetchError);
    expect(error).toBeInstanceOf(GoogleWorkspaceIdTokenVerifierError);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('GoogleWorkspaceIdTokenVerifierCertificateFetchError');
    expect(error.cause).toBe(cause);
    expect(error.message).not.toContain('500');
  });

  test('validate error keeps the message', () => {
    const error = new GoogleWorkspaceIdTokenVerifierValidateError(
      'clientIds must be a non-empty array of non-empty strings',
    );

    expect(error).toBeInstanceOf(GoogleWorkspaceIdTokenVerifierValidateError);
    expect(error).toBeInstanceOf(GoogleWorkspaceIdTokenVerifierError);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('GoogleWorkspaceIdTokenVerifierValidateError');
    expect(error.message).toBe('clientIds must be a non-empty array of non-empty strings');
  });
});
