# Security

## Reporting a vulnerability

Please do not open a public issue for a security problem. Use GitHub's private vulnerability reporting for this repository (Security tab, "Report a vulnerability"). Include the steps to reproduce and the impact. You should get a first reply within a few days; this is a small project, so there is no formal SLA.

## What to know before you run or deploy this

- **The API has no authentication.** It is designed to run on your own machine. Anyone who can reach it can start Kane runs (spending your TestMu credits), read raw run logs, and download evidence. Do not expose it to the internet. If you must, put authentication and network restrictions in front of it first.
- **Credentials.** Kane CLI keeps your TestMu sign-in in its own profile. KaneLoop reads `LT_USERNAME` / `LT_ACCESS_KEY` only if you set them, and scrubs them from stored logs and commands. Do not paste an access key into a chat, issue, screenshot or commit. If one leaks, rotate it in the TestMu AI dashboard.
- **Test targets are restricted.** Kane may only test `localhost`, `127.0.0.1`, `::1` or hosts you list in `ALLOWED_TEST_HOSTS`. Project directories must be inside approved roots.
- **No shell.** Kane is started with an argument array and `shell: false`; the frontend cannot send commands.
- **Optional AWS mirror.** The CDK stack creates a private, encrypted bucket and a table, and a least-privilege policy that is attached to nothing. It creates no IAM users or keys. Review `cdk diff` before deploying.
- **Bedrock output is untrusted.** Model text containing commands, URLs or credentials is rejected, and failures that are not application failures never go to a model.

## Supported versions

Only the latest commit on `main`.
