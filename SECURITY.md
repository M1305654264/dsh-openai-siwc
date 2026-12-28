# Security Policy

## Reporting a vulnerability

Please do not open a public issue for a vulnerability or include live credentials in any issue, pull request, discussion, or commit.

Use GitHub's private vulnerability reporting in the repository's **Security** tab when it is available. Otherwise, open a minimal public issue asking for a private contact channel without describing the vulnerability or including any sensitive details.

When reporting privately, include:

- the affected plugin version or commit and your DeepSeek Harness version;
- the impact and reproduction steps, using dummy tokens and test accounts;
- a suggested fix if you have one.

Never include:

- access tokens, refresh tokens, ID tokens, authorization codes, or full callback URLs;
- the contents of a DSH credential store, `.env` file, or `$DSH_HOME`;
- issued OAuth client IDs, installation IDs, or other users' personal information.

## Scope

This policy covers the plugin code in this repository. Report vulnerabilities in DeepSeek Harness, pi-ai, OpenAI services, or third-party proxies to their respective maintainers.
