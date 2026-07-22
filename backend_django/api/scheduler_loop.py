import threading
import time

_started = False
_lock = threading.Lock()


def start_scheduler_loop():
    global _started
    with _lock:
        if _started:
            return
        _started = True

    def loop():
        # Delay startup so Django finishes booting
        time.sleep(3)
        last_global_run_at = 0.0
        while True:
            try:
                from .services import execute_auto_pull, execute_global_interval_pull
                from .storage import read_settings

                settings = read_settings()
                # Always evaluate per-repo schedules
                execute_auto_pull(only_due=True, record_history=False)

                if settings.get("autoPullEnabled"):
                    interval = max(int(settings.get("intervalMinutes") or 60), 1) * 60
                    now = time.time()
                    if now - last_global_run_at >= interval:
                        execute_global_interval_pull()
                        last_global_run_at = now
            except Exception:
                pass
            time.sleep(30)

    threading.Thread(target=loop, name="huaze-scheduler", daemon=True).start()
