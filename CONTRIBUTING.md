# Contributing to GridPulse

## Development environment

The fastest way to start is a **GitHub Codespace**: a full VS Code in the browser with Python
3.12, Node 22, all dependencies and the test runner already set up (see `.devcontainer/`).

1. On the repository page click **Code → Codespaces → Create codespace on main**.
2. Wait for the setup to finish (first start takes a few minutes; it runs
   `pip install -e '.[dev,api,mcp,ui]'`).
3. In the terminal run `make check` — lint, Python tests and JavaScript tests should pass.

Stop the codespace when you are done (**Codespaces → … → Stop**) so it does not use your
monthly allowance while idle.

Working locally instead:

```bash
python3.12 -m venv .venv && source .venv/bin/activate
pip install -e ".[dev,api,mcp,ui]"
make check
```

## Useful commands

| Command | What it does |
|---|---|
| `make check` | everything CI runs: ruff, pytest, Node tests |
| `make test` / `make jstest` | Python / JavaScript tests only |
| `make fix` | auto-fix lint issues |
| `make site` | serve the website from `web/` on port 8080 (Codespaces opens it for you) |
| `make api` | run the FastAPI service; interactive docs at `/docs` |
| `make demo` | run the whole pipeline on synthetic data, no network needed |

## Workflow

```bash
git switch -c feat/short-description      # 1. one branch per change
# 2. edit code + add or update a test
make check                                # 3. must pass before you push
git add -p                                # 4. review what you stage
git commit -m "Add stale-data banner to dashboard"
git push -u origin feat/short-description # 5. push the branch
gh pr create --fill                       # 6. open a pull request (or use the GitHub UI)
```

CI runs on every pull request. Merge when it is green (squash merge keeps `main` tidy), then
delete the branch and `git switch main && git pull` before starting the next change.

## Conventions

- **Tests with every change.** Python tests live in `tests/`, JavaScript tests in
  `tests/js/` (`node --test`). Pure functions are easiest to test; keep logic out of
  UI code where possible (see `web/planner-core.js` vs `web/planner.js`).
- **Leakage.** Model features for hour *t* may only use prices up to *t − 24 h*. If you add a
  feature, extend `tests/test_core.py::test_features_have_no_same_day_leakage`.
- **Data licences.** Only CC BY market data is published; the pipeline enforces it
  (`data.require_open_license`). Do not add data sources without checking their licence.
- **Secrets** never go in the repository. Use environment variables (see `.env.example`).
- Commit messages: imperative mood, first line under ~70 characters ("Add …", "Fix …").

## Where things are

```
src/gridpulse/   pipeline, features, models, backtest, risk, optimiser (Python)
web/             website: pages + *-core.js logic (tested in Node)
api/             Vercel serverless functions
tests/           pytest + tests/js
config/          settings.yaml (markets, weather points, model parameters)
data/, artifacts/, reports/, web/data/   written by the daily pipeline — do not edit by hand
```
