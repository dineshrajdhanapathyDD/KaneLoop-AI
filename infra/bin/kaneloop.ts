import { App, Tags } from 'aws-cdk-lib';
import { KaneLoopStorageStack } from '../lib/kaneloop-storage-stack.js';

const app = new App();
const envName = String(app.node.tryGetContext('env') ?? 'demo');
// Region is explicit on purpose: it is never inferred from whichever shell runs this.
const region = String(app.node.tryGetContext('region') ?? 'us-east-1');
// `-c retain=true` keeps the evidence bucket and history table after `cdk destroy`.
const retain = String(app.node.tryGetContext('retain') ?? 'false') === 'true';

const stack = new KaneLoopStorageStack(app, `kaneloop-${envName}-storage`, {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region },
  envName,
  retain,
  description: 'KaneLoop AI: optional evidence bucket and execution history table. See docs/AWS.md.',
});

Tags.of(stack).add('Project', 'kaneloop');
Tags.of(stack).add('Environment', envName);
Tags.of(stack).add('Owner', 'dines');
Tags.of(stack).add('ManagedBy', 'cdk');
