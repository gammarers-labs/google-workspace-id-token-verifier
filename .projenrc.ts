import { ProjenTypeScriptProject } from '@gammarers/projen-projects';
const project = new ProjenTypeScriptProject({
  name: 'google-workspace-id-token-verifier',
  repositoryUrl: 'https://github.com/gammarers-labs/google-workspace-id-token-verifier.git',
  deps: [
    'google-auth-library@^11.3.4',
  ],
  devDeps: [
    '@gammarers/projen-projects@^0.8.2',
  ],
});
project.synth();