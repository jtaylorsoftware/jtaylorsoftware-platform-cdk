# platform-client

The platform's public interface for app repos. It's the only platform code an app ever uses.

The platform stack (`lib/platform-stack.ts`) is the "server": it creates the VPC, ALB and ECS cluster for each environment and publishes their IDs to SSM. This folder is the "client library" apps use to find and attach to those resources, without knowing how the platform builds them. This repo doesn't deploy anything from this folder.

## Files

| File | What it is |
|---|---|
| `environments.ts` | Environment names and how each is reached (`dev` → `direct`, `prod` → `cloudfront`), plus the region, AZs and root domain |
| `parameter-names.ts` | **The contract:** every SSM name the platform publishes per environment, plus the hand-made global names |
| `import-platform.ts` | `importPlatform(scope, env)` reads those names at deploy time and returns CDK handles (`vpc`, `cluster`, `listener`, `loadBalancer`, `hostedZone`, and `vpcOrigin` / `cloudfrontCertificate` behind CloudFront) |
| `ecs-web-service.ts` | `EcsWebService`: an HTTP service on the shared cluster, with its own target group and host-header rule on the shared listener |

## Using it in an app repo

```ts
const platform = importPlatform(this, 'prod');
const web = new EcsWebService(this, 'Web', {
  platform,
  image: ecs.ContainerImage.fromRegistry('ghcr.io/owner/app:1.0.0'),
  containerName: 'App',
  containerPort: 8080,
  hostHeaders: ['app.jtaylorsoftware.com'],
  priority: 200, // from the app's block in the platform README
  // ...
});
queue.grantSendMessages(web.taskRole);
```

Branch on `platform.ingress` for anything that differs between CloudFront and direct environments, such as DNS records or a distribution.

## Rules

- **The platform stack imports only `environments.ts` and `parameter-names.ts` from here.** Nothing in this folder may import from `lib/`.
- **Renaming or removing a parameter name is a breaking change** for every app. Add the new name, migrate the apps, then remove the old one.
- **Copy, don't edit, in app repos.** Copy this folder to `infra/lib/platform-client/` and put this header at the top of each copied `.ts` file:

  ```ts
  // Copied from the platform repo (github.com/jtaylorsoftware/jtaylorsoftware-platform-cdk), platform-client/ @ <commit>. Edit there, not here.
  ```

- **Both sides are tested here.** `test/platform.test.ts` checks the platform publishes every name, and `test/platform-client.test.ts` checks the client only reads published names.
- **No account-specific IDs or personal data.** This folder ends up in public repos. Such values belong in the `GLOBAL_PARAMETERS` SSM parameters.
