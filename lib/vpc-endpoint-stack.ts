import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import { CfnOutput, Stack, StackProps, Tags } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { AppConfig } from './app-config';

export interface VpcEndpointStackProps extends StackProps {
  appConfig: AppConfig;
  vpc: ec2.Vpc;
  loadBalancer: elbv2.ApplicationLoadBalancer;
}

export class VpcEndpointStack extends Stack {
  public readonly vpcOrigin: cloudfront.VpcOrigin;

  constructor(scope: Construct, id: string, props: VpcEndpointStackProps) {
    super(scope, id, props);

    // In production, we expect CloudFront to be the only source of traffic to the ALB
    // The security group rule allowing CloudFront is already set up in the NetworkingStack
    this.vpcOrigin = new cloudfront.VpcOrigin(this, 'CloudFrontVpcOrigin', {
      endpoint: cloudfront.VpcOriginEndpoint.applicationLoadBalancer(props.loadBalancer),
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
