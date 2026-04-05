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
  public readonly quizAppTargetGroup: elbv2.ApplicationTargetGroup;
  public readonly portfolioTargetGroup: elbv2.ApplicationTargetGroup;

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

    this.quizAppTargetGroup = new elbv2.ApplicationTargetGroup(this, 'QuizAppTargetGroup', {
      vpc: props.vpc,
      port: 8080,
    });

    this.portfolioTargetGroup = new elbv2.ApplicationTargetGroup(this, 'PortfolioTargetGroup', {
      vpc: props.vpc,
      port: 3000,
      protocol: elbv2.ApplicationProtocol.HTTP,
    });

    // Default action for unmatched hosts
    this.listener.addAction('Default404', {
      action: elbv2.ListenerAction.fixedResponse(404, {
        contentType: 'text/plain',
        messageBody: 'Host not configured',
      }),
    });

    // quiznow.jtaylorsoftware.com -> QuizAppApi TG
    this.listener.addTargetGroups('QuizAppHostRule', {
      priority: 10,
      conditions: [
        elbv2.ListenerCondition.hostHeaders(['quiznow.jtaylorsoftware.com']),
      ],
      targetGroups: [this.quizAppTargetGroup],
    });

    // jtaylorsoftware.com (+ www) -> Portfolio TG
    this.listener.addTargetGroups('PortfolioHostRule', {
      priority: 20,
      conditions: [
        elbv2.ListenerCondition.hostHeaders(['jtaylorsoftware.com']),
      ],
      targetGroups: [this.portfolioTargetGroup],
    });
  }
}
