# Google Workspace Id Token Verifier

[![npm version](https://img.shields.io/npm/v/google-workspace-id-token-verifier?style=flat-square)](https://www.npmjs.com/package/google-workspace-id-token-verifier)
[![license](https://img.shields.io/npm/l/google-workspace-id-token-verifier?style=flat-square)](https://www.npmjs.com/package/google-workspace-id-token-verifier)
[![Node.js](https://img.shields.io/node/v/google-workspace-id-token-verifier?style=flat-square)](https://www.npmjs.com/package/google-workspace-id-token-verifier)
[![build](https://img.shields.io/github/actions/workflow/status/gammarers-labs/google-workspace-id-token-verifier/build.yml?label=build&style=flat-square)](https://github.com/gammarers-labs/google-workspace-id-token-verifier/actions/workflows/build.yml)

Verifies a Google ID token and accepts only email-verified users in the configured Google Workspace domains.

A failure to download Google's verification certificates is reported separately from a rejected token.

## Features

- Accepts a Google ID token whose hosted domain (`hd`) is one of the configured Workspace domains
- Requires `email_verified` to be true, unless that check is turned off
- Reports a certificate download failure separately from a rejected token

## How it works

`GoogleWorkspaceIdTokenVerifier.verify` asks `google-auth-library` `verifyIdToken` to check the signature, `aud`, `exp`, and `iss`. This package does not check those claims itself.

`clientIds` and `workspaceDomains` must each be a non-empty array of non-empty strings. The constructor throws `GoogleWorkspaceIdTokenVerifierValidateError` when either list is missing that shape, including when a string is passed in place of an array.

`verify` accepts the token only when all of the following hold:

- `hd` equals one of `workspaceDomains`. A token with no `hd` is a personal Google account and is rejected.
- `email_verified` is true, unless `requireEmailVerified` is false.
- `sub` and `email` are non-empty.

The email address domain is not an allow list. An address at a Workspace domain can be created outside that Workspace, so the hosted-domain claim is the check.

The accepted result includes `payload`, the verified token payload, for further checks by the caller.

`verifyIdToken` uses the same `Error` type when the token is bad and when Google's verification certificates cannot be downloaded. This package splits those outcomes:

- `GoogleWorkspaceIdTokenVerifierInvalidIdTokenError` means the token was rejected. Respond with **401**. The message does not include the token. `reason` is there for logs.
- `GoogleWorkspaceIdTokenVerifierCertificateFetchError` means the certificates could not be downloaded. Respond with **5xx**. The original error is `cause`. A 401 would make a Google outage look like the caller presented a bad token.

`GoogleWorkspaceIdTokenVerifierValidateError` means `clientIds` or `workspaceDomains` failed the constructor check.

Check the specific error class before the base `GoogleWorkspaceIdTokenVerifierError`.

## Installation

### npm

```bash
npm install google-workspace-id-token-verifier
```

### yarn

```bash
yarn add google-workspace-id-token-verifier
```

### pnpm

```bash
pnpm add google-workspace-id-token-verifier
```

## Usage

Create one verifier for each client ID set and domain set, outside the handler, and reuse it. `OAuth2Client` caches the certificates on that instance.

```typescript
import {
  GoogleWorkspaceIdTokenVerifier,
  GoogleWorkspaceIdTokenVerifierCertificateFetchError,
  GoogleWorkspaceIdTokenVerifierInvalidIdTokenError,
} from 'google-workspace-id-token-verifier';

const verifier = new GoogleWorkspaceIdTokenVerifier({
  clientIds: ['your-client-id.apps.googleusercontent.com'],
  workspaceDomains: ['example.com'],
});

export const handler = async (idToken: string) => {
  try {
    const identity = await verifier.verify(idToken);
    return {
      statusCode: 200,
      body: JSON.stringify({ sub: identity.sub, email: identity.email }),
    };
  } catch (error) {
    if (error instanceof GoogleWorkspaceIdTokenVerifierInvalidIdTokenError) {
      return { statusCode: 401 };
    }
    if (error instanceof GoogleWorkspaceIdTokenVerifierCertificateFetchError) {
      return { statusCode: 500 };
    }
    throw error;
  }
};
```

Any one client ID and any one hosted domain is enough:

```typescript
new GoogleWorkspaceIdTokenVerifier({
  clientIds: [
    'client-a.apps.googleusercontent.com',
    'client-b.apps.googleusercontent.com',
  ],
  workspaceDomains: ['example.com', 'other.example'],
});
```

Skip the verified-email check:

```typescript
new GoogleWorkspaceIdTokenVerifier({
  clientIds: ['your-client-id.apps.googleusercontent.com'],
  workspaceDomains: ['example.com'],
  requireEmailVerified: false,
});
```

## Options

```typescript
new GoogleWorkspaceIdTokenVerifier(policy, options?)
```

### GoogleWorkspaceIdTokenPolicy

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `clientIds` | `readonly string[]` | Yes | OAuth client IDs accepted as `aud`. Any one match is enough. Must be a non-empty array of non-empty strings. |
| `workspaceDomains` | `readonly string[]` | Yes | Workspace hosted domains accepted as `hd`. Any one match is enough. Must be a non-empty array of non-empty strings. |
| `requireEmailVerified` | `boolean` | No | When omitted, `email_verified` must be true. Set `false` to skip that check. |

### GoogleWorkspaceIdTokenVerifierOptions

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `client` | `OAuth2Client` | No | Client from `google-auth-library` used to verify the token. When omitted, one client is created and reused for this instance. |

## Requirements

- Node.js >= 20.0.0

## License

This project is licensed under the Apache-2.0 License.
