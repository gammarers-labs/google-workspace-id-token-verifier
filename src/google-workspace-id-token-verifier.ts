import { OAuth2Client, type TokenPayload } from 'google-auth-library';
import {
  GoogleWorkspaceIdTokenVerifierCertificateFetchError,
  GoogleWorkspaceIdTokenVerifierInvalidIdTokenError,
  GoogleWorkspaceIdTokenVerifierValidateError,
  INVALID_ID_TOKEN_REASON,
} from './core/errors';

/**
 * OAuth client IDs and Workspace domains accepted for a Google ID token.
 */
export interface GoogleWorkspaceIdTokenPolicy {
  /** OAuth client IDs accepted as `aud`. Any one match is enough. */
  readonly clientIds: readonly string[];
  /** Workspace hosted domains accepted as `hd`. Any one match is enough. */
  readonly workspaceDomains: readonly string[];
  /**
   * When omitted, `email_verified` must be true.
   * Set false to skip that check.
   */
  readonly requireEmailVerified?: boolean;
}

/**
 * Identity taken from an accepted Google ID token.
 */
export interface GoogleWorkspaceIdentity {
  readonly sub: string;
  readonly email: string;
  readonly hd: string;
  /** Verified payload so the caller can apply further checks. */
  readonly payload: TokenPayload;
}

/**
 * Optional client used by {@link GoogleWorkspaceIdTokenVerifier}.
 */
export interface GoogleWorkspaceIdTokenVerifierOptions {
  /**
   * Client used to verify the token.
   * When omitted, one client is created and reused for this instance.
   */
  readonly client?: OAuth2Client;
}

/**
 * Prefix `google-auth-library` adds when it cannot download verification certificates.
 * A rejected token is also an `Error`, so the prefix is how the two failures are split.
 */
const CERTIFICATE_FETCH_MESSAGE_PREFIX = 'Failed to retrieve verification certificates';

/** Request timeout for downloading Google's verification certificates. */
const CERTIFICATE_REQUEST_TIMEOUT_MS = 30_000;

/** Retry count for downloading Google's verification certificates. */
const CERTIFICATE_REQUEST_RETRIES = 2;

/**
 * Formats a claim value for an error message.
 * Strings are JSON-quoted so an empty value is visible.
 */
const showValue = (value: unknown): string => {
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  return String(value);
};

/**
 * True when `value` is a string with at least one character.
 */
const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;

/**
 * True when `value` is an array with at least one non-empty string.
 * A string is rejected so `includes` cannot match a substring of a domain.
 */
const isNonEmptyStringArray = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.length > 0 && value.every((item) => isNonEmptyString(item));

/**
 * Throws when a policy list is missing, empty, or holds a blank or non-string entry.
 *
 * @param name Policy field being checked.
 * @param value Runtime value of that field.
 * @throws GoogleWorkspaceIdTokenVerifierValidateError The value is not a non-empty array of non-empty strings.
 */
const ensureNonEmptyStringArray = (name: 'clientIds' | 'workspaceDomains', value: unknown): void => {
  if (!isNonEmptyStringArray(value)) {
    throw new GoogleWorkspaceIdTokenVerifierValidateError(
      `${name} must be a non-empty array of non-empty strings`,
    );
  }
};

/**
 * Returns true when `google-auth-library` failed to download verification certificates.
 * The library puts this prefix on the same `Error` type it uses for a bad token.
 */
const isCertificateFetchFailure = (error: unknown): error is Error =>
  error instanceof Error && error.message.startsWith(CERTIFICATE_FETCH_MESSAGE_PREFIX);

/**
 * Accepts a verified payload only when it belongs to one configured Workspace domain.
 * The email domain is not an allow list: it can be set outside Workspace.
 *
 * @param payload Payload from `verifyIdToken`, or undefined when the ticket has none.
 * @param policy Domains and email verification required by the caller.
 * @returns The identity fields and the original payload.
 * @throws GoogleWorkspaceIdTokenVerifierInvalidIdTokenError A required claim is missing or not allowed.
 */
const acceptIdentity = (
  payload: TokenPayload | undefined,
  policy: GoogleWorkspaceIdTokenPolicy,
): GoogleWorkspaceIdentity => {
  if (payload === undefined) {
    throw new GoogleWorkspaceIdTokenVerifierInvalidIdTokenError(
      'id token payload is missing',
      INVALID_ID_TOKEN_REASON.VERIFICATION_FAILED,
    );
  }

  if (policy.requireEmailVerified !== false && payload.email_verified !== true) {
    throw new GoogleWorkspaceIdTokenVerifierInvalidIdTokenError(
      `email_verified is ${showValue(payload.email_verified)}, expected true`,
      INVALID_ID_TOKEN_REASON.EMAIL_NOT_VERIFIED,
    );
  }

  // hd is the Workspace hosted domain. A missing hd is a personal Google account.
  if (!isNonEmptyString(payload.hd)) {
    throw new GoogleWorkspaceIdTokenVerifierInvalidIdTokenError(
      `hd is ${showValue(payload.hd)}, expected one of ${policy.workspaceDomains.join(', ')}`,
      INVALID_ID_TOKEN_REASON.HOSTED_DOMAIN_MISSING,
    );
  }

  if (!policy.workspaceDomains.includes(payload.hd)) {
    throw new GoogleWorkspaceIdTokenVerifierInvalidIdTokenError(
      `hd is ${showValue(payload.hd)}, expected one of ${policy.workspaceDomains.join(', ')}`,
      INVALID_ID_TOKEN_REASON.HOSTED_DOMAIN_MISMATCH,
    );
  }

  if (!isNonEmptyString(payload.sub)) {
    throw new GoogleWorkspaceIdTokenVerifierInvalidIdTokenError(
      `sub is ${showValue(payload.sub)}, expected a non-empty string`,
      INVALID_ID_TOKEN_REASON.SUBJECT_EMPTY,
    );
  }

  if (!isNonEmptyString(payload.email)) {
    throw new GoogleWorkspaceIdTokenVerifierInvalidIdTokenError(
      `email is ${showValue(payload.email)}, expected a non-empty string`,
      INVALID_ID_TOKEN_REASON.EMAIL_EMPTY,
    );
  }

  return {
    sub: payload.sub,
    email: payload.email,
    hd: payload.hd,
    payload,
  };
};

/**
 * Verifies a Google ID token for configured Workspace domains.
 * Create one instance per client ID and domain set and reuse it.
 * `OAuth2Client` caches Google's certificates on that instance.
 */
export class GoogleWorkspaceIdTokenVerifier {
  private readonly policy: GoogleWorkspaceIdTokenPolicy;
  private readonly client: OAuth2Client;

  /**
   * Validates `policy` and creates a verifier for that client ID and domain set.
   *
   * @param policy Client IDs, hosted domains, and email verification.
   * @param options Client to use instead of a new one.
   * @throws GoogleWorkspaceIdTokenVerifierValidateError `clientIds` or `workspaceDomains` is not a non-empty array of non-empty strings.
   */
  public constructor(
    policy: GoogleWorkspaceIdTokenPolicy,
    options?: GoogleWorkspaceIdTokenVerifierOptions,
  ) {
    // Reject a string list here. Array#includes on a string is a substring check.
    ensureNonEmptyStringArray('clientIds', policy.clientIds);
    ensureNonEmptyStringArray('workspaceDomains', policy.workspaceDomains);
    this.policy = policy;
    // One client per verifier. OAuth2Client caches the certificates it downloads.
    // gaxios has no request timeout unless the client sets one.
    this.client = options?.client ?? new OAuth2Client({
      transporterOptions: {
        timeout: CERTIFICATE_REQUEST_TIMEOUT_MS,
        retry: true,
        retryConfig: {
          retry: CERTIFICATE_REQUEST_RETRIES,
        },
      },
    });
  }

  /**
   * Verifies `idToken` and returns the Workspace identity.
   * Signature, `aud`, `exp`, and `iss` are left to `google-auth-library`.
   *
   * @param idToken Google ID token.
   * @returns The accepted identity. `payload` is there for further checks by the caller.
   * @throws GoogleWorkspaceIdTokenVerifierInvalidIdTokenError The token was rejected. The message does not include the token.
   * @throws GoogleWorkspaceIdTokenVerifierCertificateFetchError The verification certificates could not be fetched. The original error is `cause`.
   */
  public async verify(idToken: string): Promise<GoogleWorkspaceIdentity> {
    let payload: TokenPayload | undefined;
    try {
      const ticket = await this.client.verifyIdToken({
        idToken,
        audience: [...this.policy.clientIds],
      });
      payload = ticket.getPayload();
    } catch (error) {
      // A certificate download failure and a bad token are both Error.
      // The download failure is identified by the library's message prefix.
      // The library's own message can include the token, so a rejected token gets a fixed message.
      if (isCertificateFetchFailure(error)) {
        throw new GoogleWorkspaceIdTokenVerifierCertificateFetchError(error);
      }
      throw new GoogleWorkspaceIdTokenVerifierInvalidIdTokenError(
        'id token verification failed',
        INVALID_ID_TOKEN_REASON.VERIFICATION_FAILED,
      );
    }

    return acceptIdentity(payload, this.policy);
  }
}
