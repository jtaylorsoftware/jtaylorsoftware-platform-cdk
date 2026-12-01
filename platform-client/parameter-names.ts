import { EnvName, ENVIRONMENTS } from './environments';

/**
 * Name suffixes the platform stack publishes in every environment.
 *
 * Together with `CLOUDFRONT_PLATFORM_PARAMETERS` and `GLOBAL_PARAMETERS`, these
 * names are the contract between the platform repo and app repos: the platform
 * stack publishes the per-environment names, the user creates the global names
 * by hand once, and apps read both through `importPlatform`.
 *
 * Renaming or removing a name is a breaking change for every app. Add the new
 * name, migrate the apps, then remove the old one.
 */
export const PLATFORM_PARAMETERS = {
  vpcId: 'vpc-id',
  albArn: 'alb-arn',
  albDnsName: 'alb-dns-name',
  albCanonicalHostedZoneId: 'alb-canonical-hosted-zone-id',
  /** The listener apps attach rules to: :80 behind CloudFront, :443 for `direct`. */
  albListenerArn: 'alb-listener-arn',
  albSecurityGroupId: 'alb-security-group-id',
  clusterName: 'cluster-name',
  capacityProviderName: 'capacity-provider-name',
} as const;

/** Name suffixes published only in `cloudfront` ingress environments. */
export const CLOUDFRONT_PLATFORM_PARAMETERS = {
  vpcOriginId: 'vpc-origin-id',
  vpcOriginArn: 'vpc-origin-arn',
} as const;

/** Key of a parameter published in every environment. */
export type PlatformParameterKey = keyof typeof PLATFORM_PARAMETERS;

/** Key of a parameter published only behind CloudFront. */
export type CloudFrontPlatformParameterKey = keyof typeof CLOUDFRONT_PLATFORM_PARAMETERS;

/** Full SSM name of a per-environment platform parameter, e.g. `/jtaylorsoftware/platform/dev/vpc-id`. */
export function platformParameterName(
  env: EnvName,
  key: PlatformParameterKey | CloudFrontPlatformParameterKey,
): string {
  const suffix =
    key in PLATFORM_PARAMETERS
      ? PLATFORM_PARAMETERS[key as PlatformParameterKey]
      : CLOUDFRONT_PLATFORM_PARAMETERS[key as CloudFrontPlatformParameterKey];
  return `/jtaylorsoftware/platform/${env}/${suffix}`;
}

/** Every per-environment name the platform stack must publish for `env`, given its ingress mode. */
export function publishedParameterNames(env: EnvName): string[] {
  const keys: (PlatformParameterKey | CloudFrontPlatformParameterKey)[] = [
    ...(Object.keys(PLATFORM_PARAMETERS) as PlatformParameterKey[]),
    ...(ENVIRONMENTS[env].ingress === 'cloudfront'
      ? (Object.keys(CLOUDFRONT_PLATFORM_PARAMETERS) as CloudFrontPlatformParameterKey[])
      : []),
  ];
  return keys.map((key) => platformParameterName(env, key));
}

/**
 * Account-level parameters the user creates by hand once, in us-west-2.
 *
 * They keep account-specific IDs and personal data (like home IPs) out of
 * source, because this folder is copied into public app repos.
 */
export const GLOBAL_PARAMETERS = {
  /** Existing wildcard cert (`jtaylorsoftware.com`, `*.jtaylorsoftware.com`) in us-east-1, used by CloudFront. */
  cloudfrontCertificateArn: '/jtaylorsoftware/global/cloudfront-certificate-arn',
  /** Route53 hosted zone ID for `jtaylorsoftware.com`. */
  hostedZoneId: '/jtaylorsoftware/global/hosted-zone-id',
  /** ID of the customer-managed prefix list of IPs allowed to reach `direct` environments. */
  devAllowedPrefixListId: '/jtaylorsoftware/global/dev-allowed-prefix-list-id',
} as const;
