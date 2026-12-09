# Personal Dashboard project guidance

The app lives in [`personal-dashboard/`](personal-dashboard/). Read its [engineering guidance](personal-dashboard/AGENTS.md) before changing app code. The dashboard has its own Convex deployment and private, per-user data.

## Change and review

- Before editing, inspect the branch, baseline revision, and staged, unstaged, and untracked files. Preserve existing user work. Keep changes focused and inspect the final task diff, including new files and removals.
- For meaningful changes, identify what to change, what to preserve, who or what depends on it, and how to verify both behaviors. Keep small edits direct.
- Before removing or substantially rewriting code, check direct and framework-discovered callers, tests, history, and stored-data compatibility. Preserve account ownership, money calculations, paired transfers, and saved-plan revisions unless the user requests a behavior change. Get approval for destructive operations or breaking changes.
- For bugs, look for a reproduction or other evidence, trace the cause, and verify the same case after fixing it. Use a read-only independent review for substantial shared UI, authorization, or data changes when available. Give the reviewer the request, preserved behavior, and actual diff.

## Local verification

- Open [composable-development](personal-dashboard/.agents/skills/composable-development/SKILL.md) for frontend features, layouts, shared components, and visual fixes. Start an agent from the app folder for native discovery of the app's skills.
- Use the app's existing verification commands. The local pre-commit hook runs lint on all branches and typechecks `main`. Exercise changed UI and its preserved behavior in the browser when practical. Report checks that could not run.
- Keep routine verification read-only on the configured dashboard deployment. Use the frontend-only server for UI checks. Preserve existing login, backups, and migration paths. Deployment and data changes need explicit authorization.
