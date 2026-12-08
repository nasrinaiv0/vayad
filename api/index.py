"""Vercel Python function serving the same ASGI app as local uvicorn."""
import logging

from services.api.main import app as app

logger = logging.getLogger("vayad.http")
if not logger.handlers:
    logger.addHandler(logging.StreamHandler())
logger.propagate = False
