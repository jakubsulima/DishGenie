"""Run Gradle with one delayed retry for Maven Central HTTP 429 downloads only."""

import re
import subprocess
import sys
import time

MAVEN_RATE_LIMIT = re.compile(
    r"Could not (?:GET|HEAD) ['\"]https://repo\.maven\.apache\.org/maven2/.*"
    r"Received status code 429\b"
)


def run_once(command):
    with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                          text=True, encoding="utf-8", errors="replace", bufsize=1) as process:
        rate_limited = False
        for line in process.stdout:
            print(line, end="", flush=True)
            rate_limited = rate_limited or bool(MAVEN_RATE_LIMIT.search(line))
        return process.wait(), rate_limited


def run_with_retry(command, execute=run_once, sleep=time.sleep):
    code, rate_limited = execute(command)
    if code != 0 and rate_limited:
        print("::warning::Maven Central rejected a dependency download with HTTP 429. "
              "Waiting 60 seconds before one retry.", flush=True)
        sleep(60)
        code, _ = execute(command)
    return code


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit("Usage: gradle_ci.py COMMAND [ARGUMENT ...]")
    sys.exit(run_with_retry(sys.argv[1:]))
