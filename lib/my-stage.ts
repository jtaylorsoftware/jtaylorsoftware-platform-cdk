import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { Stage } from 'aws-cdk-lib';
import { NetworkingStack } from './networking-stack';
import { AlbStack } from './alb-stack';
import { EcsStack } from './ecs-stack';

// Define the stage
export class MyAppStage extends Stage {
  constructor(scope: Construct, id: string, props?: cdk.StageProps) {
    super(scope, id, props);

    // Networking layer: VPC and security groups
    const networkingStack = new NetworkingStack(this, 'Networking', props);

    // ALB layer: Load balancer and listener
    const albStack = new AlbStack(this, 'Alb', {
      vpc: networkingStack.vpc,
      albSecurityGroup: networkingStack.albSecurityGroup,
    });

    // ECS layer: Cluster, task definition, and service
    new EcsStack(this, 'Ecs', {
      vpc: networkingStack.vpc,
      ecsHostSecurityGroup: networkingStack.ecsHostSecurityGroup,
      targetGroup: albStack.targetGroup,
    });

    cdk.Tags.of(this).add('Project', 'QuizApp');
    cdk.Tags.of(this).add('Service', 'API');
  }
}