export {
  GoogleWorkspaceIdTokenVerifierCertificateFetchError,
  GoogleWorkspaceIdTokenVerifierError,
  GoogleWorkspaceIdTokenVerifierInvalidIdTokenError,
  INVALID_ID_TOKEN_REASON,
  type GoogleWorkspaceIdTokenVerifierInvalidReason,
} from './core/errors';

export class Hello {
  public sayHello() {
    return 'hello, world!';
  }
}