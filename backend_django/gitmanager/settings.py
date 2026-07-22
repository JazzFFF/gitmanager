from pathlib import Path
import os

BASE_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BASE_DIR.parent
DATA_DIR = Path(os.environ.get("GITMANAGER_DATA_DIR", ROOT_DIR / "data")).resolve()
WEB_DIST_DIR = Path(os.environ.get("GITMANAGER_WEB_DIST_DIR", ROOT_DIR / "web" / "dist")).resolve()

SECRET_KEY = "django-insecure-huaze-git-manager-local-only"
DEBUG = True
ALLOWED_HOSTS = ["*"]

INSTALLED_APPS = [
    "django.contrib.contenttypes",
    "django.contrib.staticfiles",
    "api.apps.ApiConfig",
]

MIDDLEWARE = [
    "django.middleware.common.CommonMiddleware",
    "api.middleware.AccessTokenMiddleware",
]

ROOT_URLCONF = "gitmanager.urls"
TEMPLATES = []
WSGI_APPLICATION = "gitmanager.wsgi.application"

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": DATA_DIR / "app.db",
    }
}

LANGUAGE_CODE = "zh-hans"
TIME_ZONE = "Asia/Shanghai"
USE_I18N = True
USE_TZ = True

STATIC_URL = "/static/"
STATICFILES_DIRS = [WEB_DIST_DIR / "assets"] if (WEB_DIST_DIR / "assets").exists() else []
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
