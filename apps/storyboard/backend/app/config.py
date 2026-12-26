"""后端环境配置与路径约定"""
from pathlib import Path
import os

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
BACKEND_HOST = os.getenv("BACKEND_HOST", "127.0.0.1")
BACKEND_PORT = int(os.getenv("BACKEND_PORT", "29471"))
WORKSPACE_DIR = Path(os.getenv("WORKSPACE_DIR", str(ROOT_DIR / "workspace"))).resolve()
FRONTEND_DIST_DIR = Path(os.getenv("FRONTEND_DIST_DIR", str(ROOT_DIR / "frontend" / "dist"))).resolve()

AUTH_ENABLED = os.getenv("AUTH_ENABLED", "false").lower() in ("1", "true", "yes", "on")
API_TOKEN = os.getenv("API_TOKEN", "")
BASIC_AUTH_USER = os.getenv("BASIC_AUTH_USER", "admin")
BASIC_AUTH_PASS = os.getenv("BASIC_AUTH_PASS", "")
