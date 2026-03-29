import * as ec2 from 'aws-cdk-lib/aws-ec2';
import { Stack, StackProps, Tags } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { AppConfig } from './app-config';

export interface NetworkingStackProps extends StackProps {
  appConfig: AppConfig;
}

export class NetworkingStack extends Stack {
  public readonly vpc: ec2.Vpc;
  public readonly albSecurityGroup: ec2.SecurityGroup;
  public readonly ecsHostSecurityGroup: ec2.SecurityGroup;

  constructor(scope: Construct, id: string, props: NetworkingStackProps) {
    super(scope, id, props);

    const azs = ['us-west-2a', 'us-west-2b'];

    this.vpc = new ec2.Vpc(this, 'VPC', {
      availabilityZones: azs,
      natGateways: 0,
      subnetConfiguration: [
        {
          name: 'Public',
          subnetType: ec2.SubnetType.PUBLIC,
        },
      ],
    });

    this.albSecurityGroup = new ec2.SecurityGroup(this, 'AlbSecurityGroup', {
      vpc: this.vpc,
      description: 'Public access to the application load balancer only',
      allowAllOutbound: true,
      disableInlineRules: true,
    });

    if (props.appConfig.stage === 'prod') {
      // In production, restrict ALB access to only CloudFront IP ranges
      this.albSecurityGroup.addIngressRule(
        ec2.Peer.prefixList('pl-82a045eb'),
        ec2.Port.tcp(80),
        'Allow HTTP from CloudFront only'
      );
    } else {
      // In non-production stages, allow all inbound traffic to the ALB for testing
      this.albSecurityGroup.addIngressRule(
        ec2.Peer.anyIpv4(),
        ec2.Port.tcp(80),
        'Allow HTTP from anywhere in non-prod'
      );
    }

    this.ecsHostSecurityGroup = new ec2.SecurityGroup(this, 'EcsHostSecurityGroup', {
      vpc: this.vpc,
      description: 'ECS container hosts with no direct public ingress',
      allowAllOutbound: true,
      disableInlineRules: true,
    });
    this.ecsHostSecurityGroup.addIngressRule(
      this.albSecurityGroup,
      ec2.Port.tcpRange(32768, 65535),
      'Allow ALB to reach ECS tasks on dynamic host ports'
    );
  }
}
