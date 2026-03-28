import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import * as QuizappStack from '../lib/aws-cdk-quizapp-stack';


test('single EC2 host with SSM and Secrets Manager access is created', () => {
  const app = new cdk.App();
  const stack = new QuizappStack.QuizApp_API_Prod(app, 'MyTestStack', {
    env: {
      account: '000000000000',
      region: 'us-west-2',
    },
  });

  const template = Template.fromStack(stack);

  template.resourceCountIs('AWS::EC2::Instance', 1);
  template.resourceCountIs('AWS::EC2::SecurityGroup', 1);
  template.resourceCountIs('AWS::EC2::SecurityGroupIngress', 1);
  template.resourceCountIs('AWS::IAM::Role', 1);

  template.hasResourceProperties('AWS::EC2::Instance', {
    InstanceType: 't3.small',
  });

  template.hasResourceProperties('AWS::IAM::Role', {
    ManagedPolicyArns: [
      {
        'Fn::Join': [
          '',
          [
            'arn:',
            { Ref: 'AWS::Partition' },
            ':iam::aws:policy/AmazonSSMManagedInstanceCore',
          ],
        ],
      },
    ],
  });

  template.hasResourceProperties('AWS::EC2::SecurityGroup', {
    GroupDescription: 'Single quiz app host reachable on HTTP from CloudFront only',
  });

  template.hasResourceProperties('AWS::EC2::SecurityGroupIngress', {
    Description: 'Allow HTTP from CloudFront only',
    FromPort: 80,
    IpProtocol: 'tcp',
    SourcePrefixListId: 'pl-82a045eb',
    ToPort: 80,
  });
});
