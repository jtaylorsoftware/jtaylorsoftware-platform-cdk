/// <reference types="jest" />
import * as cdk from 'aws-cdk-lib';
import { Template, Match, Capture } from 'aws-cdk-lib/assertions';
import { APP_CONFIGS } from '../lib/app-config';
import { NetworkingStack } from '../lib/networking-stack';
import { AlbStack } from '../lib/alb-stack';
import { EcsStack } from '../lib/ecs-stack';
import { Repository } from 'aws-cdk-lib/aws-ecr';

const appConfig = APP_CONFIGS.prod;

describe('NetworkingStack', () => {
  const app = new cdk.App();
  const stack = new NetworkingStack(app, 'TestNetworking', { appConfig });
  const template = Template.fromStack(stack);

  test('creates a VPC', () => {
    template.resourceCountIs('AWS::EC2::VPC', 1);
  });

  test('creates 2 security groups', () => {
    template.resourceCountIs('AWS::EC2::SecurityGroup', 2);
  });

  test('ALB security group allows HTTP from CloudFront prefix list', () => {
    template.hasResourceProperties('AWS::EC2::SecurityGroupIngress', {
      FromPort: 80,
      ToPort: 80,
      IpProtocol: 'tcp',
      SourcePrefixListId: 'pl-82a045eb',
    });
  });

  test('ECS host security group allows ALB on dynamic host ports', () => {
    template.hasResourceProperties('AWS::EC2::SecurityGroupIngress', {
      FromPort: 32768,
      ToPort: 65535,
      IpProtocol: 'tcp',
    });
  });
});

describe('AlbStack', () => {
  const app = new cdk.App();
  const networking = new NetworkingStack(app, 'TestNetworking', { appConfig });
  const stack = new AlbStack(app, 'TestAlb', {
    appConfig,
    vpc: networking.vpc,
    albSecurityGroup: networking.albSecurityGroup,
  });
  const template = Template.fromStack(stack);

  test('creates an internal ALB', () => {
    template.resourceCountIs('AWS::ElasticLoadBalancingV2::LoadBalancer', 1);
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::LoadBalancer', {
      Scheme: 'internal',
    });
  });

  test('creates a listener on port 80', () => {
    template.resourceCountIs('AWS::ElasticLoadBalancingV2::Listener', 1);
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      Port: 80,
    });
  });

  test('creates a target group on port 8080', () => {
    template.resourceCountIs('AWS::ElasticLoadBalancingV2::TargetGroup', 2);
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::TargetGroup', {
      Port: 8080,
      Protocol: 'HTTP',
    });
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::TargetGroup', {
      Port: 3000,
      Protocol: 'HTTP',
    });
  });
});

describe('EcsStack', () => {
  const app = new cdk.App();
  const networking = new NetworkingStack(app, 'TestNetworking', { appConfig });
  const albStack = new AlbStack(app, 'TestAlb', {
    appConfig,
    vpc: networking.vpc,
    albSecurityGroup: networking.albSecurityGroup,
  });
  const portfolioImageRepository = Repository.fromRepositoryName(networking,
    'TestRepo',
    'test/repo:1.1.1');
  const stack = new EcsStack(app, 'TestEcs', {
    appConfig,
    vpc: networking.vpc,
    ecsHostSecurityGroup: networking.ecsHostSecurityGroup,
    apiTargetGroup: albStack.apiTargetGroup,
    portfolioTargetGroup: albStack.portfolioTargetGroup,
    desiredCount: 2,
    minHealthyPercent: 100,
    maxHealthyPercent: 200,
    portfolioImageRepository,
    portfolioImageTag: 'latest',
  });
  const template = Template.fromStack(stack);

  test('creates an ECS cluster', () => {
    template.resourceCountIs('AWS::ECS::Cluster', 1);
  });

  test('creates ASG with 2 fixed instances', () => {
    template.resourceCountIs('AWS::AutoScaling::AutoScalingGroup', 1);
    template.hasResourceProperties('AWS::AutoScaling::AutoScalingGroup', {
      MinSize: '2',
      MaxSize: '2',
    });
  });

  test('creates ECS service with safe rolling deployment settings', () => {
    template.resourceCountIs('AWS::ECS::Service', 1);
    template.hasResourceProperties('AWS::ECS::Service', {
      DesiredCount: 2,
      DeploymentConfiguration: {
        MinimumHealthyPercent: 100,
        MaximumPercent: 200,
      },
      PlacementStrategies: [
        {
          Field: "attribute:ecs.availability-zone",
          Type: "spread"
        },
        {
          Field: "instanceId",
          Type: "spread"
        }
      ],
    });
  });

  test('creates task definition with quizapp-api container image', () => {
    const imageCapture = new Capture();
    template.hasResourceProperties('AWS::ECS::TaskDefinition', {
      ContainerDefinitions: Match.arrayWith([
        Match.objectLike({
          Image: `ghcr.io/jtaylorsoftware/quizapp-api:${appConfig.imageTag}`,
          MemoryReservation: 256,
          PortMappings: Match.arrayWith([
            Match.objectLike({ ContainerPort: 8080, Protocol: 'tcp' }),
          ]),
          HealthCheck: Match.objectLike({
            Command: Match.arrayWith([
              'CMD-SHELL',
              Match.stringLikeRegexp('healthcheck'),
            ]),
            Interval: 30,
            Retries: 3,
            StartPeriod: 30,
            Timeout: 10,
          }),
        }),
        Match.objectLike({
          // ECR image from fromEcrRepository is tokenized; don't assert exact string here
          Image: imageCapture,
          MemoryReservation: 256,
          PortMappings: Match.arrayWith([
            Match.objectLike({ ContainerPort: 3000, Protocol: 'tcp' }),
          ]),
          HealthCheck: Match.objectLike({
            Command: Match.arrayWith([
              'CMD-SHELL',
              Match.stringLikeRegexp('curl -f'),
            ]),
            Interval: 30,
            Retries: 3,
            StartPeriod: 30,
            Timeout: 10,
          }),
        }),
      ]),
    });
    expect(JSON.stringify(imageCapture.asObject())).toContain('test/repo:1.1.1');
  });
});
