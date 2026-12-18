<div align="center">
  <img src="./docs/assets/hero-banner.svg" alt="OIC Compare: Visual Explorer and Semantic Diff Tool for Oracle Integration Cloud" width="100%" />
</div>

<p align="center">
  <strong>Explore, visualize, compare, analyze, and document Oracle Integration Cloud (OIC Gen3 and Gen2) archives directly in your browser.</strong>
</p>

<p align="center">
  <a href="#quick-start">Quick Start</a> •
  <a href="#how-to-use-oic-compare">How to Use</a> •
  <a href="#visual-comparison-and-walkthrough">Visual Flow &amp; Walkthrough</a> •
  <a href="#reports-and-exports">Offline Reports</a> •
  <a href="#architecture">Architecture</a> •
  <a href="#security-and-privacy">Security</a> •
  <a href="#deployment-guide">Deployment</a>
</p>

---

## What is OIC Compare?

**OIC Compare** is a local-first web application built for Oracle Integration Cloud developers, architects, and release managers.

When you export an `.iar`, `.car`, or `.par` file from Oracle Integration Cloud, it is a nested ZIP archive containing dozens of XML, XSLT, JCA, WSDL, XSD, DVM, JSON, and properties files. Reviewing what changed between two versions or between DEV, TEST, and PROD normally requires either logging into multiple Oracle consoles or manually digging through raw XML files filled with generated IDs and export timestamps.

OIC Compare solves that problem in one place:

- **Open a single archive** to inspect the complete integration flow, connections, mappings, schemas, lookups, business identifiers, and source files without needing access to an Oracle environment.
- **Compare two archives** (IAR vs IAR, CAR vs CAR, PAR vs PAR, version vs version, or environment vs environment) to see real functional changes clearly separated from export noise.
- **Visualize the flow** with nested Scope, Loop, Parallel, Switch, and Fault Handler containers, jump diff-by-diff with an animated highlight border, or run a node-by-node execution walkthrough.
- **Generate standalone offline HTML reports** (plus PDF/Print, Markdown, Excel, CSV, JSON, SVG, and 2x PNG) that you can attach to change requests, peer reviews, and migration sign-off tickets.

Everything runs **100% locally in your browser** inside a Web Worker. Customer archives are never uploaded to any external server.

---

## Supported OIC Formats and Artifacts

| Format | Scope | What OIC Compare Parses |
| :--- | :--- | :--- |
| **`.iar`** | Individual Integration Archive (Gen3 & Gen2) | `PROJECT-INF/project.xml`, `.bpel`, `.xsl` / `.xslt`, `.jca`, `.wsdl`, `.xsd`, JSON schemas, `.dvm`, `.js`, `appinstances/*.xml`, `expr.properties`, `ics_project_attributes.properties`, tracking variables |
| **`.car`** | OIC Gen3 Project Archive | `project.json`, shared project connections (`connections/*.json`), lookups, schedules, and every nested `.iar` integration inside the project |
| **`.par`** | Legacy Package Archive | Package metadata plus nested `.iar` integrations and shared artifacts |

### Deep Extraction Details

OIC Compare reads real Oracle archive structures rather than generic placeholder XML:

- **Orchestration & Flow Control:** Triggers, Adapter Invokes, XSLT Mappers, Stage File actions (Read, Write, Read in Chunks, Unzip, Encrypt, List), Assign/Stitch variables, Switch conditions (`when` / `otherwise`), For-Each (`<for>` and `<forEach>`) and While loops, Parallel branches, nested Scopes, Fault Handlers (`catch` / `catchAll` / `throw` / `rethrow`), Child Integration calls, JavaScript library calls, Wait, Logger, Notifications, and Reply steps.
- **Adapter & Endpoint Metadata (`.jca`):** HTTP method (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`), Resource URI, security policy, request/response media types, sample JSON payloads, and Stage File/FTP directory and file expression properties (`expr.properties`).
- **Business Identifiers:** Tracking variables parsed from `<trackingVariableGroup>` / `<trackingVariable>`.
- **XSLT & XPath Mappings:** Extracts target fields, source paths, XPath expressions, transformation functions, DVM lookup calls, conditional mappings, defaults, and constants while skipping Oracle UI metadata (`<oracle-xsl-mapper:schema>`) and generated `xml:id` noise.
- **Honest Limitations:** Every archive entry is tracked. If an archive contains unsupported binary formats or unparsed entries, OIC Compare lists them clearly and never claims two archives are identical when parts could not be analyzed.

---

## Visual Comparison and Walkthrough

OIC Compare separates **finding differences** from **walking through runtime execution** so each tool has one clear job.

<div align="center">
  <img src="./docs/assets/visual-modes-flow.svg" alt="Difference Finder and Node-by-Node Flow Walkthrough" width="100%" />
</div>

### Six Visual Canvas Modes

| Mode | Purpose |
| :--- | :--- |
| **Combined** | Single diagram showing the updated flow with removed steps spliced back into their exact original container, color-coded by status (`+ Added`, `- Removed`, `~ Changed`, `Renamed`, `Moved`). |
| **Side-by-Side** | Synchronized pan-and-zoom comparison of Original vs Updated. In Top-to-Bottom layout the diagrams sit left and right; in Left-to-Right layout they stack cleanly top and bottom so wide flows never feel squished. |
| **Old Flow** | Clean view of the Original (baseline) archive on its own. |
| **New Flow** | Clean view of the Updated (target) archive on its own. |
| **Overlay** | Single aligned layout with a smooth `0%` to `100%` morph slider to fade between Old Flow and New Flow in place without misaligned overlaps. |
| **Walkthrough** | Independent node-by-node execution simulator on the clean integration flow. Choose any **Switch** route condition, watch **Parallel** branches run together, step inside nested **Scopes** and **Loops**, or toggle **Simulate Fault Path**. Only the incoming dashed wire arriving at the current step animates. |

### Difference Finder Controls

In **Combined** and **Side-by-Side** modes, the bottom **Difference Finder** bar lists every real activity change in flow order:

- Click **Next Diff** (or **Prev**) to pan straight to each change.
- Only the currently focused change gets an **animated rotating dashed border** around the card or container (on both panes in Side-by-Side view), while all other cards remain calm and easy to read.
- Toggle **Highlight Changes** to emphasize all modified steps at once, **Focus** to dim unrelated nodes, **Top to Bottom / Left to Right** to flip orientation, or **Expand / Collapse** to fold nested Scopes and Loops.
- Click any node at any time to open the **Right Inspector** showing all adapter properties, formatted JSON sample payloads, What Changed before/after values, and exact XML source lines.

---

## Other Workspace Views

1. **Summary:** The default view after comparing two archives. Shows the overall verdict, change counts, high-risk alerts, every diff card with Before/After values, and one-click **Download HTML Report** and **View Flow Diagram** buttons.
2. **Field Mappings:** Dedicated XSLT and XPath comparison table grouped by mapper. Filter by added, removed, or modified fields, inspect lookup references, default values, and XPath function changes. Static analysis limitations are clearly noted when full semantic equivalence cannot be proven statically.
3. **Code Diff:** Side-by-side and inline syntax-highlighted XML, XSLT, JSON, WSDL, XSD, DVM, and JavaScript comparison with word-level diff highlighting, jump-to-change navigation, and toggleable Original vs Normalized views.
4. **Connections & Dependencies:** Interactive architecture view showing relationships across integrations, connections, lookups, schemas, child integrations, and shared project resources. Clearly distinguishes **Confirmed** references from **Inferred** impact.
5. **All Files (Archive Explorer):** Full folder tree of every file inside both archives with SHA-256 hashes, file sizes, parse status, and a built-in read-only source viewer.

---

## Reports and Exports

Click **Download Report** in the top bar (or open the full **Report Builder**) to export documentation tailored to your audience:

- **Standalone Interactive HTML Report:** Works 100% offline with zero external scripts or network calls. Includes an executive summary, interactive search and severity filters, embedded SVG flow diagrams, before/after property tables, syntax-highlighted source diffs, archive SHA-256 hashes, comparison rules used, and any analysis limitations.
- **Redaction Modes:** Choose `Secrets Masked` (default, masks tokens, passwords, private keys, and sensitive credentials), `Strict Enterprise` (also masks internal hostnames, emails, and endpoints), or `No Redaction` for internal engineering use.
- **Additional Export Formats:**
  - **PDF / Print** (clean print stylesheet)
  - **Markdown (`.md`)** (ready for GitHub PRs, Confluence, or wikis)
  - **Excel (`.xls`)** and **CSV (`.csv`)** (for change tracking and QA regression sheets)
  - **JSON (`.json`)** (for CI/CD pipelines and automated audits)
  - **SVG** and **2x PNG** (high-resolution flow diagrams straight from the canvas)

---

## Quick Start

### Prerequisites

- **Node.js** 18.x or newer (Node 20 LTS or 22 LTS recommended)
- **npm** 9.x or newer

### 1. Clone and Install

```bash
git clone https://github.com/pvsairam/OICCompare.git
cd OICCompare
npm install
```

### 2. Start the Development Server

```bash
npm run dev
```

Open the URL printed in your terminal (default `http://localhost:5173`, or run `npx vite --port 5179` to use port `5179`).

### 3. Build for Production

```bash
npm run build
npm run preview
```

### 4. Run Automated Tests and Type Checks

```bash
npm run typecheck
npm test
```

---

## How to Use OIC Compare

### Scenario A: Compare Two Local OIC Archives (Most Common)

1. Open OIC Compare in your browser.
2. Drop your **Original (v1 / DEV)** `.iar`, `.car`, or `.par` file onto the left dropzone.
3. Drop your **Updated (v2 / TEST / PROD)** archive onto the right dropzone.
4. OIC Compare automatically parses both archives in a background Web Worker and opens the **Summary** view.
5. Click **View Flow Diagram** to inspect visual differences, click **Next Diff** to step through each change, or click **Download HTML Report** to save an offline review document.

### Scenario B: Explore a Single Archive

1. Drop a single `.iar`, `.car`, or `.par` file into the **Original** box and click **Inspect Single Archive**.
2. Browse the interactive visual flow, run the **Walkthrough** tab to trace execution step-by-step, check all connections and lookups, and inspect raw XML/XSLT/JCA files.

### Scenario C: Try Without Your Own Files

On the launch screen, click one of the built-in sanitized sample archives (synthesized in your browser as real ZIP archives):

- **Order-to-Cash Sync (`v1` vs `v2` `.iar`):** Parallel branches, modified Switch thresholds, XSLT mapping updates, renamed/removed steps, and filtered export noise.
- **Gen3 Finance Project (`DEV` vs `PROD` `.car`):** Multi-integration project archive with shared connections, security policy changes, and lookup drift.
- **Global Supply Chain Hub (`125+ steps` `.iar`):** Large nested integration demonstrating compound ELK layout, collapsible scopes, search, and zoom performance.

### Scenario D: Configure Comparison Rules (Optional)

Click **Rules** in the top bar to control what counts as noise vs a meaningful change:

- Ignore generated XML IDs (`id_NN`, `processor_NN` renumbering)
- Ignore export timestamps, author metadata, and whitespace formatting
- Ignore environment-specific connection URLs when comparing DEV vs PROD
- Every ignored difference is logged transparently in the **Filtered Noise** audit log so nothing is hidden silently.

### Scenario E: Optional Read-Only OIC REST Connector & AI Summary

- **OIC REST API Connector (Optional):** Click the cloud icon in the header to connect read-only to an Oracle Integration Cloud Gen3 instance using official REST endpoints (`GET` only; OIC Compare never deploys, edits, or deletes anything in Oracle).
- **AI Summary (Optional):** OIC Compare works completely without any AI key. If you choose to enable the optional AI advisor, you can supply your own API key and send only verified, redacted diff evidence to generate release notes or regression test checklists.

---

## Architecture

OIC Compare uses a clean, modular, browser-first architecture where the core parsing, diffing, dependency, layout, and reporting engine is completely independent of the React UI and runs inside a dedicated Web Worker so large archives never freeze the interface.

<div align="center">
  <img src="./docs/assets/architecture-pipeline.svg" alt="OIC Compare Local Browser-First Architecture Pipeline" width="100%" />
</div>

### Comparison Engine Data Flow

```mermaid
flowchart LR
  A["Uploaded IAR / CAR / PAR"] --> B["Archive Security Guard\n(Zip-Slip, Bomb & XXE Checks)"]
  B --> C["Format Parsers\n(Gen3 XML, BPEL, XSLT, JCA, DVM, WSDL)"]
  C --> D["Canonical Integration Model"]
  D --> E["Noise Normalizer\n(Configurable Rules + Audit Log)"]
  E --> F["Semantic Diff Engine\n(Match, Rename, Move, Risk Rules)"]
  F --> G["Workflow Graph + ELK Compound Layout"]
  F --> H["Dependency & Impact Analyzer"]
  F --> I["Standalone Offline HTML & Multi-Format Exporters"]
```

### Project Folder Structure

```text
OICCompare/
├── docs/
│   └── assets/                        # Animated SVG diagrams used in README
├── src/
│   ├── engine/                        # Framework-independent core engine
│   │   ├── model/canonical.ts         # Canonical integration, diff, mapping, dependency types
│   │   ├── security/archiveGuard.ts   # Zip-Slip, bomb limits, XXE, XSS escaping, secret masking
│   │   ├── parsers/
│   │   │   ├── archiveIngestor.ts     # Master .iar / .car / .par extractor & classifier
│   │   │   ├── gen3ProjectParser.ts   # Order-preserving Gen3 project.xml & JCA parser
│   │   │   ├── bpelParser.ts          # Order-preserving Gen2 BPEL parser
│   │   │   ├── xsltMapperParser.ts    # Static XSLT / XPath field-mapping parser
│   │   │   ├── artifactParsers.ts     # Connections, DVMs, WSDL/XSD/JSON, static JS, schedules
│   │   │   └── xmlOrdered.ts          # Safe ordered XML parser with line evidence
│   │   ├── diff/
│   │   │   ├── normalizer.ts          # Configurable noise filters with audit trail
│   │   │   └── semanticDiffEngine.ts  # Multi-pass semantic diff & deterministic risk engine
│   │   ├── dependencies/              # Confirmed vs inferred dependency & blast-radius graph
│   │   ├── graph/
│   │   │   ├── workflowGraph.ts       # Nested compound Scope/Loop/Parallel/Fault graph builder
│   │   │   └── elkLayout.ts           # Automatic ELK layered hierarchical layout engine
│   │   ├── reports/
│   │   │   ├── htmlReportGenerator.ts # Standalone offline interactive HTML report generator
│   │   │   └── exporters.ts           # SVG, Markdown, Excel (.xls), CSV, JSON exporters
│   │   ├── oracle/oicClient.ts        # Optional read-only OIC Gen3 REST API client
│   │   ├── ai/aiAdvisor.ts            # Optional opt-in redacted-evidence AI summary helper
│   │   └── demo/sampleArchives.ts     # Synthesized realistic IAR & CAR test archives
│   ├── workers/
│   │   ├── engine.worker.ts           # Web Worker executing parse, diff, and ELK layout off-thread
│   │   └── engineClient.ts            # Typed Promise RPC client for the Web Worker
│   ├── components/
│   │   ├── landing/                   # Public launch stage with dual archive dropzone
│   │   ├── canvas/                    # React Flow canvas, activity cards, scope boxes, edges
│   │   ├── inspector/                 # Contextual right-hand step, JCA payload, and XML inspector
│   │   ├── views/                     # Summary, Mappings, Code Diff, Dependencies, Explorer views
│   │   ├── modals/                    # Report Builder, Rules, Oracle Connect, AI Advisor modals
│   │   └── icons/                     # Custom OIC activity iconography
│   ├── App.tsx                        # Main workspace shell, theme toggle, navigation
│   └── index.css                      # Warm Ceramic & Carbon Dark design tokens + animations
├── tests/                             # Automated Vitest unit, layout, security, and report tests
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```

### Core Technology Stack

| Layer | Technology | Why It Was Chosen |
| :--- | :--- | :--- |
| **UI & Build** | React 19, TypeScript 5.9, Vite 8, Tailwind CSS v4 | Fast static bundle, strict type safety, zero runtime server needed |
| **Flow Canvas** | `@xyflow/react` 13 | Smooth pan/zoom, minimap, custom compound nodes, and crisp SVG edge control |
| **Auto-Layout** | `elkjs` 0.12 | True hierarchical compound graph layout (`INCLUDE_CHILDREN`) for nested Scopes, Loops, and Parallel blocks |
| **Archive & XML** | `fflate` 0.8, `fast-xml-parser` 5 | Fast pure-JS ZIP extraction and safe ordered XML parsing with entity expansion disabled |
| **Diffing** | `diff` 9 + custom semantic matcher | Character/word/line diffs paired with OIC-aware structural activity matching |
| **Testing** | Vitest 4 | Fast deterministic unit, geometry overlap, security, and report tests |

---

## Security and Privacy

Oracle integrations often contain sensitive endpoints, SQL queries, custom business logic, and connection details. OIC Compare treats privacy as an architectural rule:

- **Zero Server Upload by Default:** Every file you drop stays inside browser memory. You can verify this by opening your browser DevTools Network tab while comparing archives or even disconnecting from Wi-Fi after the page loads.
- **Malicious Archive Protection:** `archiveGuard.ts` blocks Zip-Slip path traversal (`../`), enforces strict file count and uncompressed byte limits against decompression bombs, and rejects XML External Entity (`<!ENTITY>`) payloads.
- **No Untrusted Code Execution:** JavaScript libraries (`.js`) and XSLT stylesheets (`.xsl`) inside customer archives are parsed strictly as static text. They are never executed with `eval`, `Function`, or an XSLT processor.
- **XSS-Safe Rendering & Reports:** All untrusted strings from archives are strictly escaped before rendering or embedding into standalone HTML reports.
- **Automatic Secret Detection & Redaction:** Scans for passwords, bearer tokens, private keys, API keys, and connection credentials, with configurable masking inside generated reports.

---

## Deployment Guide

Because OIC Compare compiles to pure static assets (`dist/`) with **no backend database or server runtime**, you can host it almost anywhere in minutes, including behind a corporate firewall or on an air-gapped internal network.

```mermaid
flowchart TD
  Code["Source Repo\nnpm run build -> dist/"] --> Cloud["Static Hosting\nVercel / Netlify / Cloudflare Pages / GitHub Pages"]
  Code --> Container["Enterprise Container\nDocker + Nginx"]
  Code --> Airgap["Air-Gapped Intranet\nInternal Nginx / Apache / S3 / SharePoint"]
```

### Option 1: Vercel (Fastest Cloud Deploy)

1. Push this repository to GitHub.
2. Go to [vercel.com/new](https://vercel.com/new) and import `pvsairam/OICCompare`.
3. Confirm settings (auto-detected by Vercel):
   - **Framework Preset:** Vite
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
4. Click **Deploy**.

### Option 2: Netlify

1. Go to [app.netlify.com](https://app.netlify.com) and choose **Add new site -> Import an existing project**.
2. Select `pvsairam/OICCompare`.
3. Set:
   - **Build command:** `npm run build`
   - **Publish directory:** `dist`
4. Click **Deploy site**.

### Option 3: Cloudflare Pages

1. Open the Cloudflare Dashboard -> **Workers & Pages -> Create -> Pages -> Connect to Git**.
2. Select `pvsairam/OICCompare`.
3. Set:
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
4. Click **Save and Deploy**.

### Option 4: GitHub Pages

1. If deploying to a project subpath (`https://<user>.github.io/OICCompare/`), set `base: '/OICCompare/'` in `vite.config.ts`.
2. Add a GitHub Actions workflow at `.github/workflows/deploy.yml`:

```yaml
name: Deploy OIC Compare to GitHub Pages

on:
  push:
    branches: [main]

permissions:
  contents: read
  pages: write
  id-token: write

jobs:
  build-and-deploy:
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm
      - run: npm ci
      - run: npm test
      - run: npm run build
      - uses: actions/upload-pages-artifact@v3
        with:
          path: ./dist
      - id: deployment
        uses: actions/deploy-pages@v4
```

3. In GitHub Repository Settings -> **Pages**, set Source to **GitHub Actions**.

### Option 5: Docker + Nginx (Recommended for Enterprise Internal Hosting)

Create a `Dockerfile` in the project root:

```dockerfile
# Stage 1: Build static bundle
FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

# Stage 2: Serve with lightweight Nginx
FROM nginx:1.27-alpine
COPY --from=builder /app/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
```

Build and run locally or on your internal container platform (Kubernetes, OpenShift, OCI Container Instances, ECS):

```bash
docker build -t oic-compare:latest .
docker run -d -p 8080:80 --name oic-compare oic-compare:latest
```

Then open `http://localhost:8080`.

### Recommended Security Headers for Production Hosting

When deploying behind Nginx, CloudFront, or a reverse proxy, adding a strict Content Security Policy reinforces OIC Compare's zero-exfiltration guarantee:

```nginx
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "DENY" always;
add_header Referrer-Policy "no-referrer" always;
add_header Content-Security-Policy "default-src 'self'; worker-src 'self' blob:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self';" always;
```

*(Note: If you plan to use the optional direct OIC REST API connector or optional AI summary feature, add your Oracle Integration hostname or AI API endpoint to `connect-src` in the CSP header.)*

---

## Development Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts Vite development server with instant HMR |
| `npm run typecheck` | Runs TypeScript strict type checking (`tsc --noEmit`) |
| `npm test` | Runs all automated Vitest suites once |
| `npm run test:watch` | Runs Vitest in interactive watch mode |
| `npm run build` | Type-checks and builds the production static bundle into `dist/` |
| `npm run preview` | Serves the compiled `dist/` build locally for final QA |

### Automated Test Coverage

The test suite in `tests/` verifies:

- **`tests/engine.test.ts`:** IAR and CAR parsing, semantic diffing (added, removed, modified, renamed, moved), noise normalization audit trail, XSLT mapping comparison, dependency graph, and 125+ node enterprise layout scaling.
- **`tests/realOicPatterns.test.ts`:** Real Oracle Gen3 patterns (`<for>`, `<trackingVariable>`, `<ApplicationInstance>`, JCA metadata, shifted processor folders, and ignoring `<oracle-xsl-mapper:schema>` and `xml:id` noise).
- **`tests/workflowAndDrift.test.ts`:** Zero-overlap compound ELK geometry verification, multi-environment CAR drift analysis, and identical vs partial-analysis verdict truthfulness.
- **`tests/securityAndReports.test.ts`:** Zip-Slip rejection, XXE entity rejection, secret detection/redaction, XSS escaping, and standalone offline HTML report generation.

---

## Known Limitations

- **Browser CORS for Live OIC Connections:** Connecting directly from a browser to an Oracle Integration Cloud instance requires CORS to be permitted or routed through an authorized internal reverse proxy. Local archive uploads (`.iar`, `.car`, `.par`) never require CORS or network access.
- **Static XPath Equivalence:** OIC Compare compares XSLT mappings and XPath expressions structurally and textually. It does not claim mathematical proof of semantic equivalence for arbitrary XPath functions when expressions are rewritten differently.
- **Legacy / Custom Binary Artifacts:** Non-text binary attachments or undocumented proprietary files inside an archive are recorded in the Archive Explorer and flagged transparently as unparsed rather than silently ignored.

---

## Contributing

1. Fork or clone the repository.
2. Create a feature branch (`git checkout -b feature/your-change`).
3. Make your changes and add unit tests in `tests/`.
4. Verify everything passes cleanly before opening a pull request:
   ```bash
   npm run typecheck && npm test && npm run build
   ```
