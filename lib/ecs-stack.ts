import * as iam from 'aws-cdk-lib/aws-iam';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as autoscaling from 'aws-cdk-lib/aws-autoscaling';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import { Duration, Stack, StackProps, Tags } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { AppConfig } from './app-config';
import { IRepository } from 'aws-cdk-lib/aws-ecr';

export interface EcsStackProps extends StackProps {
  appConfig: AppConfig;
  vpc: ec2.Vpc;
  ecsHostSecurityGroup: ec2.SecurityGroup;
  apiTargetGroup: elbv2.ApplicationTargetGroup;
  portfolioTargetGroup: elbv2.ApplicationTargetGroup;
  desiredCount: number;
  minHealthyPercent: number;
  maxHealthyPercent: number;
  portfolioImageRepository: IRepository;
  portfolioImageTag: string;
}

export class EcsStack extends Stack {
  public readonly cluster: ecs.Cluster;
  public readonly service: ecs.Ec2Service;
  private readonly autoScalingGroup: autoscaling.AutoScalingGroup;

  constructor(scope: Construct, id: string, props: EcsStackProps) {
    super(scope, id, props);

    this.cluster = new ecs.Cluster(this, 'Cluster', {
      vpc: props.vpc,
    });

    const ecsInstanceRole = new iam.Role(this, 'EcsInstanceRole', {
      assumedBy: new iam.ServicePrincipal('ec2.amazonaws.com'),
    });

    ecsInstanceRole.addManagedPolicy(
      iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AmazonEC2ContainerServiceforEC2Role')
    );

    ecsInstanceRole.addManagedPolicy(
      iam.ManagedPolicy.fromAwsManagedPolicyName('AmazonSSMManagedInstanceCore')
    );

    const launchTemplate = new ec2.LaunchTemplate(this, 'AsgLaunchTemplate', {
        instanceType: new ec2.InstanceType('t3.small'),
        machineImage: ecs.EcsOptimizedImage.amazonLinux2023(),
        role: ecsInstanceRole,
        userData: ec2.UserData.forLinux(),
        securityGroup: props.ecsHostSecurityGroup,
        requireImdsv2: true,
      });

    if (props.appConfig.stage === 'prod') {
      this.autoScalingGroup = new autoscaling.AutoScalingGroup(this, 'ASG', {
        vpc: props.vpc,
        vpcSubnets: {
          availabilityZones: props.vpc.availabilityZones,
          subnetType: ec2.SubnetType.PUBLIC,
        },
        launchTemplate,
        minCapacity: 2,
        maxCapacity: 2,
      });
    }
    else {
      this.autoScalingGroup = new autoscaling.AutoScalingGroup(this, 'ASG', {
        vpc: props.vpc,
        vpcSubnets: {
          availabilityZones: props.vpc.availabilityZones,
          subnetType: ec2.SubnetType.PUBLIC,
        },
        securityGroup: props.ecsHostSecurityGroup,
        minCapacity: 1,
        maxCapacity: 1,
        mixedInstancesPolicy: {
          instancesDistribution: {
            onDemandBaseCapacity: 0,
            onDemandPercentageAboveBaseCapacity: 0,
            spotAllocationStrategy: autoscaling.SpotAllocationStrategy.LOWEST_PRICE,
          },
          launchTemplate,
          launchTemplateOverrides: [
            { instanceType: new ec2.InstanceType('t3a.micro') },
            { instanceType: new ec2.InstanceType('t3a.small') },
            { instanceType: new ec2.InstanceType('t3.micro') },
            { instanceType: new ec2.InstanceType('t3.small') },
          ],
        },
      });
    }

    const capacityProvider = new ecs.AsgCapacityProvider(this, 'AsgCapacityProvider', {
      autoScalingGroup: this.autoScalingGroup,
      instanceWarmupPeriod: 300,
    });
    this.cluster.addAsgCapacityProvider(capacityProvider);

    const taskRole = new iam.Role(this, 'TaskRole', {
      assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
    });

    taskRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ['s3:GetObject'],
        resources: ['arn:aws:s3:::jtaylorsoftware.com/*'],
      })
    );

    const taskDefinition = new ecs.Ec2TaskDefinition(this, 'TaskDef', {
      taskRole,
    });

    const appSecrets = secretsmanager.Secret.fromSecretNameV2(
      this,
      'AppSecrets',
      props.appConfig.secretName
    );

    taskDefinition.addContainer('QuizAppApi', {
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
        JWT_SECRET: ecs.Secret.fromSecretsManager(appSecrets, 'JWT_SECRET'),
        DB_URL: ecs.Secret.fromSecretsManager(appSecrets, 'DB_URL'),
      },
      healthCheck: {
        command: [ "CMD-SHELL", "wget -qO- http://localhost:8080/healthcheck || exit 1" ],
        interval: Duration.seconds(30),
        retries: 3,
        startPeriod: Duration.seconds(30),
        timeout: Duration.seconds(10),
      },
    });

    taskDefinition.addContainer('Portfolio', {
      image: ecs.ContainerImage.fromEcrRepository(
        props.portfolioImageRepository,
        props.portfolioImageTag
      ),
      memoryReservationMiB: 256,
      portMappings: [{ containerPort: 3000 }],
      logging: ecs.LogDrivers.awsLogs({ streamPrefix: 'portfolio' }),
      healthCheck: {
        command: [ "CMD-SHELL", "curl -f http://localhost:3000/ || exit 1" ],
        interval: Duration.seconds(30),
        retries: 3,
        startPeriod: Duration.seconds(30),
        timeout: Duration.seconds(10),
      },
    });

    this.service = new ecs.Ec2Service(this, 'EC2Service', {
      cluster: this.cluster,
      taskDefinition,
      desiredCount: props.desiredCount,
      minHealthyPercent: props.minHealthyPercent,
      maxHealthyPercent: props.maxHealthyPercent,
      placementStrategies: [
        ecs.PlacementStrategy.spreadAcross('attribute:ecs.availability-zone'),
        ecs.PlacementStrategy.spreadAcrossInstances(),
      ],
      capacityProviderStrategies: [
        {
          capacityProvider: capacityProvider.capacityProviderName,
          weight: 1,
        },
      ],
    });

    // Register ECS service with ALB target group
    props.apiTargetGroup.addTarget(
      this.service.loadBalancerTarget({
        containerName: 'QuizAppApi',
        containerPort: 8080,
      })
    );

    // Configure health checks on the target group
    props.apiTargetGroup.configureHealthCheck({
      path: '/healthcheck',
      interval: Duration.seconds(30),
    });

    // Register the portfolio target group
    props.portfolioTargetGroup.addTarget(
      this.service.loadBalancerTarget({
        containerName: 'Portfolio',
        containerPort: 3000,
      })
    );

    props.portfolioTargetGroup.configureHealthCheck({
      path: '/',
      interval: Duration.seconds(30),
    });
  }
}
