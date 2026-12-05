# Vayad frontier frontend engineering mandate

## Explicit GPT Astra directive (requested by product owner)
GPT Astra will maximize its potential in frontier coding to produce a high-quality frontend for Vayad. Use the strongest available authorized coding/reasoning capability to plan, implement and verify the frontend against the approved designs. This is a quality mandate, not a claim that a named model is available, invoked, benchmark-leading or guaranteed to pass. If GPT Astra is unavailable, disclose the limitation and seek approval for an alternative rather than silently substituting it. Do not add paid model calls, credentials, or provider changes merely to satisfy this directive.

## Visual contract
Use approved adaptive frosted minimalism: obsidian dark surfaces, ivory/light surfaces, yellow accent as a provisional token, subtle glass refraction and translucent elevated controls. Crisp financial data on opaque high-contrast surfaces. Avoid thick borders, excessive card nesting, decorative glows, noisy gradients and redundant labels. Use an accessible text alternative to every color-coded status. Logo/icon pending; use a text-only Vayad wordmark and neutral temporary icon where necessary, never final brand assets.

Exactly four dock tabs (Home / Invoices / Templates / Clients) on every platform. No desktop or tablet sidebar. AI composer directly above centered dock, header profile left and search/settings right. App-owned dialogs center within usable viewport, trap focus, restore focus, dismiss safely, and accommodate keyboards. OS-native share/auth/permission dialogs are exempt from centering.

Use shared responsive tokens: 4/8/12/16/24/32 spacing scale, 12-16 mobile page gutters, approximately 16-22 card and 24-28 dialog radii, readable 14-17 body and 22-28 headings, tabular financial numerals. Validate contrast, localization, RTL, high contrast, Dynamic Type/text scaling and reduced motion/transparency. Minimum platform-appropriate touch target (aim 44pt iOS / 48dp Android). Progressive glass fallback must preserve hierarchy and legibility. Dock/composer must never obscure last list item, action, focus or keyboard.

## Screen matrix
Home, invoices, invoice details, editor, templates, template preview, clients, client details, settings, help, centered account switcher, share panel and AI panel. Render all 13 in mobile 390x844, tablet 834x1194 and desktop 1440x1024 reference viewports, light and dark; also test 320px width, landscape, foldable/split-screen, keyboard, text zoom and native safe areas. Use the static concept archive as reference only: visual QA requires actual runtime screenshots at the exact head, not concept images. Earlier generated boards with sidebars are explicitly nonconforming. The reference archive is not published in this public repository.

## TypeScript frontend contract
Use React and TypeScript strict mode with a shared component library, CSS custom properties, logical properties, container queries, grid/flex layouts and progressive enhancement. Capacitor adapters for platform sharing, secure storage, biometrics, print and notifications. Share the typed client generated from the Python FastAPI/OpenAPI contract across web and native. Validate boundary payloads at runtime. Keep view-models and formatting separate from server-authoritative invoice calculations. Avoid duplicated UI, untyped bridges, unsafe HTML, needless dependencies and duplicated financial rules. Keep credentials and provider calls server-side. Pin supported stable dependencies and run typecheck, lint, unit/component and Playwright visual/interaction tests in isolation.

## Interaction and performance
Use restrained 120-280ms transitions, immediate press feedback, skeletons matched to content, stable list updates and streaming AI where supported. Reduced-motion and reduced-transparency alternatives are mandatory. Prefer shared components/tokens and progressive enhancement, lazy previews, pagination/virtualization, dynamic imports and efficient caching; avoid expensive continuous backdrop filters. Target representative 60fps motion; web field targets p75 LCP <=2.5s, INP <=200ms, CLS <=0.1. Measure rather than assert success.

## Independent review instruction
Request an independent Claude Opus 5.5 review if that exact model is available and authorized; otherwise report the reviewer/model actually available and ask before substitution. Review frontend optimization, CSS reuse, padding, controls, fonts, alignment, density, accessibility, all viewports, scroll/keyboard handling, animation costs, dependency/security posture, and actual screenshot evidence. Resolve confirmed defects, avoid reviewer self-approval, rerun exact-head tests, and document unresolved issues. No fabricated review or evidence.

## Acceptance
No app code in this planning PR. Before a future implementation PR can be ready: documented progress before commit, isolated sandbox verification, actual screenshots with named viewport/theme/route/commit, responsive and accessibility regression tests, native/browser coverage, and exact-head CI and applicable Vercel preview verification. No production deployment, merge or publication until separate authorization and required approvals.

## Progress and review record
2026-12-06: repository and initial main commit e289cac514b24f4376b9332564f9575743ea239b verified. Recovered prepared frontend mandate; added strict TypeScript and Python API contract requirements. Official branding pending. No implementation, runtime screenshots or independent review; existing concepts are static reference only. Exact-head CI must be checked; missing checks are not a pass.
