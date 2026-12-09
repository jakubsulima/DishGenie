"""Validate the Actions dependency results used by the required PR check."""

import json
import os
import sys

ALWAYS_REQUIRED = {"changes", "secret-scan", "codeql-analysis"}
AREA_JOBS = {
    "frontend": {
        "frontend-lint", "frontend-build", "frontend-typecheck", "frontend-test",
        "frontend-e2e", "frontend-unused-code", "frontend-audit",
    },
    "backend": {
        "backend-compile", "backend-test", "backend-testcontainers", "backend-unused-code",
    },
    "compose": {"compose-validate"},
    "dockerfiles": {"dockerfile-lint"},
    "docker_backend": {"docker-images"},
    "docker_frontend": {"docker-images"},
}


def failures(needs):
    expected = set(ALWAYS_REQUIRED)
    errors = []
    outputs = needs.get("changes", {}).get("outputs", {})
    for area, jobs in AREA_JOBS.items():
        value = outputs.get(area)
        if value not in ("true", "false"):
            errors.append(f"changes: missing or invalid {area} classification")
        elif value == "true":
            expected.update(jobs)
    for name in sorted(expected - needs.keys()):
        errors.append(f"{name}: required job is missing from dependencies")
    for name, job in sorted(needs.items()):
        result = job.get("result")
        if result != "success" and (name in expected or result != "skipped"):
            errors.append(f"{name}: {result}; expected success" if name in expected
                          else f"{name}: {result}")
    return errors


def main():
    needs = json.loads(os.environ["NEEDS_JSON"])
    for name, job in sorted(needs.items()):
        print(f"{name}: {job.get('result', 'missing')}")
    errors = failures(needs)
    for error in errors:
        print(f"::error::{error}")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
