"""轻量鉴权依赖（默认关闭，Server-Ready 预留）"""
import base64
import secrets
from fastapi import Header, HTTPException, status
from . import config


async def verify_auth(authorization: str | None = Header(default=None)) -> None:
    """当 AUTH_ENABLED=true 时校验 Bearer Token 或 Basic Auth。"""
    if not config.AUTH_ENABLED:
        return

    if not authorization:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="缺少 Authorization 请求头",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if authorization.startswith("Bearer "):
        token = authorization[7:].strip()
        if config.API_TOKEN and secrets.compare_digest(token, config.API_TOKEN):
            return
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Bearer Token 无效")

    if authorization.startswith("Basic "):
        try:
            decoded = base64.b64decode(authorization[6:].strip()).decode("utf-8")
            user, password = decoded.split(":", 1)
        except Exception:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Basic Auth 格式无效")
        if (
            config.BASIC_AUTH_PASS
            and secrets.compare_digest(user, config.BASIC_AUTH_USER)
            and secrets.compare_digest(password, config.BASIC_AUTH_PASS)
        ):
            return
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="账号或密码错误")

    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="不支持的鉴权方式")
