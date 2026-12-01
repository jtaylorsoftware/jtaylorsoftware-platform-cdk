/** Name of a platform environment. Stack names and SSM paths are built from it. */
export type EnvName = 'dev' | 'prod';

/**
 * How viewers reach an environment's ALB.
 *
 * - `cloudfront`: the ALB is internal and reachable only through each app's
 *   CloudFront distribution, via the platform's CloudFront VPC origin.
 * - `direct`: the ALB is internet-facing (HTTPS) and its security group admits
 *   only the IPs in the hand-made dev allowlist prefix list. No CloudFront, so
 *   the environment spins up and down quickly.
 */
export type Ingress = 'direct' | 'cloudfront';

/** Per-environment settings shared by the platform and apps. */
export interface EnvironmentDefinition {
  /** How viewers reach this environment's ALB. */
  readonly ingress: Ingress;
}

/**
 * The environments the shared platform provides, and how traffic reaches each one.
 *
 * The platform stack and every app stack branch on this one definition, so they
 * can't disagree about whether an environment sits behind CloudFront.
 */
export const ENVIRONMENTS: Record<EnvName, EnvironmentDefinition> = {
  dev: { ingress: 'direct' },
  prod: { ingress: 'cloudfront' },
};

/** All environment names, for apps that define one stack per environment. */
export const ENV_NAMES = Object.keys(ENVIRONMENTS) as EnvName[];

/** Region every platform and app stack deploys to. */
export const REGION = 'us-west-2';

/** AZs the platform VPC spans. Apps need them to import the VPC. */
export const AVAILABILITY_ZONES = ['us-west-2a', 'us-west-2b'];

/**
 * Public root domain. Safe to keep in source; the account-specific hosted zone
 * ID lives in SSM instead (see `GLOBAL_PARAMETERS.hostedZoneId`).
 */
export const ROOT_DOMAIN = 'jtaylorsoftware.com';
