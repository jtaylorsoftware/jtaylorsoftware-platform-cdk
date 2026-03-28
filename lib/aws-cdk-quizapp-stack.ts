import { CfnOutput, Stack, StackProps } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';

export class QuizApp_API_Prod extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const vpc = new ec2.Vpc(this, 'VPC', {
      availabilityZones: ['us-west-2a'],
      natGateways: 0,
      subnetConfiguration: [
        {
          name: 'Public',
          subnetType: ec2.SubnetType.PUBLIC,
        },
      ],
    });

    const appSecrets = secretsmanager.Secret.fromSecretNameV2(this, 'AppSecrets', 'QuizappApiSecrets');

    const instanceSecurityGroup = new ec2.SecurityGroup(this, 'InstanceSecurityGroup', {
      vpc,
      description: 'Single quiz app host reachable on HTTP from CloudFront only',
      allowAllOutbound: true,
    });
    instanceSecurityGroup.addIngressRule(
      ec2.Peer.prefixList('pl-82a045eb'),
      ec2.Port.tcp(80),
      'Allow HTTP from CloudFront only',
    );

    const scriptsBucketName = 'YOUR_SCRIPTS_BUCKET';
    const scriptsBucket = s3.Bucket.fromBucketName(this, 'ScriptsBucket', scriptsBucketName);

    const instanceRole = new iam.Role(this, 'InstanceRole', {
      assumedBy: new iam.ServicePrincipal('ec2.amazonaws.com'),
    });
    instanceRole.addManagedPolicy(
      iam.ManagedPolicy.fromAwsManagedPolicyName('AmazonSSMManagedInstanceCore'),
    );
    appSecrets.grantRead(instanceRole);
    scriptsBucket.grantRead(instanceRole);

    const userData = ec2.UserData.forLinux();
    userData.addCommands(
      'set -euxo pipefail',
      `aws s3 cp s3://${scriptsBucketName}/scripts/bootstrap.sh /tmp/bootstrap.sh`,
      'chmod +x /tmp/bootstrap.sh',
      '/tmp/bootstrap.sh',
    );

    const instance = new ec2.Instance(this, 'QuizAppHost', {
      vpc,
      vpcSubnets: {
        availabilityZones: ['us-west-2a'],
        subnetType: ec2.SubnetType.PUBLIC,
      },
      instanceType: new ec2.InstanceType('t3.small'),
      machineImage: ec2.MachineImage.latestAmazonLinux2023(),
      role: instanceRole,
      securityGroup: instanceSecurityGroup,
      userData,
    });

    // Raise the IMDSv2 hop limit to 2 so containers can reach the metadata endpoint
    // through Docker's network bridge (default hop limit of 1 would block them).
    const cfnInstance = instance.node.defaultChild as ec2.CfnInstance;
    cfnInstance.metadataOptions = {
      httpTokens: 'required',
      httpPutResponseHopLimit: 2,
    };

    const elasticIp = new ec2.CfnEIP(this, 'QuizAppElasticIp', {
      domain: 'vpc',
    });

    new ec2.CfnEIPAssociation(this, 'QuizAppElasticIpAssociation', {
      allocationId: elasticIp.attrAllocationId,
      instanceId: instance.instanceId,
    });

    new CfnOutput(this, 'InstanceId', {
      value: instance.instanceId,
    });

    new CfnOutput(this, 'InstanceElasticIp', {
      value: elasticIp.ref,
    });

    new CfnOutput(this, 'InstancePublicDns', {
      value: instance.instancePublicDnsName,
    });
  }
}
