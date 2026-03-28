#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { MyAppStage } from '../lib/my-stage';
import { APP_CONFIGS } from '../lib/app-config';

const app = new cdk.App();

const deploymentEnv = {
  account: '000000000000',
  region: 'us-west-2',
};

const appConfig = APP_CONFIGS.prod;

new MyAppStage(app, 'jtaylorsoftware-prod', {
  env: deploymentEnv,
  appConfig,
});

