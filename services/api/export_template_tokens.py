"""Generate stylesheet from the same registry used for PDF rendering."""
from pathlib import Path

from .templates import registry

output = "/* Generated from contracts/templates/designs.json. Do not edit. */\n"
output += "".join(
    f".{template_id}{{--invoice-accent:{design.accent};}}\n"
    for template_id, design in sorted(registry.designs.items())
)
Path("apps/web/src/template-tokens.css").write_text(output, encoding="utf-8")
