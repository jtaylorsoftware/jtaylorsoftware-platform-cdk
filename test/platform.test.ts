import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { CiAccessStack } from '../lib/ci-access-stack';
import { PLATFORM_CONFIG } from '../lib/platform-config';
import { PlatformStack } from '../lib/platform-stack';
import { EnvName, ENV_NAMES, REGION } from '../platform-client/environments';
import { publishedParameterNames } from '../platform-client/parameter-names';

const testEnv = { account: '111111111111', region: REGION };

/** Synthesizes one environment's platform stack. */
function platformTemplate(envName: EnvName): Template {
  const app = new App();
  const stack = new PlatformStack(app, `TestPlatform-${envName}`, {
    env: testEnv,
    envName,
    config: PLATFORM_CONFIG[envName],
  });
  return Template.fromStack(stack);
}

// Guards what every environment must provide to apps, and what it must never contain.
describe.each(ENV_NAMES)('PlatformStack (%s): shared behavior', (envName) => {
  const template = platformTemplate(envName);

  test('has no target groups or listener rules; apps own those', () => {
    template.resourceCountIs('AWS::ElasticLoadBalancingV2::TargetGroup', 0);
    template.resourceCountIs('AWS::ElasticLoadBalancingV2::ListenerRule', 0);
  });

  test('app listener returns 404 for unconfigured hosts', () => {
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      DefaultActions: [
        Match.objectLike({
          Type: 'fixed-response',
          FixedResponseConfig: Match.objectLike({ StatusCode: '404', MessageBody: 'Host not configured' }),
        }),
      ],
    });
  });

  test('publishes exactly the per-env names in the contract', () => {
    const names = publishedParameterNames(envName);
    template.resourceCountIs('AWS::SSM::Parameter', names.length);
    for (const name of names) {
      template.hasResourceProperties('AWS::SSM::Parameter', { Name: name });
    }
  });

  test('ECS hosts accept only the ALB, on dynamic host ports', () => {
    template.hasResourceProperties('AWS::EC2::SecurityGroupIngress', {
      FromPort: 32768,
      ToPort: 65535,
      IpProtocol: 'tcp',
      SourceSecurityGroupId: Match.anyValue(),
    });
  });

  test('no ingress rule is open to the whole internet', () => {
    for (const rule of Object.values(template.findResources('AWS::EC2::SecurityGroupIngress'))) {
      expect(rule.Properties.CidrIp).toBeUndefined();
      expect(rule.Properties.CidrIpv6).toBeUndefined();
    }
  });

  test('launch template keeps t3.small on ECS-optimized AL2023 with IMDSv2', () => {
    template.hasResourceProperties('AWS::EC2::LaunchTemplate', {
      LaunchTemplateData: Match.objectLike({
        InstanceType: 't3.small',
        ImageId: { Ref: Match.stringLikeRegexp('SsmParameterValueawsserviceecsoptimizedamiamazonlinux2023') },
        MetadataOptions: Match.objectLike({ HttpTokens: 'required' }),
      }),
    });
  });

  test('ASG keeps 2 fixed hosts', () => {
    template.hasResourceProperties('AWS::AutoScaling::AutoScalingGroup', { MinSize: '2', MaxSize: '2' });
  });

  test('capacity provider has managed termination protection off so destroy cannot hang', () => {
    template.hasResourceProperties('AWS::ECS::CapacityProvider', {
      AutoScalingGroupProvider: Match.objectLike({ ManagedTerminationProtection: 'DISABLED' }),
    });
  });
});

// Prod sits behind CloudFront: internal ALB, VPC origin, CloudFront-only ingress.
describe('PlatformStack (prod): cloudfront ingress', () => {
  const template = platformTemplate('prod');

  test('ALB is internal with a single HTTP :80 listener', () => {
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::LoadBalancer', { Scheme: 'internal' });
    template.resourceCountIs('AWS::ElasticLoadBalancingV2::Listener', 1);
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', { Port: 80, Protocol: 'HTTP' });
  });

  test('creates no certificate of its own; CloudFront uses the us-east-1 cert', () => {
    template.resourceCountIs('AWS::CertificateManager::Certificate', 0);
  });

  test('creates the CloudFront VPC origin for the ALB', () => {
    template.resourceCountIs('AWS::CloudFront::VpcOrigin', 1);
    template.hasResourceProperties('AWS::CloudFront::VpcOrigin', {
      VpcOriginEndpointConfig: Match.objectLike({ HTTPPort: 80, OriginProtocolPolicy: 'http-only' }),
    });
  });

  test('ALB security group admits only CloudFront on :80', () => {
    template.hasResourceProperties('AWS::EC2::SecurityGroupIngress', {
      FromPort: 80,
      ToPort: 80,
      SourcePrefixListId: 'pl-82a045eb',
    });
    // The CloudFront rule plus the ALB-to-hosts rule, nothing else.
    template.resourceCountIs('AWS::EC2::SecurityGroupIngress', 2);
  });

  test('hosts run on-demand', () => {
    template.hasResourceProperties('AWS::AutoScaling::AutoScalingGroup', {
      MixedInstancesPolicy: Match.absent(),
    });
  });
});

// Dev is reached directly: internet-facing HTTPS ALB, allowlist-only ingress, no CloudFront.
describe('PlatformStack (dev): direct ingress', () => {
  const template = platformTemplate('dev');

  test('ALB is internet-facing', () => {
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::LoadBalancer', { Scheme: 'internet-facing' });
  });

  test('HTTPS :443 listener uses the wildcard cert created with the stack', () => {
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      Port: 443,
      Protocol: 'HTTPS',
      Certificates: [{ CertificateArn: { Ref: Match.stringLikeRegexp('Certificate') } }],
    });
  });

  test('cert is DNS-validated without managing the shared validation record', () => {
    template.hasResourceProperties('AWS::CertificateManager::Certificate', {
      DomainName: '*.jtaylorsoftware.com',
      SubjectAlternativeNames: ['jtaylorsoftware.com'],
      ValidationMethod: 'DNS',
      // A hosted zone here would make CloudFormation own (and on destroy, delete)
      // the CNAME that the prod CloudFront cert also relies on.
      DomainValidationOptions: Match.absent(),
    });
  });

  test('HTTP :80 redirects to HTTPS', () => {
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      Port: 80,
      DefaultActions: [
        Match.objectLike({ Type: 'redirect', RedirectConfig: Match.objectLike({ Protocol: 'HTTPS', Port: '443' }) }),
      ],
    });
  });

  test('has no CloudFront VPC origin', () => {
    template.resourceCountIs('AWS::CloudFront::VpcOrigin', 0);
  });

  test('ALB security group admits only the allowlist prefix list, on :443 and :80', () => {
    const allowlist = { Ref: Match.stringLikeRegexp('devallowedprefixlistid') };
    for (const port of [443, 80]) {
      template.hasResourceProperties('AWS::EC2::SecurityGroupIngress', {
        FromPort: port,
        ToPort: port,
        SourcePrefixListId: allowlist,
      });
    }
    // Two allowlist rules plus the ALB-to-hosts rule, nothing else.
    template.resourceCountIs('AWS::EC2::SecurityGroupIngress', 3);
  });

  test('hosts run on Spot across the candidate instance types', () => {
    template.hasResourceProperties('AWS::AutoScaling::AutoScalingGroup', {
      MixedInstancesPolicy: Match.objectLike({
        InstancesDistribution: Match.objectLike({
          OnDemandBaseCapacity: 0,
          OnDemandPercentageAboveBaseCapacity: 0,
          SpotAllocationStrategy: 'lowest-price',
        }),
      }),
    });
  });
});

// CI roles must be assumable only from the matching repo + GitHub Environment,
// and may do nothing but assume the CDK bootstrap roles.
describe('CiAccessStack', () => {
  const app = new App();
  const template = Template.fromStack(new CiAccessStack(app, 'TestCiAccess', { env: testEnv }));

  test('creates the GitHub OIDC provider', () => {
    template.hasResourceProperties('AWS::IAM::OIDCProvider', {
      Url: 'https://token.actions.githubusercontent.com',
      ClientIdList: ['sts.amazonaws.com'],
    });
  });

  test.each(['dev', 'prod'])('%s role trusts only its GitHub Environment', (env) => {
    template.hasResourceProperties('AWS::IAM::Role', {
      RoleName: `quizapp-api-deploy-${env}`,
      AssumeRolePolicyDocument: Match.objectLike({
        Statement: [
          Match.objectLike({
            Action: 'sts:AssumeRoleWithWebIdentity',
            Condition: {
              StringEquals: {
                'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
                'token.actions.githubusercontent.com:sub': `repo:jtaylorsoftware/quizapp-api:environment:${env}`,
              },
            },
          }),
        ],
      }),
    });
  });

  test('roles may only assume the CDK bootstrap roles', () => {
    for (const policy of Object.values(template.findResources('AWS::IAM::Policy'))) {
      const statements = policy.Properties.PolicyDocument.Statement;
      expect(statements).toHaveLength(1);
      expect(statements[0].Action).toBe('sts:AssumeRole');
      const resources = JSON.stringify(statements[0].Resource);
      for (const kind of ['deploy', 'file-publishing', 'lookup']) {
        expect(resources).toContain(`:role/cdk-hnb659fds-${kind}-role-`);
      }
    }
  });
});
