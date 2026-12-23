# Security and deployment boundaries

LogiTrack is a local, single-user demonstration application. The provided development, production and launcher commands bind to the loopback interface. State and settings are held in the server process and reset on restart.

- API JSON bodies are schema-validated and capped at 2 MiB. Malformed payloads and invalid identifiers return HTTP errors.
- Provider keys remain in server memory or are supplied through environment variables. Settings responses expose only key-presence flags. Never commit credentials or put them in client-side configuration.
- When an external AI provider is enabled, messages and relevant simulated operational context may be transmitted to that provider. Simulation mode performs local replies with no key.
- The application is intentionally a single process with no user accounts, role-based authorization, durable audit storage, or multi-tenant isolation. Any remote deployment requires authentication, authorization, transport security, request throttling, origin protection and a review of data handling.
- Reroute decisions operate exclusively on the simulated network. The application has no connection to a carrier booking system.

## Reporting an issue

Use GitHub's private vulnerability reporting if available, or contact the repository maintainer directly. Avoid posting keys or sensitive operational information in a public issue.
