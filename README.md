# nexus-ai-company
NEXUS AI Company is a multilingual, AI-powered enterprise platform designed to unify customer service, intelligent automation, appointment scheduling, real-time tracking, and secure communication across industries, with role-based access and hybrid AWS–Azure architecture.

## Run locally

Use Node.js 24 and npm. From the repository root run these commands.

```sh
npm ci
npm run check
npm test
npm start
```

Open [Nexus on this computer](http://127.0.0.1:3000). The API binds to loopback. By default the local database is `demo.sqlite`. Choose another filename with `NEXUS_DB` for a separate workspace.

**Use fictional data only.** This version runs locally and shares a single active role across tabs. Anyone who can access the instance can switch roles. The AWS and Azure architecture in the product description is a design goal.

## Follow a service request

1. In **Ask Nexus**, type “Ki lè machin mwen an ap pare?” to see the pickup estimate for the car at Brooklyn Tire Co.
2. Open **Business portal**, choose **Employee**, **Brooklyn Tire Co.** and **Avery Rose**. Open **NX-1048** and change the estimated finish to a future time.
3. Return to the personal workspace for Alex Morgan. Check **Notifications**, then ask the same question again. Both views use the updated record.
4. Switch to **Manager** at **Westbridge Hospital**. Search **My team** for WB-1200, then assign an appointment from **Work queue** to that employee. Switch employees to check which appointments each one can access.

## What runs today

| Area | Behavior |
| --- | --- |
| Customers | Connect to fictional providers, reserve an available slot, reschedule, cancel, set reminders and review service history. |
| Staff | Update assigned work, post status changes and send predefined portal messages. |
| Managers | Reassign work, filter activity and review blocked operations for the selected provider. |
| Languages | English, Haitian Creole, French and Spanish are bundled. Other translations and local speech depend on browser and language support. |
| Assistant | Common questions use local intent rules. When available, an on-device language model helps classify other requests. The application supplies the actual dates and statuses. Users confirm changes. |
| Notifications | In-app reminders run on sync. Email and SMS are simulated. |

## Engineering notes

The React client in [app](app) reads and updates work through [the Node HTTP server](server.ts). The server validates each command, applies the [role and scheduling rules](lib/engine.ts), then writes the updated workspace and an operational event in one SQLite transaction. A stale revision returns HTTP 409 so another tab cannot silently overwrite an update.

[Tests](tests) cover appointment conflicts, assignments, reminders, multilingual follow-ups, invalid requests and stale writes. The hospital fixture exercises visibility for 1,200 fictional employees in sequence. It does not measure simultaneous users.

Before real customer or patient use, the system needs independent authenticated identities, verified organization membership, tenant-specific storage, a background notification service, production monitoring, privacy review and load testing. No external hospitals, insurers, telephony services or cloud accounts are connected.
