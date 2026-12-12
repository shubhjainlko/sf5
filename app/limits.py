"""Enforce byte limits before request parsing."""

from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send


class RequestBodyLimit:
    def __init__(self, app: ASGIApp, api_prefix: str, csv_paths: set[str], csv_bytes: int, json_bytes: int):
        self.app = app
        self.api_prefix = api_prefix + "/"
        self.csv_paths = csv_paths
        self.csv_bytes = csv_bytes
        self.json_bytes = json_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if (scope["type"] != "http" or scope["method"] != "POST" or not scope["path"].startswith(self.api_prefix)):
            await self.app(scope, receive, send)
            return

        is_csv = scope["path"].rstrip("/") in self.csv_paths
        limit = self.csv_bytes if is_csv else self.json_bytes
        body = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            chunk = message.get("body", b"")
            if len(body) + len(chunk) > limit:
                code = "CSV_LIMIT_EXCEEDED" if is_csv else "REQUEST_TOO_LARGE"
                response = JSONResponse(status_code=413, content={"error": {"code": code,
                                        "message": f"The request body exceeds {limit} bytes."}})
                await response(scope, receive, send)
                return
            body.extend(chunk)
            if not message.get("more_body", False):
                break

        payload = bytes(body)
        del body
        delivered = False

        async def bounded_receive() -> Message:
            nonlocal delivered
            if delivered:
                return await receive()
            delivered = True
            return {"type": "http.request", "body": payload, "more_body": False}

        await self.app(scope, bounded_receive, send)
