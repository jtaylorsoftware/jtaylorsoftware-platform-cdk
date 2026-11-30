#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { DevStage } from '../lib/dev-stage';
import { ProdStage } from '../lib/prod-stage';
import { APP_CONFIGS } from '../lib/app-config';

const app = new cdk.App();

const deploymentEnv = {
  account: process.env.CDK_DEPLOY_ACCOUNT ?? process.env.CDK_DEFAULT_ACCOUNT,
  region: 'us-west-2',
};

new DevStage(app, 'jtaylorsoftware-dev', {
  env: deploymentEnv,
  appConfig: APP_CONFIGS.dev,
});

new ProdStage(app, 'jtaylorsoftware-prod-v2', {
  env: deploymentEnv,
  appConfig: APP_CONFIGS.prod,
});