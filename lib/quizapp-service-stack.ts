import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import { Duration, Stack, StackProps } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { AppConfig } from './app-config';

export interface QuizAppServiceStackProps extends StackProps {
  appConfig: AppConfig;
  vpc: ec2.Vpc;
  cluster: ecs.Cluster;
  capacityProvider: ecs.AsgCapacityProvider;
  ecsHostSecurityGroup: ec2.SecurityGroup;
  quizAppTargetGroup: elbv2.ApplicationTargetGroup;
  desiredCount: number;
  minHealthyPercent: number;
  maxHealthyPercent: number;
}

export class QuizAppServiceStack extends Stack {
  public readonly service: ecs.Ec2Service;

  constructor(scope: Construct, id: string, props: QuizAppServiceStackProps) {
    super(scope, id, props);

    const quizAppSecrets = secretsmanager.Secret.fromSecretNameV2(
      this,
      'AppSecrets',
      props.appConfig.secretName
    );

    const quizAppTask = new ecs.Ec2TaskDefinition(this, 'QuizAppTaskDef', {});

    quizAppTask.addContainer('QuizAppApi', {
      image: ecs.ContainerImage.fromRegistry(
        `ghcr.io/jtaylorsoftware/quizapp-api:${props.appConfig.imageTag}`
      ),
      memoryReservationMiB: 256,
      portMappings: [{ containerPort: 8080 }],
      logging: ecs.LogDrivers.awsLogs({ streamPrefix: 'quizapp-api' }),
      environment: {
        ALLOWED_ORIGIN: props.appConfig.allowedOrigin,
      },
      secrets: {
        JWT_SECRET: ecs.Secret.fromSecretsManager(quizAppSecrets, 'JWT_SECRET'),
        DB_URL: ecs.Secret.fromSecretsManager(quizAppSecrets, 'DB_URL'),
      },
      healthCheck: {
        command: ["CMD-SHELL", "wget -qO- http://localhost:8080/healthcheck || exit 1"],
        interval: Duration.seconds(30),
        retries: 3,
        startPeriod: Duration.seconds(30),
        timeout: Duration.seconds(10),
      },
    });

    this.service = new ecs.Ec2Service(this, 'EC2Service', {
      circuitBreaker: { rollback: true },
      cluster: props.cluster,
      taskDefinition: quizAppTask,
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

    props.quizAppTargetGroup.addTarget(
      this.service.loadBalancerTarget({
        containerName: 'QuizAppApi',
        containerPort: 8080,
      })
    );

    // quizapp-api has a dedicated healthcheck endpoint
    props.quizAppTargetGroup.configureHealthCheck({
      path: '/healthcheck',
      interval: Duration.seconds(10),
      healthyThresholdCount: 2
    });
  }
}
