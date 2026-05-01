import os
import sys
from pathlib import Path


def runtime_root() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent.parent


def runtime_web_dist_dir() -> Path:
    if getattr(sys, "frozen", False):
        meipass = getattr(sys, "_MEIPASS", None)
        if meipass:
            return Path(meipass) / "web" / "dist"
    return runtime_root() / "web" / "dist"


def prepare_env() -> None:
    root = runtime_root()
    data_dir = root / "data"
    web_dist_dir = runtime_web_dist_dir()
    data_dir.mkdir(parents=True, exist_ok=True)

    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "gitmanager.settings")
    os.environ.setdefault("GITMANAGER_DATA_DIR", str(data_dir))
    os.environ.setdefault("GITMANAGER_WEB_DIST_DIR", str(web_dist_dir))


def main() -> None:
    prepare_env()
    from django.core.wsgi import get_wsgi_application
    from waitress import serve

    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "8050"))
    print(f"[HuazeGitManager] 服务启动中: http://{host}:{port}")
    print(f"[HuazeGitManager] 数据目录: {os.environ.get('GITMANAGER_DATA_DIR')}")
    print(f"[HuazeGitManager] 前端目录: {os.environ.get('GITMANAGER_WEB_DIST_DIR')}")
    serve(get_wsgi_application(), host=host, port=port)


if __name__ == "__main__":
    main()
