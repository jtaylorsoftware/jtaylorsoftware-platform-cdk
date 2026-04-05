#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { ProdStage } from '../lib/prod-stage';
import { APP_CONFIGS } from '../lib/app-config';

const app = new cdk.App();

const deploymentEnv = {
  account: process.env.CDK_DEPLOY_ACCOUNT ?? process.env.CDK_DEFAULT_ACCOUNT,
  region: 'us-west-2',
};

const appConfig = APP_CONFIGS.prod;

new ProdStage(app, 'jtaylorsoftware-prod', {
  env: deploymentEnv,
  appConfig,
});

new ProdStage(app, 'jtaylorsoftware-prod-v2', {
  env: deploymentEnv,
  appConfig,
});