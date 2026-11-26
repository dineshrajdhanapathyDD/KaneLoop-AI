import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { KaneLoopStorageStack } from '../lib/kaneloop-storage-stack.js';

const build = (retain = false) => {
  const app = new App();
  const stack = new KaneLoopStorageStack(app, 'kaneloop-test-storage', { env: { account: '111111111111', region: 'us-east-1' }, envName: 'test', retain });
  return Template.fromStack(stack);
};

describe('KaneLoop storage stack', () => {
  it('creates a private, encrypted, TLS-only evidence bucket', () => {
    const t = build();
    t.hasResourceProperties('AWS::S3::Bucket', {
      BucketName: 'kaneloop-test-evidence-111111111111-us-east-1',
      PublicAccessBlockConfiguration: { BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true },
      BucketEncryption: { ServerSideEncryptionConfiguration: [Match.objectLike({ ServerSideEncryptionByDefault: { SSEAlgorithm: 'AES256' } })] },
    });
    t.hasResourceProperties('AWS::S3::BucketPolicy', {
      PolicyDocument: { Statement: Match.arrayWith([Match.objectLike({ Effect: 'Deny', Condition: { Bool: { 'aws:SecureTransport': 'false' } } })]) },
    });
  });

  it('expires evidence after 90 days', () => {
    build().hasResourceProperties('AWS::S3::Bucket', {
      LifecycleConfiguration: { Rules: Match.arrayWith([Match.objectLike({ ExpirationInDays: 90, Status: 'Enabled' })]) },
    });
  });

  it('creates an on-demand history table keyed by project and record key', () => {
    build().hasResourceProperties('AWS::DynamoDB::Table', {
      TableName: 'kaneloop-test-history',
      BillingMode: 'PAY_PER_REQUEST',
      KeySchema: [{ AttributeName: 'projectId', KeyType: 'HASH' }, { AttributeName: 'recordKey', KeyType: 'RANGE' }],
      PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: true },
    });
  });

  it('needs no GSI, no provisioned capacity and no hourly-billed resources', () => {
    const t = build();
    t.resourceCountIs('AWS::DynamoDB::Table', 1);
    const table = Object.values(t.findResources('AWS::DynamoDB::Table'))[0] as { Properties: Record<string, unknown> };
    expect(table.Properties.GlobalSecondaryIndexes).toBeUndefined();
    expect(table.Properties.ProvisionedThroughput).toBeUndefined();
    for (const type of ['AWS::EC2::NatGateway', 'AWS::ElasticLoadBalancingV2::LoadBalancer', 'AWS::OpenSearchService::Domain', 'AWS::RDS::DBInstance']) t.resourceCountIs(type, 0);
  });

  it('creates the access policy without attaching it to any user, role or group', () => {
    const t = build();
    t.resourceCountIs('AWS::IAM::ManagedPolicy', 1);
    t.resourceCountIs('AWS::IAM::User', 0);
    t.resourceCountIs('AWS::IAM::AccessKey', 0);
    const policy = Object.values(t.findResources('AWS::IAM::ManagedPolicy'))[0] as { Properties: { Roles?: unknown; Users?: unknown; Groups?: unknown; PolicyDocument: { Statement: { Action: string | string[]; Resource: unknown }[] } } };
    expect(policy.Properties.Roles ?? policy.Properties.Users ?? policy.Properties.Groups).toBeUndefined();
    for (const s of policy.Properties.PolicyDocument.Statement) {
      expect(JSON.stringify(s.Action)).not.toContain('*');
      expect(JSON.stringify(s.Resource)).not.toBe('"*"');
    }
  });

  it('is destroyable by default and retained with retain=true', () => {
    const del = build(false);
    expect(Object.values(del.findResources('AWS::DynamoDB::Table'))[0]).toMatchObject({ DeletionPolicy: 'Delete' });
    const keep = build(true);
    expect(Object.values(keep.findResources('AWS::DynamoDB::Table'))[0]).toMatchObject({ DeletionPolicy: 'Retain' });
    keep.hasResourceProperties('AWS::DynamoDB::Table', { DeletionProtectionEnabled: true });
  });
});
