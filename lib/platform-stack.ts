import { Stack, StackProps, Tags } from 'aws-cdk-lib';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import { Construct } from 'constructs';
import { EnvName, ENVIRONMENTS } from '../platform-client/environments';
import {
  CloudFrontPlatformParameterKey,
  PlatformParameterKey,
  platformParameterName,
} from '../platform-client/parameter-names';
import { PlatformAlb } from './alb';
import { EcsCluster } from './ecs-cluster';
import { PlatformConfig } from './platform-config';
import { PlatformVpc } from './vpc';

/** Props for {@link PlatformStack}. */
export interface PlatformStackProps extends StackProps {
  /** Which environment this stack is; picks the ingress mode and SSM path. */
  readonly envName: EnvName;
  /** Host sizing for this environment. */
  readonly config: PlatformConfig;
}

/**
 * The shared infrastructure for one environment (`jtaylorsoftware-platform-dev` /
 * `-prod`). It's the only platform stack per env.
 *
 * It composes the VPC, ALB and ECS cluster constructs, then publishes their IDs
 * to SSM under `/jtaylorsoftware/platform/<env>/`. App repos read those
 * parameters through `platform-client/import-platform.ts`; there are no
 * CloudFormation exports, so apps never lock platform values in place.
 */
export class PlatformStack extends Stack {
  constructor(scope: Construct, id: string, props: PlatformStackProps) {
    super(scope, id, props);

    const { envName } = props;
    const ingress = ENVIRONMENTS[envName].ingress;

    const network = new PlatformVpc(this, 'Network', { ingress });
    const alb = new PlatformAlb(this, 'Alb', {
      vpc: network.vpc,
      albSecurityGroup: network.albSecurityGroup,
      ingress,
    });
    const ecsCluster = new EcsCluster(this, 'Ecs', {
      vpc: network.vpc,
      ecsHostSecurityGroup: network.ecsHostSecurityGroup,
      config: props.config,
    });

    // Typed as a full Record so adding a name to parameter-names.ts without
    // publishing it here is a compile error.
    const published: Record<PlatformParameterKey, string> = {
      vpcId: network.vpc.vpcId,
      albArn: alb.loadBalancer.loadBalancerArn,
      albDnsName: alb.loadBalancer.loadBalancerDnsName,
      albCanonicalHostedZoneId: alb.loadBalancer.loadBalancerCanonicalHostedZoneId,
      albListenerArn: alb.listener.listenerArn,
      albSecurityGroupId: network.albSecurityGroup.securityGroupId,
      clusterName: ecsCluster.cluster.clusterName,
      capacityProviderName: ecsCluster.capacityProvider.capacityProviderName,
    };
    for (const [key, value] of Object.entries(published)) {
      this.publish(envName, key as PlatformParameterKey, value);
    }

    if (alb.vpcOrigin) {
      const cloudfrontPublished: Record<CloudFrontPlatformParameterKey, string> = {
        vpcOriginId: alb.vpcOrigin.vpcOriginId,
        vpcOriginArn: alb.vpcOrigin.vpcOriginArn,
      };
      for (const [key, value] of Object.entries(cloudfrontPublished)) {
        this.publish(envName, key as CloudFrontPlatformParameterKey, value);
      }
    }

    Tags.of(this).add('project', 'jtaylorsoftware-platform');
    Tags.of(this).add('environment', envName);
  }

  /** Writes one platform value to its contract name in SSM. */
  private publish(env: EnvName, key: PlatformParameterKey | CloudFrontPlatformParameterKey, value: string) {
    new ssm.StringParameter(this, `${key}Parameter`, {
      parameterName: platformParameterName(env, key),
      stringValue: value,
      description: `Platform ${env} ${key}; read by app stacks via platform-client.`,
    });
  }
}
