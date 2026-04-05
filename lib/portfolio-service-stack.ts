import * as iam from 'aws-cdk-lib/aws-iam';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import { Duration, Stack, StackProps } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { AppConfig } from './app-config';
import { Repository } from 'aws-cdk-lib/aws-ecr';

export interface PortfolioServiceStackProps extends StackProps {
  appConfig: AppConfig;
  vpc: ec2.Vpc;
  cluster: ecs.Cluster;
  capacityProvider: ecs.AsgCapacityProvider;
  ecsHostSecurityGroup: ec2.SecurityGroup;
  portfolioTargetGroup: elbv2.ApplicationTargetGroup;
  desiredCount: number;
  minHealthyPercent: number;
  maxHealthyPercent: number;
}

export class PortfolioServiceStack extends Stack {
  public readonly service: ecs.Ec2Service;

  constructor(scope: Construct, id: string, props: PortfolioServiceStackProps) {
    super(scope, id, props);

    const portfolioRole = new iam.Role(this, 'PortfolioTaskRole', {
      assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
    });

    portfolioRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ['s3:GetObject'],
        resources: ['arn:aws:s3:::jtaylorsoftware.com/*'],
      })
    );

    const portfolioTask = new ecs.Ec2TaskDefinition(this, 'PortfolioTaskDef', {
      taskRole: portfolioRole,
    });

    const portfolioImageRepository = Repository.fromRepositoryName(this,
      'PortfolioRepo',
      'jtaylorsoftware/jtaylorsoftware.com');

    portfolioTask.addContainer('Portfolio', {
      image: ecs.ContainerImage.fromEcrRepository(
        portfolioImageRepository,
        '1.0.0'
      ),
      memoryReservationMiB: 256,
      portMappings: [{ containerPort: 3000 }],
      logging: ecs.LogDrivers.awsLogs({ streamPrefix: 'portfolio' }),
      healthCheck: {
        command: ["CMD-SHELL", "curl -f http://localhost:3000/ || exit 1"],
        interval: Duration.seconds(30),
        retries: 3,
        startPeriod: Duration.seconds(30),
        timeout: Duration.seconds(10),
      },
    });

    this.service = new ecs.Ec2Service(this, 'EC2Service', {
      cluster: props.cluster,
      taskDefinition: portfolioTask,
      desiredCount: props.desiredCount,
      minHealthyPercent: props.minHealthyPercent,
      maxHealthyPercent: props.maxHealthyPercent,
      placementStrategies: [
        ecs.PlacementStrategy.spreadAcross('attribute:ecs.availability-zone'),
        ecs.PlacementStrategy.spreadAcrossInstances(),
      ],
      capacityProviderStrategies: [
        {
          capacityProvider: props.capacityProvider.capacityProviderName,
          weight: 1,
        },
      ],
    });

    props.portfolioTargetGroup.addTarget(
      this.service.loadBalancerTarget({
        containerName: 'Portfolio',
        containerPort: 3000,
      })
    );

    // Portfolio has no dedicated healthcheck endpoint currently
    props.portfolioTargetGroup.configureHealthCheck({
      path: '/',
      interval: Duration.seconds(30),
    });
  }
}
