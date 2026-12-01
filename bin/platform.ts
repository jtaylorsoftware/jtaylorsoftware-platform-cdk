#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { ENV_NAMES, REGION } from '../platform-client/environments';
import { CiAccessStack } from '../lib/ci-access-stack';
import { PLATFORM_CONFIG } from '../lib/platform-config';
import { PlatformStack } from '../lib/platform-stack';

/**
 * CDK app for the shared platform: one `jtaylorsoftware-platform-<env>` stack per
 * environment, plus the account-level `jtaylorsoftware-ci-access` stack.
 *
 * Nothing deploys until a stack is named explicitly, e.g.
 * `npx cdk deploy jtaylorsoftware-platform-dev`. Avoid `--all`, which would
 * deploy every environment.
 */
const app = new cdk.App();

const deploymentEnv = {
  account: process.env.CDK_DEPLOY_ACCOUNT ?? process.env.CDK_DEFAULT_ACCOUNT,
  region: REGION,
};

for (const envName of ENV_NAMES) {
  new PlatformStack(app, `jtaylorsoftware-platform-${envName}`, {
    env: deploymentEnv,
    envName,
    config: PLATFORM_CONFIG[envName],
  });
}

new CiAccessStack(app, 'jtaylorsoftware-ci-access', { env: deploymentEnv });
