#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib/core';
import { AwsCdkQuizappStack } from '../lib/aws-cdk-quizapp-stack';

const app = new cdk.App();
new AwsCdkQuizappStack(app, 'AwsCdkQuizappStack');
