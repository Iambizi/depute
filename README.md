<p align="center">
  <img src="apps/www/public/logo.webp" width="400" alt="Depute Logo" />
</p>

# Depute

[![npm](https://img.shields.io/npm/v/ax-depute?style=flat-square&color=black)](https://www.npmjs.com/package/ax-depute) [![CI](https://github.com/Iambizi/depute/actions/workflows/ci.yml/badge.svg)](https://github.com/Iambizi/depute/actions/workflows/ci.yml) [![docs](https://img.shields.io/badge/docs-depute.dev-blue?style=flat-square)](https://depute.dev)

> The React component library for Delegation UI

Software UI has gone through two eras. **Command Line:** you told the machine what to do, step by step. **Navigation:** you drove software through menus, flows, and screens. That paradigm held for thirty years — and it's the one that's dying.

**Delegation UI** is the third era. You describe an outcome and an agent pursues it. The interface is no longer a vehicle you drive — it's a cockpit you monitor. You're setting intent, reviewing decisions, and maintaining oversight.

Every component library on earth was built for navigation. Delegation UI has none of that. The vocabulary doesn't exist yet.

`depute` is building it — an open-source React component library for interfaces where the user **supervises** instead of operates.

The vocabulary is defined in the [Lexicon](https://depute.dev/docs/lexicon).

👉 **[Interactive Component Catalog (Storybook)](https://iambizi.github.io/depute/)**

---

## Why This Exists

The more autonomous an agent becomes, the more the interface needs to compensate with visibility and control. Teams building on AI agents keep rebuilding the same surfaces:

- A component to show what the agent is **planning**
- A gate to let a human **approve** before an irreversible action runs
- A trace to show which tools were **called**, and why
- Controls to **pause**, steer, or cancel a running agent

These aren't hard to build once. They're hard to build **correctly** — with the right accessibility, trust signals, and interaction model for human oversight of autonomous systems.

`depute` solves this once, as a composable library you own.

---

## Install a component

```bash
npx ax-depute@latest add approval-gate
npx ax-depute@latest add orchestrator-view
npx ax-depute list
```

Components are **copied into your project** — not imported from `node_modules`. You own the source, customize freely, connect to any agent backend. No lock-in.

---

## Components

### v0 — Core Primitives

| Component | What it does |
|-----------|--------------|
| **Plan Card** | Shows the agent's proposed plan — steps, assumptions, expected output — before execution begins |
| **Approval Gate** | Halts execution and surfaces a human approval request for high-risk or irreversible actions |
| **Confidence Meter** | Communicates the agent's confidence in its next action, with reasoning and signal breakdown |
| **Run Controls** | Pause, resume, stop, and retry buttons for an active agent run |
| **Tool Trace** | Live, expandable timeline of every tool call — input, output, duration, errors |
| **Artifact Card** | Renders the final output of a workflow (markdown, JSON, code) with export and provenance |
| **Automation Bias Alert** | Counteracts "rubber-stamping" by introducing deliberate friction when passive oversight is detected |

### v1 — Multi-Agent Orchestration

| Component | What it does |
|-----------|--------------|
| **Orchestrator View** | Collapsible tree visualizing a multi-agent hierarchy — who spawned whom, what each is doing |
| **Agent Roster** | Status dashboard for all active sub-agents: role, current task, live state |
| **Subagent Card** | Single-agent card showing identity, status, tool usage, and task context |
| **Branch Controls** | Scoped pause / resume / quarantine controls for a specific branch of the agent tree |
| **Swarm Monitor** | High-level grid view of a running swarm — throughput, blocked agents, token spend |
| **Swarm Inbox** | Inbox for messages passed between agents — review, approve, or redirect mid-run |
| **Task Queue** | Ordered list of pending tasks assigned to an agent, with priority and status |
| **Delegation Gate** | Approval surface for cross-agent delegation events — accepts, modifies, or blocks handoffs |
| **Handoff Protocol** | Visual card for structured agent handoffs, including context bundle and acceptance state |
| **Shared Context Ledger** | Read-only view of the memory agents share during a run |
| **Escalation Router** | Displays escalation events from sub-agents, with routing recommendation and override controls |

### v2 — Strict Compliance & Forensics

| Component | What it does |
|-----------|--------------|
| **Policy Banner** | Sandbox / production / staging environment policy indicator |
| **Budget Meter** | Visual gauge showing session budget vs. burn rate |
| **State Diff** | Structured before/after view of state mutations |
| **Capability Matrix** | Permission inspector showing allowed/denied capabilities |
| **Rollback Timeline** | Undo-tree for agentic tool sequences |
| **Transaction Receipt** | Provenance receipt and audit. Displays a hash your backend supplies. |
| **Binding Approval** | High-stakes intent gate with an `isSigning` state. Displays a signature your backend supplies. |
| **Decision Record** | Immutable visual receipt of a human approval decision |
| **Session Overview** | Semantic rollup of a high-velocity agent session to prevent execution amnesia |

---

## Quick Start

```bash
# Add a component to your project
npx ax-depute@latest add approval-gate

# Files are written to src/components/ApprovalGate/
# Shared types land in src/types/ax-common.ts and src/types/ax-core.ts
# Design tokens land in src/styles/depute.css and are imported once

# Copy the agent skill, plus shared types and tokens when they are missing
npx ax-depute@latest init
```

Import the tokens once. The CLI adds this to `src/index.css` when that file exists:

```css
@import "./styles/depute.css";
```

Then use it directly:

```tsx
import { ApprovalGate } from '@/components/ApprovalGate';

export function AgentUI() {
  return (
    <ApprovalGate
      title="Send email to customer"
      description="The agent will send a follow-up email to 3 recipients."
      agentReasoning="Task requires notifying stakeholders of completed analysis."
      mode="simple"
      status="pending"
      onApprove={() => agent.continue()}
      onReject={() => agent.stop()}
    />
  );
}
```

**Prototyping?** Install the optional generators, then import them from the file the CLI wrote:

```bash
npx ax-depute add mock-data
```

```tsx
import { generateMockPlan, generateMockToolCalls } from '../utils/mockData';

const plan = generateMockPlan({ stepCount: 4 });
const trace = generateMockToolCalls(3);
```

---

## Design Principles

**Human oversight, not human bottleneck.** Components surface the right information at the right moment — not a raw dump of agent internals.

**You own the code.** Distributed via CLI copy-paste (like [shadcn/ui](https://ui.shadcn.com/)). The component source lives in your repo. Customize it, delete it, extend it.

**Agent-agnostic.** Works with any AI backend — LangChain, OpenAI, Claude, AutoGen, or your own. Components accept typed props; you wire them to your event streams.

**Accessible by default.** Built with WCAG 2.1 AA in mind: keyboard navigation, ARIA roles, and visible labels. Automated axe checks are not in CI yet.

---

## Local Development

```bash
npm install
npm run storybook     # interactive component explorer at localhost:6006
npm test              # Run the comprehensive test suite across the library
```

---

## Distribution

```bash
# CLI: copy components into any React project
npx ax-depute list
npx ax-depute@latest add <component-name>
```

CLI source: [packages/cli](./packages/cli) · npm: [ax-depute](https://www.npmjs.com/package/ax-depute)

---

## License

MIT © [Amir Bizimana](https://github.com/Iambizi)
