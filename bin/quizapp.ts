#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib/core';
import { MyAppStage } from '../lib/my-stage';

const app = new cdk.App();

const prodEnv = {
  account: '000000000000',
  region: 'us-west-2',
};

const prodQuizAppApiStack = new MyAppStage(app, 'Prod', {
  env: prodEnv,
});

cdk.Tags.of(prodQuizAppApiStack).add('Environment', 'Production');
