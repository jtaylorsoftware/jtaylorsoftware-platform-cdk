import { Stack, Validations } from 'aws-cdk-lib';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as route53 from 'aws-cdk-lib/aws-route53';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import { Construct } from 'constructs';
import { AVAILABILITY_ZONES, EnvName, ENVIRONMENTS, Ingress, ROOT_DOMAIN } from './environments';
import {
  CloudFrontPlatformParameterKey,
  GLOBAL_PARAMETERS,
  PlatformParameterKey,
  platformParameterName,
} from './parameter-names';

/** Handles to the shared platform resources for one environment. */
export interface PlatformHandles {
  /** The environment these handles belong to. */
  readonly env: EnvName;
  /** How viewers reach this environment's ALB; apps branch on it. */
  readonly ingress: Ingress;
  /** The platform VPC. Only its ID is real; enough for target groups. */
  readonly vpc: ec2.IVpc;
  /** The shared ECS cluster. */
  readonly cluster: ecs.ICluster;
  /** Name of the cluster's ASG capacity provider; services must use it explicitly. */
  readonly capacityProviderName: string;
  /** The listener apps attach rules to: :80 behind CloudFront, :443 for `direct`. */
  readonly listener: elbv2.IApplicationListener;
  /** The shared ALB, e.g. as a Route53 alias target in `direct` environments. */
  readonly loadBalancer: elbv2.IApplicationLoadBalancer;
  /** Hosted zone for `jtaylorsoftware.com`. */
  readonly hostedZone: route53.IHostedZone;
  /** CloudFront VPC origin for the internal ALB. Only in `cloudfront` environments. */
  readonly vpcOrigin?: cloudfront.IVpcOrigin;
  /** The us-east-1 wildcard cert for distributions. Only in `cloudfront` environments. */
  readonly cloudfrontCertificate?: acm.ICertificate;
}

/**
 * Imports the platform for `env` into `scope`: turns the platform's SSM
 * parameters into CDK handles an app stack can use directly (VPC, cluster,
 * listener, load balancer, hosted zone, and the CloudFront VPC origin and cert
 * where the environment uses CloudFront).
 *
 * Every value is read at deploy time with `valueForStringParameter`, so synth
 * needs no AWS credentials and every deploy picks up the platform's current
 * values. Nothing is looked up at synth time or cached in `cdk.context.json`.
 *
 * @param scope the app stack (or a construct in it)
 * @param env which platform environment to attach to
 * @param id construct ID for the container node holding the imports
 */
export function importPlatform(scope: Construct, env: EnvName, id = 'Platform'): PlatformHandles {
  const node = new Construct(scope, id);

  // Every platform parameter becomes a CloudFormation parameter, but each app
  // references only some of them; unused ones are expected, not a mistake.
  Validations.of(Stack.of(scope)).acknowledge({
    id: 'CloudFormation-Validate::W2001',
    reason: 'importPlatform reads every platform SSM parameter; apps use only some of them',
  });
  const ingress = ENVIRONMENTS[env].ingress;
  const param = (name: string) => ssm.StringParameter.valueForStringParameter(node, name);
  const platformParam = (key: PlatformParameterKey | CloudFrontPlatformParameterKey) =>
    param(platformParameterName(env, key));

  const vpc = ec2.Vpc.fromVpcAttributes(node, 'Vpc', {
    vpcId: platformParam('vpcId'),
    availabilityZones: AVAILABILITY_ZONES,
  });

  const cluster = ecs.Cluster.fromClusterAttributes(node, 'Cluster', {
    clusterName: platformParam('clusterName'),
    vpc,
  });

  // Immutable import: apps must never add rules to the platform's ALB security group.
  const albSecurityGroup = ec2.SecurityGroup.fromSecurityGroupId(
    node,
    'AlbSecurityGroup',
    platformParam('albSecurityGroupId'),
    { mutable: false },
  );

  const listener = elbv2.ApplicationListener.fromApplicationListenerAttributes(node, 'Listener', {
    listenerArn: platformParam('albListenerArn'),
    securityGroup: albSecurityGroup,
  });

  const loadBalancer = elbv2.ApplicationLoadBalancer.fromApplicationLoadBalancerAttributes(
    node,
    'LoadBalancer',
    {
      loadBalancerArn: platformParam('albArn'),
      securityGroupId: platformParam('albSecurityGroupId'),
      loadBalancerDnsName: platformParam('albDnsName'),
      loadBalancerCanonicalHostedZoneId: platformParam('albCanonicalHostedZoneId'),
      vpc,
    },
  );

  // The zone ID comes from SSM, not source: it's account-specific and this code
  // is copied into public app repos.
  const hostedZone = route53.HostedZone.fromHostedZoneAttributes(node, 'HostedZone', {
    hostedZoneId: param(GLOBAL_PARAMETERS.hostedZoneId),
    zoneName: ROOT_DOMAIN,
  });

  let vpcOrigin: cloudfront.IVpcOrigin | undefined;
  let cloudfrontCertificate: acm.ICertificate | undefined;
  if (ingress === 'cloudfront') {
    vpcOrigin = cloudfront.VpcOrigin.fromVpcOriginAttributes(node, 'VpcOrigin', {
      vpcOriginId: platformParam('vpcOriginId'),
      vpcOriginArn: platformParam('vpcOriginArn'),
    });
    // A token ARN skips CDK's synth-time "cert must be in us-east-1" check; the
    // parameter holds the us-east-1 cert, so the check would pass anyway.
    cloudfrontCertificate = acm.Certificate.fromCertificateArn(
      node,
      'CloudFrontCertificate',
      param(GLOBAL_PARAMETERS.cloudfrontCertificateArn),
    );
  }

  return {
    env,
    ingress,
    vpc,
    cluster,
    capacityProviderName: platformParam('capacityProviderName'),
    listener,
    loadBalancer,
    hostedZone,
    vpcOrigin,
    cloudfrontCertificate,
  };
}
