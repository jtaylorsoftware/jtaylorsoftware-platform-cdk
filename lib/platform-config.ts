import { EnvName } from '../platform-client/environments';

/** EC2 capacity settings for one platform environment. */
export interface PlatformConfig {
  /** Instance type for the launch template. */
  readonly instanceType: string;
  /**
   * Run hosts on Spot through a mixed-instances policy.
   * When true, `spotInstanceTypes` are the candidate instance types.
   */
  readonly spot: boolean;
  /** Candidate instance types for Spot. Ignored unless `spot` is true. */
  readonly spotInstanceTypes: string[];
  /** Minimum number of ECS hosts. */
  readonly minCapacity: number;
  /** Maximum number of ECS hosts. */
  readonly maxCapacity: number;
}

/**
 * ECS host sizing per environment. Values carried over from the previous stage classes.
 *
 * Raise `maxCapacity` (or the instance size) here when apps on the shared
 * cluster need more memory. It's the only platform change adding an app should need.
 */
export const PLATFORM_CONFIG: Record<EnvName, PlatformConfig> = {
  dev: {
    instanceType: 't3.small',
    spot: true,
    spotInstanceTypes: ['t3a.micro', 't3a.small', 't3.micro', 't3.small'],
    minCapacity: 2,
    maxCapacity: 2,
  },
  prod: {
    instanceType: 't3.small',
    spot: false,
    spotInstanceTypes: [],
    minCapacity: 2,
    maxCapacity: 2,
  },
};
