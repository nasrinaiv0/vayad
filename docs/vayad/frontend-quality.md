# Vayad frontier frontend engineering mandate

## Frontend ownership

Codex owns the design, implementation, optimization, debugging and validation of Vayad across web, Apple and Android. Follow [AGENTS.md](../../AGENTS.md) and [the frontend instructions](../../CLAUDE.md). Use approved references, shared tokens and real runtime screenshots. Record the executor, measured results and remaining gaps. Keep paid services and provider changes subject to owner authorization.

## Visual contract
Use approved adaptive frosted minimalism: obsidian dark surfaces, ivory/light surfaces, yellow accent as a provisional token, subtle glass refraction and translucent elevated controls. Crisp financial data on opaque high-contrast surfaces. Avoid thick borders, excessive card nesting, decorative glows, noisy gradients and redundant labels. Use an accessible text alternative to every color-coded status. Use the approved white Dispatch plane with its yellow offset in the web and packaged Android interface. Preserve the original store assets.

**No borders (owner direction, 14 December 2026).** Cards, lists, menus, chips, banners, the composer and avatars have no outline. Surfaces separate by tone (canvas, `--surface`, `--surface-2`, `--surface-3`), and fields are filled (`--surface-2`) rather than outlined. Selected chips and tiles use an accent tint, not a ring. Still allowed: row separators inside a grouped list, keyboard focus rings, input focus and error states, chart and timeline lines, and outlines a third party requires (Google's sign-in button). Invoice template designs keep their own rules. Logo/icon pending; use a text-only Vayad wordmark and neutral temporary icon where necessary, never final brand assets.

Exactly five dock tabs (Home / Invoices / Templates / Automation / Clients) on every platform. No desktop or tablet sidebar. AI composer directly above centered dock, header profile left and search/settings right. App-owned dialogs center within usable viewport, trap focus, restore focus, dismiss safely, and accommodate keyboards. OS-native share/auth/permission dialogs are exempt from centering.

Use shared responsive tokens: 4/8/12/16/24/32 spacing scale, 12-16 mobile page gutters, approximately 16-22 card and 24-28 dialog radii, readable 14-17 body and 22-28 headings, tabular financial numerals. Validate contrast, localization, RTL, high contrast, Dynamic Type/text scaling and reduced motion/transparency. Minimum platform-appropriate touch target (aim 44pt iOS / 48dp Android). Progressive glass fallback must preserve hierarchy and legibility. Dock/composer must never obscure last list item, action, focus or keyboard.

### Boxes, placeholders and sizes (owner, 26 December 2026)

- **Text.** Reading text is 15 px, buttons and labels 13 to 14, second lines 13, and nothing is under 12. The papers, their small pictures and the film have sizes of their own. In CSS use `--action-size`, `--label-size` and `--caption-size`, not a number.
- **One look for every box.** A text field, picker, date and search field have the same height (44 px or more), corner, fill and inner space, and no border. Each has a label above it, unless it is a search box.
- **Placeholders.** A search box says "Search" and what, without dots: "Search invoices". Any other placeholder is an example of an answer, not an instruction and not the label again. It fits a screen 320 px wide.
- **Long content.** A long name wraps, a long invoice number may take two lines, and a list row marked with `longAmount()` puts its amount on a line of its own on a phone. No page scrolls sideways.
- **Proof.** `sizes.spec.ts` opens 20 pages and five sheets with the longest names, numbers and amounts at five screen sizes. Add a new page or sheet to its lists.

## Screen matrix
Home, invoices, invoice details, editor, templates, template preview, clients, client details, settings, help, centered account switcher, share panel and AI panel. Render all 13 in mobile 390x844, tablet 834x1194 and desktop 1440x1024 reference viewports, light and dark; also test 320px width, landscape, foldable/split-screen, keyboard, text zoom and native safe areas. Use the static concept archive as reference only: visual QA requires actual runtime screenshots at the exact head, not concept images. Earlier generated boards with sidebars are explicitly nonconforming. The reference archive is not published in this public repository.

## TypeScript frontend contract
Use React and TypeScript strict mode with a shared component library, CSS custom properties, logical properties, container queries, grid/flex layouts and progressive enhancement. Capacitor adapters for platform sharing, secure storage, biometrics, print and notifications. Share the typed client generated from the Python FastAPI/OpenAPI contract across web and native. Validate boundary payloads at runtime. Keep view-models and formatting separate from server-authoritative invoice calculations. Avoid duplicated UI, untyped bridges, unsafe HTML, needless dependencies and duplicated financial rules. Keep credentials and provider calls server-side. Pin supported stable dependencies and run typecheck, lint, unit/component and Playwright visual/interaction tests in isolation.

## Interaction and performance
Use restrained 120-280ms transitions, immediate press feedback, skeletons matched to content, stable list updates and streaming AI where supported. Reduced-motion and reduced-transparency alternatives are mandatory. Prefer shared components/tokens and progressive enhancement, lazy previews, pagination/virtualization, dynamic imports and efficient caching; avoid expensive continuous backdrop filters. Target representative 60fps motion; web field targets p75 LCP <=2.5s, INP <=200ms, CLS <=0.1. Measure rather than assert success.

## Review before owner approval
A separate reviewer is optional ([owner decision](../../AGENTS.md), 22 December 2026). Record who checked the candidate, with evidence and findings. Review frontend optimization, CSS reuse, padding, controls, fonts, alignment, density, accessibility, all viewports, scroll/keyboard handling, animation costs, dependency/security posture, and actual screenshot evidence. Resolve confirmed defects, rerun exact-head tests, and document unresolved issues. No fabricated review or evidence.

## Acceptance
Acceptance requires documented progress before commit, isolated sandbox verification, actual screenshots with named viewport/theme/route/commit, responsive and accessibility regression tests, native/browser coverage, and exact-head CI and applicable Vercel preview verification. No production deployment, merge or publication until separate authorization and required approvals.

## Historical progress and review record

The charter above supersedes older ownership and model assignments.
2026-12-06: repository and initial main commit e289cac514b24f4376b9332564f9575743ea239b verified. Recovered prepared frontend mandate; added strict TypeScript and Python API contract requirements. Official branding pending. No implementation, runtime screenshots or independent review; existing concepts are static reference only. Exact-head CI must be checked; missing checks are not a pass.

## Owner-directed update — 2026-12-07
Before commit: verified main `ca32719691c728922705444dd178bd7ff39367b6` and active draft PR #11 `c6e18a8933080af62e0433730054428f122f9270`. Owner explicitly selected Claude instead of Astra for frontend engineering and requested root CLAUDE.md. Scope: new root instructions, updated frontend role and independent-review language, plus an exact-branch Vercel automatic-deployment exclusion. Preserve approved designs and all original architecture, functional and security contracts. No application-code change or active-branch modification. Verify file contents, exact diff, CI and deployment status after publication; no runtime screenshot required for documentation-only changes. No merge, production action or paid execution.

## Responsibility update — 2026-12-07
The owner clarified Codex/Claude ownership. Read [the root agent charter](../../AGENTS.md) before implementation and [Claude's frontend instructions](../../CLAUDE.md) for frontend-specific guidance. This supersedes inconsistent older ownership wording, not the approved design, feature or safety requirements.

### Liquid glass (owner, 15 December)
Use the shared lens (`components/ui/LiquidGlass.tsx`) only on floating layers that content actually passes behind:
the bottom bar (dock pill, composer, + menu), Premium plan cards and Templates lock badges. Never add a rim; the
highlight is a soft sheen. Surfaces that carry text add a light blur for legibility. Liquid Glass off or reduced
transparency must give solid surfaces, and the bar must reserve its height so no content stays covered.
