# FD Cal browser app

This static application source imports the same runtime-neutral configuration validator, Greedy/Absolute R+ and GSS strategies, and HTML report generator as the Node.js CLI. CPU-intensive simulation runs in a native ES-module Web Worker; the worker entry point, task adapter and Promise runner are copied as ordinary static files. No bundler or new runtime dependency is required.

## Local preview (PowerShell)

From the repository root:

```powershell
py -m http.server 8000
```

Open http://localhost:8000/src/web/. A static HTTP server is required because the browser loads ES modules and CSV datasets. No build step, npm dependencies, backend, API key or account-data upload is required.

The app supports Absolute R+, Greedy and GSS for scoped date-range simulations. Absolute R remains CLI-only. It also plans savings goals and ongoing growth. The theme follows the device unless the visitor picks light or dark. Scenario inputs stay in the browser until exported as JSON; the generated HTML report is portable and works offline.
