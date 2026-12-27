# Premium invoice templates and page art

The two buttons make different requests. **Create with AI** asks a text model for a small JSON design. **Add a background** asks for a picture after the person chooses a design. Vayad draws the invoice, including all words, numbers and totals. A model never supplies executable markup, a PDF or financial data.

## Server settings

Set one exact model ID per setting. Clients cannot choose providers or override price or privacy limits. The values below are server configuration, never API keys.

| Setting | Current selection | Effect |
| --- | --- | --- |
| `VAYAD_OPENROUTER_TEMPLATE_MODEL` | `z-ai/glm-5.3:free` | One template request. A zero ceiling on input, output and per-request pricing. If the provider declines, times out or returns invalid data, show the built-in collection. |
| `VAYAD_OPENROUTER_IMAGE_MODEL` | `google/gemini-3.1-flash-lite-image` | One separately requested, billed background. The existing Premium check, monthly limit, topic check and owner switches still apply. |
| `VAYAD_OPENROUTER_MODELS` | Existing shared selection | Aries help, chat and the background topic check. Only used for template generation if the dedicated override is absent or empty. |

A missing override restores the shared route, which may cost money. A malformed override disables AI template generation without contacting a provider. Use the design switch to turn generation off. Changing an environment variable takes effect on the next deployment of a revision that reads it.

## Model choices

The layout choices below support JSON responses and appear on OpenRouter’s zero-retention endpoint list. Only the suffix `:free` in the exact selected ID has zero listed token prices. Free capacity has rate limits. No paid model is retried when a free request fails.

| Vector template model | Role |
| --- | --- |
| `z-ai/glm-5.3:free` | Free selection with low reasoning effort. Only the final JSON is requested. |
| `mistralai/mistral-nemo` | Low-cost paid alternative for design specifications. |
| `google/gemini-3.1-flash-lite` | Paid Gemini text generation. |
| `openai/gpt-oss-20b` | Paid open-weight alternative. |

The background models below accept a text request for one portrait image. The server takes inline image bytes only. It never follows returned links. It checks dimensions and format, strips metadata, fits the art to A4 and softens the center to protect text contrast. A failed picture never changes the selected vector template or starts a second paid request.

| Image models | Parameters |
| --- | --- |
| `google/gemini-3.1-flash-lite-image`, `google/gemini-3.1-flash-image`, `google/gemini-3-pro-image` | 3∶4, 1K and one image |
| `google/gemini-nano-banana-2.1`, `google/gemini-nano-banana-3` | 3∶4, 1K and one image |
| `microsoft/mai-image-2.7-flash` | 3∶4 and one image. The endpoint chooses the resolution. |
| `krea/krea-2-medium-turbo` | 3∶4 and 1K. The endpoint makes one image without a count field. |

All requests deny provider data collection and require ZDR. See [OpenRouter’s retention terms](https://openrouter.ai/docs/guides/privacy/zero-data-retention) for its exceptions. Only style inputs and a validated description go into the design brief. The server limits vector commands, colors, shape coordinates and layout zones. Vayad saves the validated design and optional WebP with the selected invoice, then draws them in the PDF alongside the invoice data. A plan must authorize the corresponding operation.

## Verification and rollback

On 27 December 2026 Codex compared the [text catalog](https://openrouter.ai/api/v1/models), [ZDR endpoints](https://openrouter.ai/api/v1/endpoints/zdr) and [image catalog](https://openrouter.ai/api/v1/images/models). Recheck each image model at `/api/v1/images/models/{author}/{slug}/endpoints`. Prices per image and per token cannot be compared without a token count. Listing a model proves neither account access nor output quality. Check [price filters](https://openrouter.ai/docs/guides/routing/provider-selection) and [rate limits](https://openrouter.ai/docs/api/reference/limits) before changing the selection.

Run the following from the repository root with the locked dependencies. The tests substitute provider replies and use the real validation, image preparation, saved invoice schema and PDF renderer.

```sh
uv run --locked pytest -q services/api/tests/test_designs.py services/api/tests/test_design_backgrounds.py services/api/tests/test_template_artifact.py services/api/tests/test_design_pdf.py services/api/tests/test_plan_access.py
```

For a separately authorized provider check, use a synthetic Premium account, opt in and generate a design. Confirm the returned source, the single free model ID and zero charge in the provider usage record. Request a background only with an approved image budget. Save, reopen and check the downloaded PDF against the original amounts. Verify that Free and signed-out users cannot request AI work. Never post credentials or customer records in a review.

The previous deployment ignores the new variable. A rollback to that revision uses the earlier paid shared setting. To prevent that expense, switch off designs before rolling back. No migration is needed for this change.
