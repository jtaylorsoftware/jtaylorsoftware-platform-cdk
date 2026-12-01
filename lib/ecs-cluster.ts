import * as autoscaling from 'aws-cdk-lib/aws-autoscaling';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';
import { PlatformConfig } from './platform-config';

/** Props for {@link EcsCluster}. */
export interface EcsClusterProps {
  /** The platform VPC; hosts go in its public subnets. */
  readonly vpc: ec2.IVpc;
  /** Security group for the hosts, from `PlatformVpc`. */
  readonly ecsHostSecurityGroup: ec2.ISecurityGroup;
  /** Host sizing for this environment. */
  readonly config: PlatformConfig;
}

/**
 * The shared ECS cluster and the EC2 hosts every app's tasks run on.
 *
 * Hosts come from one ASG registered as the cluster's capacity provider. Apps
 * reference the provider by name from SSM; they never touch the ASG.
 */
export class EcsCluster extends Construct {
  /** The shared cluster. */
  public readonly cluster: ecs.Cluster;
  /** The capacity provider services must name in their strategy. */
  public readonly capacityProvider: ecs.AsgCapacityProvider;

  constructor(scope: Construct, id: string, props: EcsClusterProps) {
    super(scope, id);

    this.cluster = new ecs.Cluster(this, 'Cluster', {
      vpc: props.vpc,
    });

    // ECS agent permissions plus SSM Session Manager access for debugging hosts.
    const ecsInstanceRole = new iam.Role(this, 'EcsInstanceRole', {
      assumedBy: new iam.ServicePrincipal('ec2.amazonaws.com'),
    });
    ecsInstanceRole.addManagedPolicy(
      iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AmazonEC2ContainerServiceforEC2Role'),
    );
    ecsInstanceRole.addManagedPolicy(iam.ManagedPolicy.fromAwsManagedPolicyName('AmazonSSMManagedInstanceCore'));

    const launchTemplate = new ec2.LaunchTemplate(this, 'AsgLaunchTemplate', {
      instanceType: new ec2.InstanceType(props.config.instanceType),
      machineImage: ecs.EcsOptimizedImage.amazonLinux2023(),
      role: ecsInstanceRole,
      userData: ec2.UserData.forLinux(),
      securityGroup: props.ecsHostSecurityGroup,
      requireImdsv2: true,
    });

    const vpcSubnets: ec2.SubnetSelection = {
      availabilityZones: props.vpc.availabilityZones,
      subnetType: ec2.SubnetType.PUBLIC,
    };

    const autoScalingGroup = props.config.spot
      ? new autoscaling.AutoScalingGroup(this, 'ASG', {
          vpc: props.vpc,
          vpcSubnets,
          minCapacity: props.config.minCapacity,
          maxCapacity: props.config.maxCapacity,
          // All Spot, cheapest candidate type first.
          mixedInstancesPolicy: {
            instancesDistribution: {
              onDemandBaseCapacity: 0,
              onDemandPercentageAboveBaseCapacity: 0,
              spotAllocationStrategy: autoscaling.SpotAllocationStrategy.LOWEST_PRICE,
            },
            launchTemplate,
            launchTemplateOverrides: props.config.spotInstanceTypes.map((type) => ({
              instanceType: new ec2.InstanceType(type),
            })),
          },
        })
      : new autoscaling.AutoScalingGroup(this, 'ASG', {
          vpc: props.vpc,
          vpcSubnets,
          launchTemplate,
          minCapacity: props.config.minCapacity,
          maxCapacity: props.config.maxCapacity,
        });

    this.capacityProvider = new ecs.AsgCapacityProvider(this, 'AsgCapacityProvider', {
      autoScalingGroup,
      // With scale-in protection on, instances can't terminate while tasks run,
      // which commonly makes stack deletion hang. Dev is destroyed often.
      enableManagedTerminationProtection: false,
    });
    this.cluster.addAsgCapacityProvider(this.capacityProvider);
  }
}
