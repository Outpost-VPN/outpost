# Design QA

**Source visual truth paths**

- `/Users/fedor/.codex/generated_images/01a02139-c102-72b0-a313-856d9110fb60/exec-09a54874-f098-45f8-bc2b-bad5c8f4bace.png`
- `/Users/fedor/.codex/generated_images/01a02139-c102-72b0-a313-856d9110fb60/exec-ff66a965-54f0-473b-b418-6a5f34017d3c.png`
- `/Users/fedor/.codex/generated_images/01a02139-c102-72b0-a313-856d9110fb60/exec-8b557aa7-d129-4000-a77a-1225e6ca2fa5.png`

**Implementation evidence**

- Local route: `http://127.0.0.1:4173/`
- Section-stack screenshot: `/Users/fedor/.codex/visualizations/2026/08/20/01a02139-c102-72b0-a313-856d9110fb60/outpost-final-qa/implementation-section-stack.jpg`
- Focused comparisons:
  - `/Users/fedor/.codex/visualizations/2026/08/20/01a02139-c102-72b0-a313-856d9110fb60/outpost-final-qa/comparison-first.jpg`
  - `/Users/fedor/.codex/visualizations/2026/08/20/01a02139-c102-72b0-a313-856d9110fb60/outpost-final-qa/comparison-second.jpg`
  - `/Users/fedor/.codex/visualizations/2026/08/20/01a02139-c102-72b0-a313-856d9110fb60/outpost-final-qa/comparison-third.jpg`

**Viewport and normalization**

- Browser CSS viewport: 1280 × 720.
- Browser device pixel ratio: 2; browser screenshots were normalized to 1280 × 720 pixels by the capture API.
- Source canvases: 864 × 1821, 864 × 1821, and 816 × 1928 pixels.
- Each source canvas and its matching three 1280 × 720 implementation captures were placed in the same 2220 × 2160 comparison image. The source was proportionally fitted to a 900 × 2160 column; the implementation captures were stacked without resampling in a 1280 × 2160 column.
- State: English, desktop, light theme, default/closed disclosures.

**Full-view comparison evidence**

- The three focused comparison images together cover all nine primary chapters in source order. A section stack was used as the stable full-view artifact because the browser's stitched `fullPage` capture repeated lazy-loaded regions while the DOM contained exactly ten unique top-level sections.
- The final implementation preserves the source's alternating warm-white/cobalt rhythm, editorial serif hierarchy, compact sans-serif supporting copy, real 3D product imagery, and chapter separation.

**Focused region comparison evidence**

- Hero/install/synchronization: `comparison-first.jpg`.
- Heavy blocking/MCP/clients: `comparison-second.jpg`.
- Comparison/trust/FAQ: `comparison-third.jpg`.
- These focused comparisons were necessary because headings, protocol labels, product cards, and FAQ affordances were not readable in a single reduced full-page screenshot.

**Required fidelity surfaces**

- Fonts and typography: Georgia/Times editorial display stack and the system sans stack reproduce the source hierarchy and optical contrast. Final wrapping is two lines in the hero and compact in the heavy-blocking and client chapters.
- Spacing and layout rhythm: final desktop composition follows the source's asymmetric two-column sections, broad chapter padding, alternating backgrounds, and separated AI, clients, comparison, trust, and FAQ chapters.
- Colors and visual tokens: a single cobalt token, deep ink, warm paper, restrained borders, and white-on-blue supporting copy match the visible source palette without gradients.
- Image quality and asset fidelity: all primary visuals are generated WebP assets based on the selected designs and the real Outpost brand mark. No placeholder art, CSS drawings, custom SVG illustrations, emoji, or text-glyph icons remain.
- Copy and content: installation uses the provider Post-install/cloud-init field, Linux knowledge is explicitly not required, Hysteria 2 and Xray remain two independent paths, MCP is confirmation-gated, supported operating systems are listed, and comparison copy stays deliberately short.

**Comparison history**

1. Initial comparison found three P2 issues: the hero title wrapped into four narrow lines, the clients chapter was centered instead of using the source's left-copy/right-visual structure, and comparison/trust headings drifted to centered alignment. The hero grid and type scale were adjusted; clients became an asymmetric two-column chapter; comparison and trust headings were returned to start alignment.
2. The revised comparison confirmed the major proportions and chapter hierarchy. A final asset-integrity pass removed a CSS-drawn QR mark and decorative text glyphs, leaving only real bitmap assets and native disclosure markers.
3. The post-fix comparison images listed above show no remaining actionable P0, P1, or P2 mismatches.

**Primary interactions tested**

- Install Post-install URL copy button changes from `Copy` to `Copied`.
- FAQ disclosure opens and exposes its answer.
- Language menu exposes all four locale routes.
- Russian renders with `lang="ru"`; Persian renders with `lang="fa"` and `dir="rtl"`.
- All production images used in the inspected sections decode at their declared natural size.

**Console errors checked**

- Browser development log: empty.

**Findings**

- No actionable P0, P1, or P2 findings remain.

**Follow-up polish**

- P3: a dedicated mobile browser capture was not available from the active in-app browser viewport. Responsive breakpoints and overflow controls were reviewed in CSS, but the 390 px visual should be rechecked when a viewport override is available.

**Implementation checklist**

- [x] Match all three selected visual groups.
- [x] Preserve semantic, indexable HTML.
- [x] Verify interactions and localized directionality.
- [x] Run typecheck, production build, and tests.
- [x] Keep the final local preview open.

final result: passed
