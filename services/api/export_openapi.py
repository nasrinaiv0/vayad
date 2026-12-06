import json
from pathlib import Path

from services.api.main import app

Path("contracts/openapi.json").write_text(
    json.dumps(app.openapi(), sort_keys=True, indent=2) + "\n", encoding="utf-8"
)
