# Landfall verification

Use the locked dependencies with Node 24 and an installed desktop Google Chrome. Keep the approved `design-reference/` folder next to `package.json`. The production build uses its own local assets and runs independently of this folder.

- `npm test` checks the 98 approved files against the original SHA-256 inventory, exercises formatting and payment links, and checks gas API guards and transfer sequencing. One characterization test records the current decimal-comma behavior for the later payment work.
- `npm run test:browser` builds the app and runs Chrome in isolated contexts. Playwright routes local page requests to the build and reference files. The account test uses a virtual PRF authenticator and test-only RPC read responses. No funded wallet, live network, development server or credentials are needed.

The visual gate compares the signed-out build with the gallery-free HTML in the same Chrome process at 1440 × 900 and 390 × 844 in both themes. The poster comparison uses reduced motion, DPR 1, loaded fonts and decoded images. A separate playback test checks both clips and the fallback. The V3 landing is identical across themes.

The build must match the rendered HTML pixel for pixel. The tests also compare both renders with the approved PNGs and report the number of pixels where the largest RGB channel difference exceeds 32. This measures platform rendering differences. It is not a tolerance for app changes. The original PNG hashes are fixed in `tests/reference.sha256`.

Review the signed-out captures in ignored `test-results/`. Files ending in `-diff.png` compare against the supplied PNG. Files ending in `-html-diff.png` compare against the rendered reference. Black denotes unchanged pixels. These images and test data are excluded from the shipped app.
