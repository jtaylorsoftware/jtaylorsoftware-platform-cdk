import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { Stage } from 'aws-cdk-lib';
import { NetworkingStack } from './networking-stack';
import { AlbStack } from './alb-stack';
import { EcsStack } from './ecs-stack';
import { AppConfig } from './app-config';

export interface MyAppStageProps extends cdk.StageProps {
  appConfig: AppConfig;
}

// Define the stage
export class MyAppStage extends Stage {
  constructor(scope: Construct, id: string, props: MyAppStageProps) {
    super(scope, id, props);

    // Networking layer: VPC and security groups
    const networkingStack = new NetworkingStack(this, 'networking', {
      env: props.env,
      appConfig: props.appConfig,
    });

    // ALB layer: Load balancer and listener
    const albStack = new AlbStack(this, 'alb', {
      env: props.env,
      appConfig: props.appConfig,
      vpc: networkingStack.vpc,
      albSecurityGroup: networkingStack.albSecurityGroup,
    });

    // ECS layer: Cluster, task definition, and service
    new EcsStack(this, 'ecs', {
      env: props.env,
      appConfig: props.appConfig,
      vpc: networkingStack.vpc,
      ecsHostSecurityGroup: networkingStack.ecsHostSecurityGroup,
      targetGroup: albStack.targetGroup,
    });

    cdk.Tags.of(this).add('project', 'jtaylorsoftware');
    cdk.Tags.of(this).add('environment', props.appConfig.stage);
  }
}