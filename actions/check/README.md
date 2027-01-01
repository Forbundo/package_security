# Forbundo Security Check

Kører `forbundo-security ci` på GitHub. Kommandoen er bygget ind i actionen, så projektets egne pakker bliver hverken installeret eller brugt.

```yaml
- uses: actions/checkout@v5
  with:
    fetch-depth: 0
    persist-credentials: false
- uses: Forbundo/package_security/actions/check@v0.1.0
  with:
    base-sha: ${{ github.event.pull_request.base.sha }}
```

- `fetch-depth: 0` er nødvendigt, for ellers kan den ikke sammenligne med det, der var før.
- Er `base-sha` tom, bliver hele projektet tjekket uden sammenligning.
- Den stopper, når `security.manifest.yaml` mangler eller har fejl, eller når tjekket ikke kunne køre. Fund i koden er advarsler.
- `runtime.json` viser, hvilke versioner der er bygget ind.
