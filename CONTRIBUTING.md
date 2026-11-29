# Contributing to Byrgi

Thanks for helping. Bug reports, docs fixes and pull requests are all welcome.

## Before you start

- For anything bigger than a small fix, open an issue first so we can agree on the approach.
- Keep pull requests focused: one change per PR, with a short description of what and why.

## Development setup

You need Docker and Node.js 22+. Go is optional: `scripts/go.sh` runs the Go toolchain in `golang:1.26`.

```bash
scripts/start.sh                              # control plane: API, dashboard, gateway, Postgres
scripts/go.sh go test ./...                   # Go tests
scripts/go.sh go build -o bin/ ./cmd/...      # bin/byrgi, bin/server, bin/agent
cd web && npm install && npm run check        # dashboard: typecheck + design-system lint
cd site && npm install && npm run dev         # public site and docs on :3100
```

After changing `proto/agent/v1/agent.proto`, run `scripts/gen-proto.sh` and commit the regenerated `gen/`.

## Checks

CI runs `go vet`, `go test`, the dashboard check and build, and the site build. Run them locally before pushing.
The dashboard enforces its design system (`npm run lint:design`): use the tokens in `web/app/globals.css` and the
primitives in `web/components/ui` instead of raw colors, arbitrary values or inline styles.

## License

By contributing you agree that your contributions are licensed under the [MIT License](LICENSE).
