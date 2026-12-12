.PHONY: setup train evaluate test lint typecheck run-api run-ui build-ui

ifeq ($(OS),Windows_NT)
  SYS_PYTHON ?= python
  ifneq ($(filter sh sh.exe bash bash.exe,$(notdir $(SHELL))),)
    VENV_PYTHON := .venv/Scripts/python.exe
  else
    VENV_PYTHON := .venv\Scripts\python.exe
  endif
else
  SYS_PYTHON ?= python3
  VENV_PYTHON := .venv/bin/python
endif

setup:
	$(SYS_PYTHON) -m venv .venv
	$(VENV_PYTHON) -m pip install -r requirements-dev.txt
	npm --prefix frontend ci

train:
	$(VENV_PYTHON) -m ml.train

evaluate:
	$(VENV_PYTHON) -m ml.evaluate

test:
	$(VENV_PYTHON) -m pytest -v --tb=short

lint:
	$(VENV_PYTHON) -m ruff check .

typecheck:
	$(VENV_PYTHON) -m mypy ml db backend
	npm --prefix frontend run typecheck

run-api:
	$(VENV_PYTHON) -m uvicorn backend.main:app --host 127.0.0.1 --port 8000

run-ui:
	npm --prefix frontend run dev -- --host 127.0.0.1 --port 5173

build-ui:
	npm --prefix frontend run build
