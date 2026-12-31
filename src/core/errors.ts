/**
 * Reason stored on {@link GoogleWorkspaceIdTokenVerifierInvalidIdTokenError} for logs.
 * The id token itself is never a reason value.
 */
export const INVALID_ID_TOKEN_REASON = Object.freeze({
  HOSTED_DOMAIN_MISMATCH: 'hosted-domain-mismatch',
  HOSTED_DOMAIN_MISSING: 'hosted-domain-missing',
  EMAIL_NOT_VERIFIED: 'email-not-verified',
  SUBJECT_EMPTY: 'subject-empty',
  EMAIL_EMPTY: 'email-empty',
  VERIFICATION_FAILED: 'verification-failed',
} as const);

/**
 * Reason code for a rejected Google ID token.
 */
export type GoogleWorkspaceIdTokenVerifierInvalidReason =
  (typeof INVALID_ID_TOKEN_REASON)[keyof typeof INVALID_ID_TOKEN_REASON];

/**
 * Base type for errors thrown by this package.
 * Callers distinguish a rejected token, a certificate fetch failure, and an invalid policy by the subclass.
 */
export abstract class GoogleWorkspaceIdTokenVerifierError extends Error {
  override readonly name: string = 'GoogleWorkspaceIdTokenVerifierError';

  protected constructor(message: string) {
    super(message);
    Object.setPrototypeOf(this, GoogleWorkspaceIdTokenVerifierError.prototype);
  }
}

/**
 * The ID token was rejected.
 * `message` must not include the token. Use {@link reason} in logs.
 */
export class GoogleWorkspaceIdTokenVerifierInvalidIdTokenError extends GoogleWorkspaceIdTokenVerifierError {
  override readonly name: string = 'GoogleWorkspaceIdTokenVerifierInvalidIdTokenError';
  readonly reason: GoogleWorkspaceIdTokenVerifierInvalidReason;

  /**
   * @param message Text that names the failed check and does not include the token.
   * @param reason Which check failed.
   */
  constructor(message: string, reason: GoogleWorkspaceIdTokenVerifierInvalidReason) {
    super(message);
    this.reason = reason;
    Object.setPrototypeOf(this, GoogleWorkspaceIdTokenVerifierInvalidIdTokenError.prototype);
  }
}

/**
 * `clientIds` or `workspaceDomains` is not a non-empty array of non-empty strings.
 */
export class GoogleWorkspaceIdTokenVerifierValidateError extends GoogleWorkspaceIdTokenVerifierError {
  override readonly name: string = 'GoogleWorkspaceIdTokenVerifierValidateError';

  /**
   * @param message Text that names the invalid policy field.
   */
  constructor(message: string) {
    super(message);
    Object.setPrototypeOf(this, GoogleWorkspaceIdTokenVerifierValidateError.prototype);
  }
}

/**
 * Google's verification certificates could not be fetched.
 * This is a dependency failure. The original error is {@link cause}.
 */
export class GoogleWorkspaceIdTokenVerifierCertificateFetchError extends GoogleWorkspaceIdTokenVerifierError {
  override readonly name: string = 'GoogleWorkspaceIdTokenVerifierCertificateFetchError';
  readonly cause: unknown;

  /**
   * @param cause Error raised while fetching the certificates.
   */
  constructor(cause: unknown) {
    super('Failed to retrieve Google verification certificates');
    this.cause = cause;
    Object.setPrototypeOf(this, GoogleWorkspaceIdTokenVerifierCertificateFetchError.prototype);
  }
}
