"""Boot one disposable CI simulator within a time limit, restarting it once if it stalls.

Only a stalled boot is retried. A real error, or a second stall, fails the job. Tests never retry.
"""
import subprocess
import sys
from collections.abc import Callable

SHUTDOWN_SECONDS = 90
# A first boot on a fresh runner can take minutes while iOS migrates its data.
READY_SECONDS = 450
Runner = Callable[[list[str], int], None]


def run(command: list[str], timeout: int) -> None:
    subprocess.run(command, check=True, timeout=timeout)


def boot(udid: str, runner: Runner = run) -> None:
    for attempt in (1, 2):
        try:
            # bootstatus -b also boots the device when it is shut down.
            runner(["xcrun", "simctl", "bootstatus", udid, "-b"], READY_SECONDS)
            return
        except subprocess.TimeoutExpired:
            if attempt == 2:
                raise
            print("::warning::The simulator stalled while starting. Restarting it once.", flush=True)
            runner(["xcrun", "simctl", "shutdown", udid], SHUTDOWN_SECONDS)


if __name__ == "__main__":
    boot(sys.argv[1])
