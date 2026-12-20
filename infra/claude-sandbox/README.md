# Cloudflare workers for Hub tasks

This optional Worker runs one Claude Code process and one Git clone per thread in a Cloudflare Container. Provisioning can cost money. Synara does not provision it or enable it on install.

## Choose eligible work

Only enable this for a Hub whose prompts, source messages, context, follow-ups and tool results can go to the configured Worker and Anthropic account. The container has internet access. Use one trusted deployment per installation and desktop flavor. Use a dedicated, limited Anthropic account. Code in the sandbox can make billed requests through the permitted Anthropic endpoints.

The operator supplies Worker secrets `WORKER_TOKEN` and `ANTHROPIC_API_KEY`. The Worker checks the first secret on WebSocket upgrade. Its HTTPS handler attaches the second only to Anthropic Messages and token-count requests. The container receives a placeholder. The container must trust the Cloudflare Containers CA and support HTTPS interception. The Docker image pins Claude Code independently of the local install.

Put `cloud-worker.json` in the server's private `secretsDir` with owner-only permissions. Replace all examples. Use a random token with at least 32 URL-safe characters. Keep this file outside repositories.

```json
{
  "endpoint": "wss://worker.example.invalid",
  "token": "<same value as WORKER_TOKEN>",
  "allowCloudPrompts": true,
  "hubId": "<Hub project ID>",
  "projectId": "<linked Git project ID>",
  "repository": "owner/public-repo"
}
```

- **Select cloud** by omitting the environment for a default-instance Claude Git task in this pair. The origin must match. The checkout must be accessible anonymously. No host Git credentials, local edits, setup scripts or provider environment go to the container.
- **Select local** with `environment: local` or `environment: worktree`. Other providers, named instances, non-Git work and tasks with source attachments keep the existing selection. Local provider discovery and permission checks still apply.
- **Disable cloud** by removing the settings file. Stop active sessions first. Queued and resumed cloud work checks the original policy digest. A changed destination, missing binding, failed checkout or unavailable sandbox fails the launch. Create a separate local task to change execution hosts.

## Resume and deliver

The server reserves a clean local worktree for the existing thread, ownership and Git interfaces. The sandbox checks out the resolved commit on the reserved branch. It retains changes and the Claude transcript only in that thread's running container. Closing the SDK process stops its process group. The container expires after 30 minutes of inactivity and may be evicted earlier. A cold resume fails explicitly. A lost connection cannot prove process exit.

Remote edits do not sync to the Mac. Use the existing Library tool to deliver a patch or files before expiry. Each cloud delivery supports up to 512 regular files and 6 MiB, without symbolic links or Git metadata. The server stages a temporary tree in the reserved worktree for the existing Library permission and containment checks, then removes it. Use an explicit local worktree for workflows requiring a local diff or authenticated Git push. Existing PR review stays local.

## Check integration

- **Hub dispatch** freezes the policy digest in `HubWorkRecord.creationSpec.cloudRoute`. Keep the environment omitted until `hubWorkGateway.ts` makes this choice. The creation coordinator binds the resolved SHA, checkout path and branch in a private per-thread file. Preserve the `agent-cloud-` thread ID prefix during retries.
- **Claude launch** uses the SDK spawn hook and existing approval handlers. The WebSocket carries stdio and numbered MCP calls. The server supplies the thread gateway bearer only to the original local endpoints.
- **Local tests** run from the repo root with `node --test infra/claude-sandbox/workspace.test.mjs` and `bun run --cwd apps/server test src/provider/cloudClaudeProcess.test.ts src/provider/Layers/ClaudeAdapter.warmLaunch.test.ts src/agentGateway/hubWorkGateway.test.ts src/agentGateway/creationCoordinator.hubWork.test.ts`.
- **Combined checks** should delegate a named revision, approve a tool, restart the session, confirm a prior edit, deliver a file, stop the session and verify expiry. Check an explicit local task and a non-Claude task in the same Hub. Live Cloudflare routing, TLS interception, Claude authentication and billing require separate authorization.
