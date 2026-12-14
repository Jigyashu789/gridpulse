# Common commands. Run `make help` to list them.
.PHONY: help test lint fix jstest check site api demo

help:            ## list commands
	@grep -E '^[a-z]+:.*##' Makefile | sed 's/:.*##/\t/'

test:            ## Python tests
	pytest -q

jstest:          ## JavaScript tests (optimiser, capacity, assistant)
	node --test tests/js/*.test.mjs

lint:            ## style and error checks
	ruff check .

fix:             ## auto-fix what ruff can
	ruff check . --fix

check: lint test jstest   ## everything CI runs

site:            ## serve the website at http://localhost:8080
	python -m http.server -d web 8080

api:             ## run the REST API at http://localhost:8000/docs
	uvicorn gridpulse.api.main:app --reload --port 8000

demo:            ## run the pipeline on synthetic data (no network)
	gridpulse demo
