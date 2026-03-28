#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib/core';
import { QuizApp_API_Prod } from '../lib/aws-cdk-quizapp-stack';

const app = new cdk.App();
new QuizApp_API_Prod(app, 'QuizApp-API-Prod-Stack', {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION,
  },
});
