# Logitrack

Logitrack is a local-first operations console for a simulated freight network. The dashboard, shipment and fleet tracking, analytics, alerts, and Copilot operate with seeded data and bundled assets. AI provider keys are optional.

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
