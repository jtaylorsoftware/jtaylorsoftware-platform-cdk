import { App, Duration, Stack } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import { EcsWebService, EcsWebServiceProps } from '../platform-client/ecs-web-service';
import { EnvName, ENV_NAMES, REGION } from '../platform-client/environments';
import { importPlatform } from '../platform-client/import-platform';
import { GLOBAL_PARAMETERS, publishedParameterNames } from '../platform-client/parameter-names';

/**
 * Builds a dummy app stack on `envName` that uses `importPlatform` and
 * `EcsWebService` the way a real app repo does. `extra` overrides service props.
 */
function appStack(envName: EnvName, extra: Partial<EcsWebServiceProps> = {}) {
  const app = new App();
  const stack = new Stack(app, `TestApp-${envName}`, { env: { account: '111111111111', region: REGION } });
  const platform = importPlatform(stack, envName);
  const service = new EcsWebService(stack, 'Web', {
    platform,
    image: ecs.ContainerImage.fromRegistry('example/app:1.0.0'),
    containerName: 'App',
    containerPort: 8080,
    memoryReservationMiB: 256,
    logStreamPrefix: 'app',
    healthCheckPath: '/healthcheck',
    desiredCount: 2,
    minHealthyPercent: 50,
    maxHealthyPercent: 200,
    hostHeaders: ['app.jtaylorsoftware.com'],
    priority: 200,
    deregistrationDelay: Duration.seconds(30),
    ...extra,
  });
  return { stack, platform, service };
}

/**
 * Default values of the template's SSM-backed CloudFormation parameters, i.e. the
 * names read. AWS public parameters and CDK's own bootstrap version are excluded.
 */
function ssmNamesRead(template: Template): string[] {
  return Object.values(template.toJSON().Parameters ?? {})
    .filter((p: any) => String(p.Type).startsWith('AWS::SSM::Parameter::Value'))
    .map((p: any) => p.Default as string)
    .filter((name) => !name.startsWith('/aws/service/') && !name.startsWith('/cdk-bootstrap/'));
}

// The contract check: the client must never read a name the platform doesn't publish.
describe.each(ENV_NAMES)('importPlatform (%s)', (envName) => {
  const { stack } = appStack(envName);
  const template = Template.fromStack(stack);
  const known = new Set<string>([...publishedParameterNames(envName), ...Object.values(GLOBAL_PARAMETERS)]);

  test('reads only names the platform publishes or the hand-made globals', () => {
    const read = ssmNamesRead(template);
    expect(read.length).toBeGreaterThan(0);
    for (const name of read) {
      expect(known).toContain(name);
    }
  });

  test('reads the hosted zone ID from SSM instead of source', () => {
    expect(ssmNamesRead(template)).toContain(GLOBAL_PARAMETERS.hostedZoneId);
  });
});

// Ingress-specific handles exist only where that ingress mode is used.
describe('importPlatform ingress handles', () => {
  test('prod exposes the VPC origin and CloudFront cert', () => {
    const { platform } = appStack('prod');
    expect(platform.ingress).toBe('cloudfront');
    expect(platform.vpcOrigin).toBeDefined();
    expect(platform.cloudfrontCertificate).toBeDefined();
  });

  test('dev has no CloudFront handles', () => {
    const { platform } = appStack('dev');
    expect(platform.ingress).toBe('direct');
    expect(platform.vpcOrigin).toBeUndefined();
    expect(platform.cloudfrontCertificate).toBeUndefined();
  });
});

// What every app gets from EcsWebService: its own TG and rule, safe deployments,
// and the platform's capacity provider.
describe('EcsWebService', () => {
  const { stack } = appStack('prod');
  const template = Template.fromStack(stack);

  test('adds a host-header rule at the given priority on the shared listener', () => {
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
      Priority: 200,
      ListenerArn: { Ref: Match.stringLikeRegexp('alblistenerarn') },
      Conditions: [{ Field: 'host-header', HostHeaderConfig: { Values: ['app.jtaylorsoftware.com'] } }],
      Actions: [Match.objectLike({ Type: 'forward' })],
    });
  });

  test('owns a target group with the health check and deregistration settings', () => {
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::TargetGroup', {
      Port: 8080,
      Protocol: 'HTTP',
      HealthCheckPath: '/healthcheck',
      HealthCheckIntervalSeconds: 10,
      HealthyThresholdCount: 2,
      TargetGroupAttributes: Match.arrayWith([{ Key: 'deregistration_delay.timeout_seconds', Value: '30' }]),
    });
  });

  test('service rolls back on failure, spreads tasks, and uses the platform capacity provider', () => {
    template.hasResourceProperties('AWS::ECS::Service', {
      DesiredCount: 2,
      DeploymentConfiguration: Match.objectLike({
        MinimumHealthyPercent: 50,
        MaximumPercent: 200,
        DeploymentCircuitBreaker: { Enable: true, Rollback: true },
      }),
      PlacementStrategies: [
        { Field: 'attribute:ecs.availability-zone', Type: 'spread' },
        { Field: 'instanceId', Type: 'spread' },
      ],
      CapacityProviderStrategy: [
        { CapacityProvider: { Ref: Match.stringLikeRegexp('capacityprovidername') }, Weight: 1 },
      ],
    });
  });

  test('never modifies the platform ALB security group', () => {
    template.resourceCountIs('AWS::EC2::SecurityGroupIngress', 0);
    template.resourceCountIs('AWS::EC2::SecurityGroupEgress', 0);
  });
});

// Extension points described in the plan's "Future expansion" section.
describe('EcsWebService extension points', () => {
  test('pathPatterns adds a path condition to the rule', () => {
    const { stack } = appStack('prod', { pathPatterns: ['/admin/*'] });
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
      Conditions: Match.arrayWith([{ Field: 'path-pattern', PathPatternConfig: { Values: ['/admin/*'] } }]),
    });
  });

  test('additionalContainers adds sidecars to the task', () => {
    const { stack } = appStack('prod', {
      additionalContainers: {
        Sidecar: { image: ecs.ContainerImage.fromRegistry('example/sidecar:1'), memoryReservationMiB: 64 },
      },
    });
    Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
      ContainerDefinitions: Match.arrayWith([Match.objectLike({ Name: 'Sidecar' })]),
    });
  });

  test('taskRole can be granted access to app resources', () => {
    const { stack, service } = appStack('prod');
    new sqs.Queue(stack, 'Queue').grantSendMessages(service.taskRole);
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([Match.objectLike({ Action: Match.arrayWith(['sqs:SendMessage']) })]),
      },
    });
  });
});
