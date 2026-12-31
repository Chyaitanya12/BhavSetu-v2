# BhavSetu v2.0 architecture

[App.tsx](src/App.tsx) routes the dashboard at `/`, the update center at `/manage` and the lazy-loaded console at `/agent`. React runs the entire pipeline in the browser. Both modes use the same local plan, read-only tools, audit and human review. Only proposal generation changes.

## Execution flow

```text
Goal + optional market and commodity IDs
  → Planner → ordered, allowlisted steps
  → Tool Runner → local results and per-step latency
  → Proposal → local calculation OR optional BYO-LLM request
  → Deterministic Auditor → PASS or REJECT, checks and remediation
  → Human approval gate → pending
      PASS   → user can approve or reject
      REJECT → console blocks both actions
```

## Module map

| File | Responsibility |
| --- | --- |
| [types.ts](src/lib/agents/types.ts) | Defines strict Zod contracts and inferred TypeScript types for requests, plans, tool results, proposals, checks, verdicts and traces. The request union separates deterministic simulation from BYO model selection. |
| [planner.ts](src/lib/agents/planner.ts) | Plans `markets`, `commodities`, then `prices`. English keyword matches such as “outlier” and “trend” append `anomalies` and `trends` in that order. Each step carries the explicit scope IDs. |
| [toolRunner.ts](src/lib/agents/toolRunner.ts) | Loads one validated browser snapshot, merges local rates with seeds, filters records and validates each tool payload. The sandbox is a fixed dispatch switch with no write tool or arbitrary code execution. |
| [byoLlm.ts](src/lib/agents/byoLlm.ts) | Validates provider options, calls Chat Completions, parses the response and returns a proposed claim or a sanitized failure. |
| [auditor.ts](src/lib/agents/auditor.ts) | Rebuilds the plan and reruns tools against the pinned snapshot. Compares evidence and claims, then collects failed checks into remediation notes. |
| [orchestrator.ts](src/lib/agents/orchestrator.ts) | Coordinates `runAgent`, emits cloned events, validates the final trace and exposes `approveRun` and `rejectRun`. |
| [index.ts](src/lib/agents/index.ts) | Exports the pipeline, schemas, types and provider error/options interface used by the console. |
| [AgentPage.tsx](src/components/AgentPage.tsx) | Collects goal, scope and mode, manages credentials and cancellation, renders translated checks and raw JSON, and controls review actions. |

## Evidence and timing

[Storage](src/lib/storage.ts) reads the versioned local state. The trace records the load status, including fallback or recovery conditions. [Managed data](src/lib/managedData.ts) overlays saved quotes by rate key. The anomalies tool returns already flagged community reports. The trends tool selects seven synthetic demo points per matching series at most. Neither source contributes to the price count.

The orchestrator awaits `planned`, each `step`, `audited` and finally `pending`. The console yields animation frames so intermediate results can paint. Each tool records ISO start and end times and measures elapsed milliseconds with `performance.now()`. Total latency includes planning, execution, optional provider time, auditing and earlier event callbacks. Human decision time is excluded.

## Proposal and audit

The local proposal counts scoped price rows, copies the first row as `example` and uses [IST date helpers](src/lib/pricing.ts) for `stale`. With no matches, the count is zero and both other fields are null. The provider receives the same assignment. The Auditor accepts any exact scoped example with the correct freshness flag.

| Rule ID | What must hold |
| --- | --- |
| `schema` | Tool results and proposal pass their Zod schemas. A quote must have ordered minimum, modal and maximum prices. |
| `data-source` | Step count, ordered tool inputs and complete payloads match local replay, including source metadata. Timing values need not match. |
| `known-market` | Market IDs in the request, example and relevant output rows belong to the Nanded catalog. |
| `known-commodity` | Commodity IDs in those scopes belong to the vegetable catalog. |
| `bounds` | The example’s modal price lies in a local range matching market, commodity, price type, date, grade and variety. An absent example requires an empty result. |
| `grounding` | The count equals the scoped row count and the whole example matches a local record, or is null for zero rows. An invented source fails even when the price is plausible. |
| `freshness` | No scoped price is future-dated. The example must be marked stale when over two IST calendar days old. A correctly labeled old quote can pass. |

Every rule must pass. A failure produces `REJECT` with rule IDs, reasons and remediation. A passing audit establishes consistency with the snapshot, without verifying real-world prices.

### Rejection examples

- [Deterministic tests](src/lib/agents/agents.test.ts) exercise `simulateAuditFailure`. It adds one to the proposed count while leaving tool output intact. Replay catches the discrepancy under `grounding`. The tests also alter bounds, source notes, freshness and tool evidence.
- [Mock provider tests](src/lib/agents/byoLlm.test.ts) supply a count of 999, an unknown market, a modal and maximum price of 999, an inverted freshness flag, an extra field and a reflected key. Raising the proposed maximum cannot expand the local range. Invalid or key-containing proposals are discarded and replaced by null fields so `schema` fails without exposing the response.
- [Console tests](tests/agent-ui.test.tsx) verify blocked approval, clean retries, language switching, key clearing and cancellation. Provider tests use mocked fetch requests.

## Provider boundary

The UI passes the in-memory key and base URL separately from the traceable request. The default base is `https://api.openai.com/v1` and the default model is `gpt-4o-mini`. The adapter appends `/chat/completions`, requires HTTPS, rejects URL credentials, queries and fragments, and refuses redirects. The browser sends a bearer header and JSON messages containing instructions, the goal, IST date and scoped price payload. No tool definitions are exposed.

The default timeout is 30 seconds. An abort signal also supports cancellation. Missing credentials, invalid configuration, HTTP failures, network or CORS errors, timeout, cancellation and malformed response JSON stop the run with structured errors. These failures produce no completed trace. A parseable but invalid claim instead reaches the audit as a rejected proposal. Live paid-key compatibility is untested and depends on provider CORS support.

## Human approval gate

Completed runs start at `pending`, independently of the verdict. On a passing run the UI allows one transition to `approved` or `rejected`. Approval requires the original PASS and a fresh audit against current local data. A changed record can therefore block approval. Both helpers return a validated copy and refuse a second decision on an already decided trace.

After an audit REJECT the console disables both actions and leaves the trace pending. The core still allows explicit rejection of a pending trace, but never approval of a failed audit. Runs and decisions do not write to `localStorage`. The existing language preference is managed separately.
