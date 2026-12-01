import { Duration } from 'aws-cdk-lib';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';
import { PlatformHandles } from './import-platform';

/** Props for {@link EcsWebService}. */
export interface EcsWebServiceProps {
  /** Platform handles from `importPlatform`. */
  readonly platform: PlatformHandles;
  /** Image for the main container. */
  readonly image: ecs.ContainerImage;
  /** Name of the main container; the target group routes to it. */
  readonly containerName: string;
  /** Port the main container listens on. The host port is dynamic (bridge mode). */
  readonly containerPort: number;
  /** Soft memory reservation for the main container, in MiB. */
  readonly memoryReservationMiB: number;
  /** CloudWatch Logs stream prefix for the main container. */
  readonly logStreamPrefix: string;
  /** Plain environment variables for the main container. */
  readonly environment?: Record<string, string>;
  /** Secrets injected as environment variables into the main container. */
  readonly secrets?: Record<string, ecs.Secret>;
  /** Docker health check for the main container. @default - none */
  readonly containerHealthCheck?: ecs.HealthCheck;
  /** Path the ALB target group health-checks. */
  readonly healthCheckPath: string;
  /** Target group health check interval. @default 10 seconds */
  readonly healthCheckInterval?: Duration;
  /** Consecutive successes before a target is healthy. @default 2 */
  readonly healthyThresholdCount?: number;
  /** Number of tasks to run. */
  readonly desiredCount: number;
  /** Lower bound on running tasks during a deployment, as a % of `desiredCount`. */
  readonly minHealthyPercent: number;
  /** Upper bound on running tasks during a deployment, as a % of `desiredCount`. */
  readonly maxHealthyPercent: number;
  /** Host headers the listener rule matches, e.g. `['quiznow.jtaylorsoftware.com']`. */
  readonly hostHeaders: string[];
  /** Optional path patterns the listener rule also requires, e.g. `['/admin/*']`. @default - any path */
  readonly pathPatterns?: string[];
  /**
   * Listener rule priority. Must be unique on the shared listener; each app gets
   * a block of 100 (quiznow: 100-199), recorded in the platform README.
   */
  readonly priority: number;
  /** How long the target group waits for in-flight requests before deregistering a task. */
  readonly deregistrationDelay: Duration;
  /** Task role for AWS API access from the containers. @default - a new role */
  readonly taskRole?: iam.IRole;
  /** Extra containers (sidecars) in the same task, keyed by container name. @default - none */
  readonly additionalContainers?: Record<string, ecs.ContainerDefinitionOptions>;
}

/**
 * The standard way for an app to run an HTTP service on the shared platform.
 * It builds an EC2 task definition and service on the shared cluster, plus the
 * app's own target group and host-header listener rule on the shared ALB listener.
 *
 * Everything it creates lives in the app's stack, so apps come and go without
 * touching the platform. Apps that need more (sidecars, extra permissions) use
 * the exposed `taskDefinition`, `taskRole`, `service` and `targetGroup`.
 */
export class EcsWebService extends Construct {
  /** The task definition; add containers or volumes here. */
  public readonly taskDefinition: ecs.Ec2TaskDefinition;
  /** The task role; grant it access to app resources (queues, tables, SES). */
  public readonly taskRole: iam.IRole;
  /** The ECS service. */
  public readonly service: ecs.Ec2Service;
  /** The app's own target group on the shared listener. */
  public readonly targetGroup: elbv2.ApplicationTargetGroup;
  /** The host-header rule on the shared listener. */
  public readonly listenerRule: elbv2.ApplicationListenerRule;

  constructor(scope: Construct, id: string, props: EcsWebServiceProps) {
    super(scope, id);

    this.taskDefinition = new ecs.Ec2TaskDefinition(this, 'TaskDef', {
      taskRole: props.taskRole,
    });
    this.taskRole = this.taskDefinition.taskRole;

    this.taskDefinition.addContainer(props.containerName, {
      image: props.image,
      memoryReservationMiB: props.memoryReservationMiB,
      portMappings: [{ containerPort: props.containerPort }],
      logging: ecs.LogDrivers.awsLogs({ streamPrefix: props.logStreamPrefix }),
      environment: props.environment,
      secrets: props.secrets,
      healthCheck: props.containerHealthCheck,
    });

    for (const [name, options] of Object.entries(props.additionalContainers ?? {})) {
      this.taskDefinition.addContainer(name, options);
    }

    this.service = new ecs.Ec2Service(this, 'Service', {
      cluster: props.platform.cluster,
      taskDefinition: this.taskDefinition,
      desiredCount: props.desiredCount,
      minHealthyPercent: props.minHealthyPercent,
      maxHealthyPercent: props.maxHealthyPercent,
      // Roll back automatically if new tasks never become healthy.
      circuitBreaker: { rollback: true },
      placementStrategies: [
        ecs.PlacementStrategy.spreadAcross('attribute:ecs.availability-zone'),
        ecs.PlacementStrategy.spreadAcrossInstances(),
      ],
      // The imported cluster has no default strategy, so name the platform's
      // capacity provider explicitly.
      capacityProviderStrategies: [
        { capacityProvider: props.platform.capacityProviderName, weight: 1 },
      ],
    });

    this.targetGroup = new elbv2.ApplicationTargetGroup(this, 'TargetGroup', {
      vpc: props.platform.vpc,
      port: props.containerPort,
      protocol: elbv2.ApplicationProtocol.HTTP,
      deregistrationDelay: props.deregistrationDelay,
      healthCheck: {
        path: props.healthCheckPath,
        interval: props.healthCheckInterval ?? Duration.seconds(10),
        healthyThresholdCount: props.healthyThresholdCount ?? 2,
      },
    });
    this.targetGroup.addTarget(
      this.service.loadBalancerTarget({
        containerName: props.containerName,
        containerPort: props.containerPort,
      }),
    );

    // Created in this construct's scope (the app's stack) on purpose.
    // `listener.addTargetGroups` would place the rule in the listener's scope instead.
    this.listenerRule = new elbv2.ApplicationListenerRule(this, 'ListenerRule', {
      listener: props.platform.listener,
      priority: props.priority,
      conditions: [
        elbv2.ListenerCondition.hostHeaders(props.hostHeaders),
        ...(props.pathPatterns ? [elbv2.ListenerCondition.pathPatterns(props.pathPatterns)] : []),
      ],
      action: elbv2.ListenerAction.forward([this.targetGroup]),
    });
  }
}
