from django.apps import AppConfig


class ApiConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "api"

    def ready(self):
        import os
        import sys

        # Skip Django autoreloader parent process to avoid double scheduler
        if "runserver" in sys.argv and os.environ.get("RUN_MAIN") != "true":
            return
        try:
            from .scheduler_loop import start_scheduler_loop

            start_scheduler_loop()
        except Exception:
            pass
