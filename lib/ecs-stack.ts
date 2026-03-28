import * as iam from 'aws-cdk-lib/aws-iam';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as autoscaling from 'aws-cdk-lib/aws-autoscaling';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import { Duration, Stack, StackProps } from 'aws-cdk-lib';
import { Construct } from 'constructs';

export interface EcsStackProps extends StackProps {
  vpc: ec2.Vpc;
  ecsHostSecurityGroup: ec2.SecurityGroup;
  targetGroup: elbv2.ApplicationTargetGroup;
}

export class EcsStack extends Stack {
  public readonly cluster: ecs.Cluster;
  public readonly service: ecs.Ec2Service;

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
      machineImage: ecs.EcsOptimizedImage.amazonLinux2(),
      role: ecsInstanceRole,
      userData: ec2.UserData.forLinux(),
      securityGroup: props.ecsHostSecurityGroup,
      requireImdsv2: true,
    });

    const autoScalingGroup = new autoscaling.AutoScalingGroup(this, 'ASG', {
      vpc: props.vpc,
      vpcSubnets: {
        availabilityZones: props.vpc.availabilityZones,
        subnetType: ec2.SubnetType.PUBLIC,
      },
      launchTemplate,
      desiredCapacity: 2,
      minCapacity: 2,
      maxCapacity: 2,
    });

    const capacityProvider = new ecs.AsgCapacityProvider(this, 'AsgCapacityProvider', {
      autoScalingGroup,
      instanceWarmupPeriod: 300,
    });
    this.cluster.addAsgCapacityProvider(capacityProvider);

    const taskDefinition = new ecs.Ec2TaskDefinition(this, 'TaskDef');

    const appSecrets = secretsmanager.Secret.fromSecretNameV2(this, 'AppSecrets', 'QuizappApiSecrets');

    taskDefinition.addContainer('QuizAppApi', {
      image: ecs.ContainerImage.fromRegistry('ghcr.io/jtaylorsoftware/quizapp-api:2.3.0'),
      memoryReservationMiB: 256,
      portMappings: [{ containerPort: 8080 }],
      logging: ecs.LogDrivers.awsLogs({ streamPrefix: 'quizapp-api' }),
      environment: {
        ALLOWED_ORIGIN: 'https://quiznow.jtaylorsoftware.com',
      },
      secrets: {
        JWT_SECRET: ecs.Secret.fromSecretsManager(appSecrets, 'JWT_SECRET'),
        DB_URL: ecs.Secret.fromSecretsManager(appSecrets, 'DB_URL'),
      },
    });

    this.service = new ecs.Ec2Service(this, 'EC2Service', {
      cluster: this.cluster,
      taskDefinition,
      desiredCount: 2,
      minHealthyPercent: 50,
      maxHealthyPercent: 200,
      placementConstraints: [ecs.PlacementConstraint.distinctInstances()],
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
    props.targetGroup.addTarget(
      this.service.loadBalancerTarget({
        containerName: 'QuizAppApi',
        containerPort: 8080,
      })
    );

    // Configure health checks on the target group
    props.targetGroup.configureHealthCheck({
      path: '/healthcheck',
      interval: Duration.seconds(30),
    });
  }
}
