import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { Stage } from 'aws-cdk-lib';
import { NetworkingStack } from './networking-stack';
import { AlbStack } from './alb-stack';
import { EcsStack } from './ecs-cluster-stack';
import { AppConfig } from './app-config';
import { VpcEndpointStack } from './vpc-endpoint-stack';
import { QuizAppServiceStack } from './quizapp-service-stack';
import { PortfolioServiceStack } from './portfolio-service-stack';

export interface ProdStageProps extends cdk.StageProps {
  appConfig: AppConfig;
}

// Define the stage
export class ProdStage extends Stage {
  constructor(scope: Construct, id: string, props: ProdStageProps) {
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
    const ecsStack = new EcsStack(this, 'ecs', {
      env: props.env,
      appConfig: props.appConfig,
      vpc: networkingStack.vpc,
      ecsHostSecurityGroup: networkingStack.ecsHostSecurityGroup,
      minCapacity: 2,
      maxCapacity: 2
    });

    new QuizAppServiceStack(this, 'quizapp-service', {
      env: props.env,
      appConfig: props.appConfig,
      vpc: networkingStack.vpc,
      cluster: ecsStack.cluster,
      capacityProvider: ecsStack.capacityProvider,
      ecsHostSecurityGroup: networkingStack.ecsHostSecurityGroup,
      quizAppTargetGroup: albStack.quizAppTargetGroup,
      desiredCount: 2,
      minHealthyPercent: 50,
      maxHealthyPercent: 200,
    });

    new PortfolioServiceStack(this, 'portfolio-service', {
      env: props.env,
      appConfig: props.appConfig,
      vpc: networkingStack.vpc,
      cluster: ecsStack.cluster,
      capacityProvider: ecsStack.capacityProvider,
      ecsHostSecurityGroup: networkingStack.ecsHostSecurityGroup,
      portfolioTargetGroup: albStack.portfolioTargetGroup,
      desiredCount: 2,
      minHealthyPercent: 50,
      maxHealthyPercent: 200,
    });

    // Add VPC Origin Endpoint stack for CloudFront integration in production
    // This stack creates a VPC endpoint for the ALB and configures it as a CloudFront origin
    new VpcEndpointStack(this, 'vpc-endpoint', {
      env: props.env,
      appConfig: props.appConfig,
      vpc: networkingStack.vpc,
      loadBalancer: albStack.loadBalancer,
    });

    cdk.Tags.of(this).add('project', 'jtaylorsoftware');
    cdk.Tags.of(this).add('environment', props.appConfig.stage);
  }
}