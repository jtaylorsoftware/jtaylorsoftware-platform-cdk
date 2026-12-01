import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import { Construct } from 'constructs';
import { AVAILABILITY_ZONES, Ingress } from '../platform-client/environments';
import { GLOBAL_PARAMETERS } from '../platform-client/parameter-names';

/** AWS-managed prefix list of CloudFront's origin-facing IPs in us-west-2. */
export const CLOUDFRONT_ORIGIN_FACING_PREFIX_LIST = 'pl-82a045eb';

/** Props for {@link PlatformVpc}. */
export interface PlatformVpcProps {
  /** Decides who the ALB security group admits. */
  readonly ingress: Ingress;
}

/**
 * The shared VPC and the two security groups every app relies on.
 *
 * - The ALB security group decides who can reach the shared ALB: only
 *   CloudFront (`cloudfront` ingress) or only the dev allowlist (`direct`).
 * - The ECS host security group lets the ALB reach containers on their dynamic
 *   host ports (bridge networking), and nothing else.
 */
export class PlatformVpc extends Construct {
  /** Two AZs, public subnets only, no NAT gateways. */
  public readonly vpc: ec2.Vpc;
  /** Attached to the shared ALB. */
  public readonly albSecurityGroup: ec2.SecurityGroup;
  /** Attached to the ECS container hosts. */
  public readonly ecsHostSecurityGroup: ec2.SecurityGroup;

  constructor(scope: Construct, id: string, props: PlatformVpcProps) {
    super(scope, id);

    // Public subnets only: hosts pull images and reach AWS APIs over their own
    // public IPs, which avoids paying for NAT gateways.
    this.vpc = new ec2.Vpc(this, 'VPC', {
      availabilityZones: AVAILABILITY_ZONES,
      natGateways: 0,
      subnetConfiguration: [
        {
          name: 'Public',
          subnetType: ec2.SubnetType.PUBLIC,
        },
      ],
    });

    // disableInlineRules keeps each ingress rule a separate resource, so rule
    // changes don't replace the security group.
    this.albSecurityGroup = new ec2.SecurityGroup(this, 'AlbSecurityGroup', {
      vpc: this.vpc,
      description: 'Public access to the application load balancer only',
      allowAllOutbound: true,
      disableInlineRules: true,
    });

    if (props.ingress === 'cloudfront') {
      // The ALB is internal; only CloudFront's VPC origin may reach it.
      this.albSecurityGroup.addIngressRule(
        ec2.Peer.prefixList(CLOUDFRONT_ORIGIN_FACING_PREFIX_LIST),
        ec2.Port.tcp(80),
        'Allow HTTP from CloudFront only',
      );
    } else {
      // The ALB is internet-facing; only the hand-made allowlist may reach it.
      // The prefix list ID comes from SSM so personal IPs never land in source,
      // and editing the list takes effect without a redeploy.
      const allowlist = ec2.Peer.prefixList(
        ssm.StringParameter.valueForStringParameter(this, GLOBAL_PARAMETERS.devAllowedPrefixListId),
      );
      this.albSecurityGroup.addIngressRule(allowlist, ec2.Port.tcp(443), 'Allow HTTPS from the dev allowlist');
      this.albSecurityGroup.addIngressRule(
        allowlist,
        ec2.Port.tcp(80),
        'Allow HTTP from the dev allowlist (redirected to HTTPS)',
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
      'Allow ALB to reach ECS tasks on dynamic host ports',
    );
  }
}
