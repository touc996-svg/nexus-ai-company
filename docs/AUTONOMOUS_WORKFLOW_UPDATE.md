# Autonomous Workflow Automation

The existing manager workflow module now supports three bounded actions:

- **Create approval task:** previous behavior, unchanged.
- **Automatic operations snapshot:** immediately records real tenant booking aggregates (total, active, inactive, active in next 24 hours, unassigned active). No customer-identifying information or model inference. No approval required for the read-only calculation.
- **AI mission after approval:** trigger creates an approval request. A manager approves it, atomically creating one linked mission, then executing the existing multi-agent pipeline using the approving manager's authenticated session and configured model/budgets. A generated report must still pass separate manager approval in Mission Control. Repeated task approval cannot create a duplicate mission. If the provider or matching knowledge is unavailable, the mission stays queued; interrupted/failed missions are visible in Mission Control rather than falsely reported as successful. A mission is not an autonomous external action, and the task cannot be closed until its linked mission is terminal.

Triggers: manual, booking created/cancelled, scheduled once, every 24 hours, or every seven days. Repeating intervals are fixed durations, not wall-clock/DST-aware cron. Scheduler advances past missed intervals and does not replay a backlog. The server must be online; the existing server worker runs every 15 seconds when enabled. Paused rules may be reactivated before the next due time.

Existing migrations are preserved; migration 015 expands the allowed action types. All existing tenant RLS, manager checks, budgets, source attribution and audit controls remain. No email, payment, external calls or record-changing actions are triggered autonomously. The model does not generate arbitrary executable tools. This is a bounded workflow engine, not a general autonomous business operator.

Tests use simulated model inference to verify linked mission creation, no duplicate approval, actual five-agent execution, tenant isolation, snapshots and recurrence. Real model inference is dependent on local Ollama or externally configured provider.
