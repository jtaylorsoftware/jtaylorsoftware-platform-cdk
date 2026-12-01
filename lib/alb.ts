import { CfnOutput } from 'aws-cdk-lib';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import { Construct } from 'constructs';
import { Ingress, ROOT_DOMAIN } from '../platform-client/environments';

/** Props for {@link PlatformAlb}. */
export interface PlatformAlbProps {
  /** The platform VPC. */
  readonly vpc: ec2.IVpc;
  /** Security group from `PlatformVpc`; its rules decide who can reach the ALB. */
  readonly albSecurityGroup: ec2.ISecurityGroup;
  /** Decides internal vs internet-facing, the listener protocol, and the VPC origin. */
  readonly ingress: Ingress;
}

/**
 * The shared application load balancer and the listener every app attaches its
 * host-header rules to.
 *
 * The ALB has no target groups or rules of its own. Unmatched hosts get a 404.
 * Apps add their own target group and rule from their own stacks (see
 * `platform-client/ecs-web-service.ts`), so the platform never changes when an
 * app is added.
 *
 * - `cloudfront` ingress: internal ALB with an HTTP :80 listener, fronted by a
 *   CloudFront VPC origin that each app's distribution uses.
 * - `direct` ingress: internet-facing ALB with an HTTPS :443 listener and :80
 *   redirecting to :443. Its wildcard cert is created with the stack, not kept
 *   by hand: ACM only renews certificates that are in use, and a long-lived
 *   cert would sit unused (and expire) while dev is torn down.
 */
export class PlatformAlb extends Construct {
  /** The shared load balancer. */
  public readonly loadBalancer: elbv2.ApplicationLoadBalancer;
  /** The listener apps attach rules to: :80 behind CloudFront, :443 for `direct`. */
  public readonly listener: elbv2.ApplicationListener;
  /** CloudFront VPC origin for the internal ALB. Only with `cloudfront` ingress. */
  public readonly vpcOrigin?: cloudfront.VpcOrigin;
  /** Wildcard cert for the HTTPS listener, created and deleted with the stack. Only with `direct` ingress. */
  public readonly certificate?: acm.Certificate;

  constructor(scope: Construct, id: string, props: PlatformAlbProps) {
    super(scope, id);

    const direct = props.ingress === 'direct';

    this.loadBalancer = new elbv2.ApplicationLoadBalancer(this, 'ALB', {
      vpc: props.vpc,
      internetFacing: direct,
      securityGroup: props.albSecurityGroup,
    });

    const hostNotConfigured = elbv2.ListenerAction.fixedResponse(404, {
      contentType: 'text/plain',
      messageBody: 'Host not configured',
    });

    // `open: false` everywhere: ingress is controlled only by the explicit rules
    // on the ALB security group, never by CDK's default 0.0.0.0/0 rule.
    if (direct) {
      // DNS validation without a hosted zone, on purpose: CloudFormation then
      // never creates or deletes the validation CNAME. That record is shared with
      // the us-east-1 CloudFront cert (ACM uses one record per domain per account,
      // across regions), so it must outlive this stack. It already exists in
      // Route53, so ACM issues this cert within minutes.
      this.certificate = new acm.Certificate(this, 'Certificate', {
        domainName: `*.${ROOT_DOMAIN}`,
        subjectAlternativeNames: [ROOT_DOMAIN],
        validation: acm.CertificateValidation.fromDns(),
      });

      this.listener = this.loadBalancer.addListener('AppListener', {
        port: 443,
        protocol: elbv2.ApplicationProtocol.HTTPS,
        certificates: [this.certificate],
        open: false,
        defaultAction: hostNotConfigured,
      });
      this.loadBalancer.addListener('HttpRedirectListener', {
        port: 80,
        protocol: elbv2.ApplicationProtocol.HTTP,
        open: false,
        defaultAction: elbv2.ListenerAction.redirect({ protocol: 'HTTPS', port: '443', permanent: true }),
      });
    } else {
      this.listener = this.loadBalancer.addListener('AppListener', {
        port: 80,
        protocol: elbv2.ApplicationProtocol.HTTP,
        open: false,
        defaultAction: hostNotConfigured,
      });

      // CloudFront reaches the internal ALB through this VPC origin. Each app's
      // distribution uses it, so it must outlive them: destroy apps first.
      this.vpcOrigin = new cloudfront.VpcOrigin(this, 'CloudFrontVpcOrigin', {
        endpoint: cloudfront.VpcOriginEndpoint.applicationLoadBalancer(this.loadBalancer),
        protocolPolicy: cloudfront.OriginProtocolPolicy.HTTP_ONLY,
        httpPort: 80,
      });

      new CfnOutput(this, 'CloudFrontVpcOriginId', {
        value: this.vpcOrigin.vpcOriginId,
        description: 'Use this VPC Origin ID in your existing CloudFront distribution origin settings.',
      });

      new CfnOutput(this, 'CloudFrontVpcOriginArn', {
        value: this.vpcOrigin.vpcOriginArn,
        description: 'CloudFront VPC Origin ARN associated with the private ALB endpoint.',
      });
    }
  }
}
