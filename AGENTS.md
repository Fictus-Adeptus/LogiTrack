# Logitrack

Use the existing checkout in Cloud tasks. The app is a Next.js App Router project. Run `npm ci` for a fresh install and `npm run dev` for development. Run `npx tsc --noEmit`, `npm test`, and `npm run build` to check changes.

Use the shared API contracts in `src/shared/contracts.ts` and keep simulated operational state in the server singleton. Keep fonts, map geometry, and prediction artifacts bundled. Python is only needed to retrain models. Validate UI changes in both themes and with no Anthropic key.
