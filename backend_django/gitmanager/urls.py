from pathlib import Path

from django.conf import settings
from django.http import FileResponse, Http404
from django.urls import include, path, re_path

urlpatterns = [
    path("api/", include("api.urls")),
    re_path(r"^(?!api/)(?P<path>.*)$", lambda request, path="": serve_frontend(request, path)),
]


def serve_frontend(request, path=""):
    web_dist_dir = Path(settings.WEB_DIST_DIR).resolve()
    index_file = web_dist_dir / "index.html"

    safe_path = (path or "").lstrip("/")
    if safe_path:
        candidate = (web_dist_dir / safe_path).resolve()
        if str(candidate).startswith(str(web_dist_dir)) and candidate.exists() and candidate.is_file():
            return FileResponse(open(candidate, "rb"))

    if index_file.exists():
        return FileResponse(open(index_file, "rb"))
    raise Http404("前端资源未构建，请先执行 npm --prefix web run build")
