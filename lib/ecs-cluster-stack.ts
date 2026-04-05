import * as iam from 'aws-cdk-lib/aws-iam';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as autoscaling from 'aws-cdk-lib/aws-autoscaling';
import { Stack, StackProps } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { AppConfig } from './app-config';

export interface EcsStackProps extends StackProps {
  appConfig: AppConfig;
  vpc: ec2.Vpc;
  ecsHostSecurityGroup: ec2.SecurityGroup;
  minCapacity: number;
  maxCapacity: number;
}

export class EcsStack extends Stack {
  public readonly cluster: ecs.Cluster;
  public readonly capacityProvider: ecs.AsgCapacityProvider;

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

    let autoScalingGroup: autoscaling.AutoScalingGroup;
    if (props.appConfig.stage === 'prod') {
      autoScalingGroup = new autoscaling.AutoScalingGroup(this, 'ASG', {
        vpc: props.vpc,
        vpcSubnets: {
          availabilityZones: props.vpc.availabilityZones,
          subnetType: ec2.SubnetType.PUBLIC,
        },
        launchTemplate,
        minCapacity: props.minCapacity,
        maxCapacity: props.maxCapacity,
      });
    }
    else {
      autoScalingGroup = new autoscaling.AutoScalingGroup(this, 'ASG', {
        vpc: props.vpc,
        vpcSubnets: {
          availabilityZones: props.vpc.availabilityZones,
          subnetType: ec2.SubnetType.PUBLIC,
        },
        securityGroup: props.ecsHostSecurityGroup,
        minCapacity: props.minCapacity,
        maxCapacity: props.maxCapacity,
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

    this.capacityProvider = new ecs.AsgCapacityProvider(this, 'AsgCapacityProvider', {
      autoScalingGroup: autoScalingGroup,
    });
    this.cluster.addAsgCapacityProvider(this.capacityProvider);
  }
}
