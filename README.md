# jtaylorsoftware platform

Shared AWS infrastructure for apps hosted under `jtaylorsoftware.com`: one VPC, ALB and ECS cluster per environment. Each app keeps its own infra in its own repo, for example `quizapp-api/infra`. Apps attach to the platform through SSM parameters, so adding an app or subdomain needs no change here.

## Layout

| Path | Contents |
|---|---|
| `bin/platform.ts` | CDK app: `jtaylorsoftware-platform-dev`, `jtaylorsoftware-platform-prod`, `jtaylorsoftware-ci-access` |
| `lib/platform-stack.ts` | The platform stack for one environment; publishes SSM parameters |
| `lib/vpc.ts`, `lib/alb.ts`, `lib/ecs-cluster.ts` | Constructs the platform stack is built from |
| `lib/platform-config.ts` | Host sizing per environment |
| `lib/ci-access-stack.ts` | GitHub OIDC provider and per-repo deploy roles (account-level, deployed once) |
| `platform-client/` | Code app repos copy to attach to the platform; see [platform-client/README.md](platform-client/README.md) |

Files ending in `-stack.ts` contain a `Stack`; the others contain only constructs.

## Environments

| Env | Ingress | ALB | Reached via |
|---|---|---|---|
| `prod` | `cloudfront` | internal, HTTP :80 | each app's CloudFront distribution, via the platform's VPC origin |
| `dev` | `direct` | internet-facing, HTTPS :443 (:80 redirects) | directly, from IPs in the dev allowlist prefix list only |

Dev is **on-demand**: deploy it while developing, destroy it afterward.

Dev's wildcard certificate is created and deleted with `jtaylorsoftware-platform-dev`, not kept by hand. ACM only renews certificates that are in use, so a long-lived one would expire while dev is down. It validates against the existing ACM CNAME in Route53, which the us-east-1 CloudFront cert also uses; **don't delete that record**. The stack never touches it.

## SSM contract

Per environment, published by the platform stack under `/jtaylorsoftware/platform/<env>/`:

- **Always:** `vpc-id`, `alb-arn`, `alb-dns-name`, `alb-canonical-hosted-zone-id`, `alb-listener-arn`, `alb-security-group-id`, `cluster-name`, `capacity-provider-name`
- **Prod only:** `vpc-origin-id`, `vpc-origin-arn`

Global, created by hand once in us-west-2. These keep account-specific IDs and personal data out of source.

| Name | Value |
|---|---|
| `/jtaylorsoftware/global/cloudfront-certificate-arn` | Wildcard cert in **us-east-1**, used by CloudFront |
| `/jtaylorsoftware/global/hosted-zone-id` | Route53 zone ID for `jtaylorsoftware.com` |
| `/jtaylorsoftware/global/dev-allowed-prefix-list-id` | Managed prefix list of IPs allowed to reach dev |

## Listener rule priorities

Rule priorities must be unique on each listener. Each app gets a block of 100:

| Block | App | Repo |
|---|---|---|
| 100–199 | quiznow | `jtaylorsoftware/quizapp-api` |
| 200–299 | *(next app)* | |

## One-time account setup

Run these before the first platform deploy, because the dev platform reads the global parameters. All commands are us-west-2 unless noted.

```sh
# 1. Allowlist of IPs that may reach dev (replace <your-ip>).
aws ec2 create-managed-prefix-list --region us-west-2 --address-family IPv4 --max-entries 5 \
  --prefix-list-name jtaylorsoftware-dev-allowed --entries Cidr=<your-ip>/32,Description=home

# 2. Global parameters.
aws ssm put-parameter --region us-west-2 --type String --name /jtaylorsoftware/global/cloudfront-certificate-arn --value <us-east-1 cert ARN>
aws ssm put-parameter --region us-west-2 --type String --name /jtaylorsoftware/global/hosted-zone-id --value <zone ID>
aws ssm put-parameter --region us-west-2 --type String --name /jtaylorsoftware/global/dev-allowed-prefix-list-id --value <pl-… ID>

# 3. CI access (once). Copy each role ARN output into the matching GitHub Environment
#    of the app repo as the environment *secret* AWS_DEPLOY_ROLE_ARN (a secret so
#    the account ID in it is masked in public Actions logs).
npx cdk deploy jtaylorsoftware-ci-access
```

**When your IP changes,** replace the dev allowlist entry. The change applies immediately, with no redeploy:

```sh
aws ec2 modify-managed-prefix-list --region us-west-2 --prefix-list-id <pl-…> --current-version <n> \
  --remove-entries Cidr=<old-ip>/32 --add-entries Cidr=<new-ip>/32,Description=home
```

## Deploy and destroy

Always name the stack. `--all` would deploy every environment.

```sh
npx cdk deploy jtaylorsoftware-platform-prod
```

**Destroy apps before the platform.** The platform doesn't track which apps depend on it, so CloudFormation won't stop you. But the prod VPC origin can't be deleted while a distribution uses it, and the listener and cluster still have app rules and services attached.

### Dev up and down

```sh
# Up (about 5–10 minutes, plus a few for the cert to issue)
npx cdk deploy jtaylorsoftware-platform-dev
(cd <path-to>/quizapp-api/infra && npx cdk deploy quiznow-dev --parameters ImageTag=<tag>)

# Down, apps first
(cd <path-to>/quizapp-api/infra && npx cdk destroy quiznow-dev)
npx cdk destroy jtaylorsoftware-platform-dev
```

## Adding an app

1. Copy `platform-client/` into the app repo's `infra/lib/platform-client/` (see its README), or start from `quizapp-api/infra`.
2. Claim the next priority block in the table above.
3. Add the repo to `CI_DEPLOY_TARGETS` in `lib/ci-access-stack.ts` and redeploy `jtaylorsoftware-ci-access`.
4. If hosts run short on memory, raise `maxCapacity` or the instance type in `lib/platform-config.ts`.

## Commands

- `npm test`: template tests for the platform and `platform-client`
- `npx cdk synth`: synthesize all stacks (no AWS credentials needed for the templates)
- `npx cdk diff <stack>`: compare with what's deployed
