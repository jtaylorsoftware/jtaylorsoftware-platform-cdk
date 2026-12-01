import { Aws, CfnOutput, Stack, StackProps } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';
import { EnvName } from '../platform-client/environments';

/** One app repo allowed to deploy, and the GitHub Environments it deploys from. */
export interface CiDeployTarget {
  /** GitHub repository as `owner/name`. */
  readonly repository: string;
  /**
   * Role names are `<prefix>-<env>`. Store each ARN as the `AWS_DEPLOY_ROLE_ARN` environment
   * secret (not a variable) in that GitHub Environment, so public logs mask the account ID.
   */
  readonly roleNamePrefix: string;
  /** GitHub Environment names, which match platform env names. */
  readonly environments: EnvName[];
}

/** Repos that deploy app stacks from GitHub Actions. Add new app repos here. */
export const CI_DEPLOY_TARGETS: CiDeployTarget[] = [
  {
    repository: 'jtaylorsoftware/quizapp-api',
    roleNamePrefix: 'quizapp-api-deploy',
    environments: ['dev', 'prod'],
  },
];

/** CDK bootstrap qualifier for this account (the default). */
const CDK_QUALIFIER = 'hnb659fds';

/** Bootstrap roles `cdk deploy` assumes; the CI roles may assume only these. */
const CDK_BOOTSTRAP_ROLE_KINDS = ['deploy', 'file-publishing', 'lookup'];

const GITHUB_OIDC_HOST = 'token.actions.githubusercontent.com';

/** Props for {@link CiAccessStack}. */
export interface CiAccessStackProps extends StackProps {
  /** @default CI_DEPLOY_TARGETS */
  readonly targets?: CiDeployTarget[];
}

/**
 * Account-level IAM (`jtaylorsoftware-ci-access`, deployed once) that lets GitHub
 * Actions in app repos run `cdk deploy`: a GitHub OIDC provider plus one deploy
 * role per repo and environment.
 *
 * GitHub's OIDC tokens are exchanged for short-lived credentials, so no AWS keys
 * are stored in GitHub. Each role is scoped to one repo and one GitHub
 * Environment, so only a job that passed that environment's protection rules
 * (e.g. prod's manual approval) can assume the prod role. The roles themselves
 * can only assume the CDK bootstrap roles, which do the real work.
 */
export class CiAccessStack extends Stack {
  constructor(scope: Construct, id: string, props: CiAccessStackProps = {}) {
    super(scope, id, props);

    // One provider per URL per account; every app repo shares it.
    const provider = new iam.OidcProviderNative(this, 'GitHubOidcProvider', {
      url: `https://${GITHUB_OIDC_HOST}`,
      clientIds: ['sts.amazonaws.com'],
    });

    const bootstrapRoleArns = CDK_BOOTSTRAP_ROLE_KINDS.map(
      (kind) =>
        `arn:${Aws.PARTITION}:iam::${Aws.ACCOUNT_ID}:role/cdk-${CDK_QUALIFIER}-${kind}-role-${Aws.ACCOUNT_ID}-${Aws.REGION}`,
    );

    for (const target of props.targets ?? CI_DEPLOY_TARGETS) {
      for (const env of target.environments) {
        const roleName = `${target.roleNamePrefix}-${env}`;
        const role = new iam.Role(this, roleName, {
          roleName,
          description: `GitHub Actions deploys from ${target.repository} (environment: ${env})`,
          // The `sub` claim includes the GitHub Environment, so only jobs that
          // declare `environment: <env>` (and pass its protection rules) match.
          assumedBy: new iam.WebIdentityPrincipal(provider.oidcProviderArn, {
            StringEquals: {
              [`${GITHUB_OIDC_HOST}:aud`]: 'sts.amazonaws.com',
              [`${GITHUB_OIDC_HOST}:sub`]: `repo:${target.repository}:environment:${env}`,
            },
          }),
        });
        role.addToPolicy(
          new iam.PolicyStatement({
            actions: ['sts:AssumeRole'],
            resources: bootstrapRoleArns,
          }),
        );

        new CfnOutput(this, `${roleName}-arn`, {
          value: role.roleArn,
          description: `Store as the AWS_DEPLOY_ROLE_ARN secret in the "${env}" GitHub Environment of ${target.repository}.`,
        });
      }
    }
  }
}
