# Security Policy

## Reporting a vulnerability

Please do not open a public issue. Use GitHub's private reporting: the repository's **Security** tab, then **Report a vulnerability**.

Include the version or commit, your operating system, steps to reproduce and the impact you expect. This is a volunteer project; there is no guaranteed response time.

## Supported versions

Only the latest commit on `main`.

## In scope

- The app window reaching the network or Node APIs
- The local event port on `127.0.0.1` accepting requests without a valid per-session key
- Terminal output or Claude Code output leading to code execution or command arguments

Known limit: processes started by a session can read that session's key and can only fake that session's status bubble.
