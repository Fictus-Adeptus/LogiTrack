# Engineering notes

## Architecture

```mermaid
flowchart TD
    UI["React control tower"] --> API["Next.js API routes and Zod"]
    API --> WORLD["Seeded simulation and in-memory state"]
    WORLD --> ML["TypeScript tree scorer"]
    ML --> TREES["Bundled LightGBM / XGBoost artifacts"]
    WORLD --> ROUTE["Rerouting and decision log"]
    API --> AI["Copilot orchestration"]
    AI --> WORLD
    AI --> LOCAL["Local operational replies"]
    AI -. optional key .-> PROVIDER["Claude / Token Harbor"]
    PY["Python synthetic training"] --> TREES
```

- `src/components` and `src/client` contain the interface and data access.
- `src/app/api` exposes validated operations, health, shipment and fleet details, analytics and assistant streams.
- `src/shared/contracts.ts` defines the common API data contracts.
- `src/server/sim` implements the seeded network, clock, disruptions, alert state and rerouting.
- `src/server/ml` contains JSON trees, a dependency-free scorer and prediction parity fixtures.
- `src/server/ai` handles local replies, provider calls, timeouts and operational tools.
- `ml/train.py`, `tests` and `scripts` contain training, verification and launch tooling.

## Data and models

The simulation uses a bundled catalog and seeded pseudo-random state. The initial world includes 247 shipments and 135 assets in the verified production smoke test. These counts describe generated demonstration data.

The Python training script creates 60,000 synthetic examples with 21 features using seed 2026, with an 84% training and 16% holdout split. It fits LightGBM and XGBoost classifiers for delays of at least 60 minutes and regressors for delay duration. Exported trees support inference without Python. The 32 held-out parity examples check that the TypeScript scorer reproduces Python predictions. The repository does not contain a measured external freight-data evaluation or claim generalization accuracy.

Reroute alternatives use simulated capacity, congestion, costs and recovery rules. Applying an option records the decision and locks its residual delay. The API can reject stale quotes. Actual carrier schedules, capacity and commercial agreements would be required for operational deployment.

## Verification

Run the commands in the README after installing the locked dependencies. The production smoke test launches its own loopback server, checks the dashboard and APIs, creates a disruption, acknowledges and resolves its alert, applies a reroute in a fresh scenario, requests an offline streamed Copilot reply, and terminates its own process.

The review passed 34 unit tests, lint, TypeScript compilation as part of the production build, and the production smoke test. A production dependency audit reported zero known vulnerabilities at review time. These checks cover the local demonstration and cannot establish real-world prediction or routing quality.
