from django.http import JsonResponse


class AccessTokenMiddleware:
    """Optional local access token gate.

    If settings.accessToken is empty, auth is disabled (local-first default).
    Health and static SPA routes remain open.
    """

    OPEN_PREFIXES = (
        "/api/health",
    )

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        path = request.path or ""
        if not path.startswith("/api/"):
            return self.get_response(request)
        if any(path.startswith(p) for p in self.OPEN_PREFIXES):
            return self.get_response(request)

        try:
            from .storage import read_settings

            token = str((read_settings() or {}).get("accessToken") or "").strip()
        except Exception:
            token = ""

        if not token:
            return self.get_response(request)

        provided = (
            request.headers.get("X-Access-Token")
            or request.META.get("HTTP_X_ACCESS_TOKEN")
            or request.GET.get("accessToken")
            or ""
        ).strip()
        if provided != token:
            return JsonResponse({"success": False, "message": "未授权：请提供有效访问令牌"}, status=401)
        return self.get_response(request)
