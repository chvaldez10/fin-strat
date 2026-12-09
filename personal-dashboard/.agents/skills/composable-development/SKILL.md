---
name: composable-development
description: Build, refactor, or review dashboard frontend features, layouts, forms, visual fixes, and shared components with composability and production quality in mind.
---

# Composable Development

Follow the [app guidance](../../../AGENTS.md) and the [repository workflow](../../../../AGENTS.md). Support the dashboard's actual features and extract reusable pieces for concrete consumers. Use [architecture](../../../docs/engineering/architecture.md) for ownership decisions.

## Establish the design and behavior

- Identify the route, the user's primary task, and the visible result. For existing UI, trace the full interaction and note what must survive, such as keyboard focus, selected accounts, unsaved changes, or conflict and retry behavior.
- Inspect the target component, its parent, and a comparable dashboard interaction. Review variants, semantic tokens, breakpoints, and affected callers. Capture the rendered baseline when practical before a visual fix or substantial refactor.

## Build the complete interaction

- Start with a clear reading order, a reachable primary action, and feedback near the controls. Lay out the flow for narrow screens, then use wider layouts where they help. Check long names, money values, and action labels on the actual surface.
- Reuse existing primitives and patterns. Keep shared pieces independent of routes, authentication, fetching, storage, and finance behavior. Preserve native props, relevant refs, styling hooks, and established controlled or uncontrolled behavior. Change shared defaults only for behavior that applies to their consumers.
- Wire each control through a typed handler to the visible outcome. Use labeled inputs, visible focus, and explicit `type="submit"` for form actions. Keep selection and draft state with their owners. Preserve entered values after a failed save and keep loading, empty, pending, error, and conflict states usable.
- Preserve keyboard and touch access to equivalent controls. Use semantic tokens for light and dark themes. Keep the table or other existing route to the task usable when changing canvas interactions.

## Verify the changed flow

- Run `pnpm dev --hostname 127.0.0.1` from the app folder for local frontend checks against the configured dashboard backend. Keep routine checks read-only. Use code and the relevant existing tests when browser verification would require writes or an unavailable session. [App checks](../../../README.md#checks)
- For meaningful layout or shared-control changes, check desktop and a short phone, such as 1280 × 800 and 360 × 640. Compare the same route and state before and after for existing UI. Check overflow, contrast, reading order, focus, and action reachability with realistic content. Exercise the whole affected flow with the keyboard.
- Match the failure check to the change. For forms and data flows, check pending, rejection, retry, and retained edits. For image fixes, check a good load and an intentionally failed initial request. For motion, check ordinary and reduced motion. For rendering or hydration issues, verify the relevant build as well as the browser behavior.
- Follow [quality criteria](../../../docs/engineering/quality.md) for local checks. Inspect affected existing tests and assert user-visible outcomes. Report the route, viewport, interaction, and result. State which outcomes remain unverified if browser access or authentication is unavailable.
