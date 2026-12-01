import type { Config } from 'jest';

/**
 * Jest config for the CDK template tests in test/. ts-jest compiles TypeScript
 * on the fly; jest-autoclean removes the temp synth output CDK writes per test.
 */
const config: Config = {
  testEnvironment: 'node',
  roots: ['<rootDir>/test'],
  testMatch: ['**/*.test.ts'],
  transform: {
    '^.+\\.tsx?$': 'ts-jest'
  },
  setupFilesAfterEnv: ['aws-cdk-lib/testhelpers/jest-autoclean'],
};

export default config;
