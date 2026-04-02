import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { Stage } from 'aws-cdk-lib';
import { NetworkingStack } from './networking-stack';
import { AlbStack } from './alb-stack';
import { EcsStack } from './ecs-stack';
import { AppConfig } from './app-config';

export interface DevStageProps extends cdk.StageProps {
  appConfig: AppConfig;
}

// Define the stage
export class DevStage extends Stage {
  constructor(scope: Construct, id: string, props: DevStageProps) {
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
      apiTargetGroup: albStack.apiTargetGroup,
      portfolioTargetGroup: albStack.portfolioTargetGroup,
      desiredCount: 1, // Use a single instance in dev for cost savings
      minHealthyPercent: 0, // Allow all tasks to be stopped during deployment
      maxHealthyPercent: 100, // Don't require extra capacity during deployment
      portfolioImageTag: 'latest', // TODO
    });

    cdk.Tags.of(this).add('project', 'jtaylorsoftware');
    cdk.Tags.of(this).add('environment', props.appConfig.stage);
  }
}