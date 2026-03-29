import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import { CfnOutput, Stack, StackProps, Tags } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { AppConfig } from './app-config';

export interface AlbStackProps extends StackProps {
  appConfig: AppConfig;
  vpc: ec2.Vpc;
  albSecurityGroup: ec2.SecurityGroup;
}

export class AlbStack extends Stack {
  public readonly loadBalancer: elbv2.ApplicationLoadBalancer;
  public readonly listener: elbv2.ApplicationListener;
  public readonly targetGroup: elbv2.ApplicationTargetGroup;

  constructor(scope: Construct, id: string, props: AlbStackProps) {
    super(scope, id, props);

    this.loadBalancer = new elbv2.ApplicationLoadBalancer(this, 'ALB', {
      vpc: props.vpc,
      internetFacing: false,
      securityGroup: props.albSecurityGroup,
    });

    this.listener = this.loadBalancer.addListener('AppListener', {
      port: 80,
      open: props.appConfig.stage === 'dev', // Open to all in dev, restrict in prod
    });

    this.targetGroup = new elbv2.ApplicationTargetGroup(this, 'TargetGroup', {
      vpc: props.vpc,
      port: 8080,
    });

    this.listener.addTargetGroups('ForwardToEcs', {
      targetGroups: [this.targetGroup],
    });
  }
}
