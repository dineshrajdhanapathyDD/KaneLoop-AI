import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as s3 from 'aws-cdk-lib/aws-s3';
import type { Construct } from 'constructs';

export interface KaneLoopStorageProps extends StackProps {
  envName: string;
  /** Keep data after `cdk destroy`. */
  retain: boolean;
}

/**
 * Evidence bucket (raw Kane logs, screenshots, sealed .evidence packs) and a history table.
 * Names follow <project>-<env>-<purpose>. Everything is pay-per-use: no hourly charges.
 */
export class KaneLoopStorageStack extends Stack {
  public readonly bucket: s3.Bucket;
  public readonly table: dynamodb.Table;

  constructor(scope: Construct, id: string, props: KaneLoopStorageProps) {
    super(scope, id, props);
    const removal = props.retain ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY;

    this.bucket = new s3.Bucket(this, 'EvidenceBucket', {
      // Bucket names are global, so the account and region make the name unique and unguessable-by-pattern.
      bucketName: `kaneloop-${props.envName}-evidence-${this.account}-${this.region}`,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      bucketKeyEnabled: true,
      enforceSSL: true,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      versioned: false, // evidence is written once under a unique per-execution prefix
      removalPolicy: removal,
      autoDeleteObjects: !props.retain,
      lifecycleRules: [
        { id: 'expire-old-evidence', enabled: true, expiration: Duration.days(90) },
        { id: 'abort-stale-multipart', enabled: true, abortIncompleteMultipartUploadAfter: Duration.days(7) },
      ],
    });

    // Access pattern: list one project's history newest first. One Query on the partition key, no GSI needed.
    this.table = new dynamodb.Table(this, 'HistoryTable', {
      tableName: `kaneloop-${props.envName}-history`,
      partitionKey: { name: 'projectId', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'recordKey', type: dynamodb.AttributeType.STRING }, // <iso time>#EXEC#<id> or <iso time>#REPAIR#<id>
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: props.retain,
      removalPolicy: removal,
    });

    // Least-privilege policy for whatever identity runs the KaneLoop backend. It is created but attached to
    // nothing, so no existing user or role is changed. Attach it yourself if you move off admin credentials.
    const access = new iam.ManagedPolicy(this, 'MirrorAccessPolicy', {
      managedPolicyName: `kaneloop-${props.envName}-mirror-access`,
      description: 'Write evidence to the KaneLoop bucket and read/write its history table. Not attached to anything.',
      statements: [
        new iam.PolicyStatement({ sid: 'WriteEvidence', actions: ['s3:PutObject'], resources: [this.bucket.arnForObjects('projects/*')] }),
        new iam.PolicyStatement({ sid: 'ReadEvidence', actions: ['s3:GetObject'], resources: [this.bucket.arnForObjects('projects/*')] }),
        new iam.PolicyStatement({ sid: 'History', actions: ['dynamodb:PutItem', 'dynamodb:Query'], resources: [this.table.tableArn] }),
      ],
    });

    new CfnOutput(this, 'EvidenceBucketName', { value: this.bucket.bucketName, description: 'Set as EVIDENCE_S3_BUCKET in .env' });
    new CfnOutput(this, 'HistoryTableName', { value: this.table.tableName, description: 'Set as HISTORY_TABLE in .env' });
    new CfnOutput(this, 'MirrorAccessPolicyArn', { value: access.managedPolicyArn });
  }
}
