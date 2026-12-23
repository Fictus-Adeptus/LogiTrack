# Logitrack

Logitrack is a local-first operations console for a simulated freight network. The dashboard, shipment and fleet tracking, analytics, alerts, and Copilot operate with seeded data and bundled assets. AI provider keys are optional.

## Key features

- **Beginner Mode** — enable the switch in the header to reveal contextual help buttons on the dashboard. Click a help icon to learn about KPIs, the freight map, the decision log, and AI predictions. Your preference is saved in the browser.
- **Interactive alerts** — select the Open, Critical, Acknowledged, or Resolved summary cards to filter the alert list. Click an alert title or shipment ID to open the affected shipment's details. Acknowledge or resolve incidents and review their status.
- **Disruption simulation** — select Simulate Disruption on the dashboard to create a weather ground stop and inspect its impact on a shipment.
- **Rerouting and decision tracking** — compare the original route with alternatives, including arrival times, fees, and predicted delay. Apply a route and review the time recovered and cost in the dashboard decision log.
- **Operations Copilot** — ask about delays, incidents, and routing decisions, or use the Ops update shortcut to draft a handoff. The local Simulation mode works without an AI provider key.

## 2-Minute Live Demo Script

Before sharing, launch locally, select **Settings → Reset simulation**, return to **Dashboard** and set **1x**. Share the browser window in Teams. The local Copilot works without an API key.

1. **0:00–0:20 · Dashboard** — “This is a simulated freight network. The on-time figure covers the last 30 days. The active incidents and projected delay describe what needs attention now.”
2. **0:20–0:40 · Simulate Disruption** — “A weather ground stop has put this air shipment on hold. Here’s the value of the cargo exposed.” Point out the route and the new delay.
3. **0:40–1:10 · Reroute** — Compare **Original**, **Option A** and **Option B**. Read the arrival times and fees from the cards. “Would you pay this premium to recover that much time?”
4. **1:10–1:35 · Recommended → Apply Reroute** — Close the shipment drawer. Show **Time recovered** and the latest **Decision log** entry. “We can trace the decision, what it cost and how much time we expect to recover.”
5. **1:35–2:00 · Copilot → Ops update** — Show the handoff and check the shipment ID against the log. “Which of your operational decisions would benefit most from this comparison?”

If a provider stalls, the assistant switches to a labeled local answer after five seconds. Reset the simulation before another run.

## Run locally

Install Node.js 20.9 or newer and run:

```sh
npm run launch
```

The launcher installs missing dependencies, builds when necessary, starts on the first available port beginning at 3000, checks `/api/health`, and opens the browser. Use Ctrl+C in the launcher terminal to stop the service. To launch without opening a browser, run `npm run launch -- --no-open`.

For development, run:

```sh
npm ci
npm run dev
```

Open `http://localhost:3000`. Use the speed controls to advance simulated time and **Settings → Reset simulation** to return to the seeded starting point. The server holds the world and settings in memory. Restarting the process creates a fresh world. Theme preference is saved by the browser.

## Check a change

```sh
npx tsc --noEmit
npm test
npm run build
```

## Prediction models and Copilot

The TypeScript runtime scores shipments with bundled tree artifacts. Python is used only when retraining the models and regenerating parity fixtures. Install `numpy`, `scikit-learn`, `lightgbm`, and `xgboost` in a Python virtual environment, then run `python ml/train.py` from the repository root.

To use Claude, enter an Anthropic API key in **Settings**. Claude receives the prompt and relevant simulated operational context. The key is write-only and lives in server memory.

### Use DeepSeek V4.1 Flash in Copilot

Create your own [Token Harbor](https://tokenharbor.ai) API key. In Logitrack, open **Settings → AI assistant**, turn on **Enable AI**, enter the key under **Token Harbor API key**, and select **Save key**. Select **Test connection** to verify the saved key with the free DeepSeek model. Copilot uses the fixed model ID `deepseek-v4.1-flash:free` and sends your messages and relevant simulated freight context to Token Harbor. The key is kept in server memory and clears when Logitrack restarts. For unattended startup, inject `TOKEN_HARBOR_API_KEY` into the server process through your environment's secret manager.

The existing Claude configuration also remains available. With neither key configured, Copilot can still explain the current screen and handle supported freight questions in Simulation mode.
