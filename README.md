# ANCHOR

**Explicit 3D Grounding for Instruction Following in Robotic Manipulation**

[Project page](https://lei-s-ccnu.github.io/anchor/) · [中文主页](https://lei-s-ccnu.github.io/anchor/?lang=zh) · [Research brief](assets/anchor-brief.pdf) · [研究简报](assets/anchor-brief-zh.pdf) · [Overview film](media/anchor.mp4)

[![Same scene, different instructions](assets/share.jpg)](https://lei-s-ccnu.github.io/anchor/#demos)

## Explore the project

- **[Swap and Fork](https://lei-s-ccnu.github.io/anchor/#demos)** compare instructions from the same robot state. Change the camera or select **3D anchors** to inspect the predicted locations.
- **[Grounding](https://lei-s-ccnu.github.io/anchor/#attention)** lets you change one part of an instruction and compare the recorded object, reference, and action attention maps.
- **[Results](https://lei-s-ccnu.github.io/anchor/#results)** compare two policies with the same visual encoder and action demonstrations. The [CSV](assets/matched-results.csv) contains the matched run and evaluation metrics.
- **[Sequences](https://lei-s-ccnu.github.io/anchor/#plans)** replay continuous manipulation. Select an instruction to move directly to its first action.

## Run locally

This is a static website. Run <code>python3 -m http.server 8000 --bind localhost</code> from this directory and open <code>localhost:8000</code>. No build or third-party services are required.

| File | Purpose |
| --- | --- |
| [index.html](index.html) | English and Chinese page text, diagrams, and scores |
| [style.css](style.css) | Responsive layout and player styles |
| [app.js](app.js) | Synchronized playback, inspection tools, language switch, and charts |
| [observations.js](observations.js) | Projected paths, camera-space anchor estimates, and attention grids |
| [media](media/) | Simulation videos, posters, and Chinese subtitles |
| [assets](assets/) | Project briefs, architecture, score export, and illustrations |

The paired clips replay recorded simulation actions. In Swap, the line follows the gripper up to first contact. In Fork, it follows the carried object to its destination. Wire cubes mark the policy’s projected 3D estimates, with a fixed size for visibility. The sequence clips use the original recorded observations. Speeds in the overview film appear on screen.

The attention explorer uses the first external view of each example. It averages visual attention over the six visual blocks at the last flow integration step. Color intensity uses a square-root scale shared across the two requests for each map type.

Simulation and benchmarks use [LIBERO](https://libero-project.github.io/intro.html) and [LIBERO-CF](https://vla-cf.github.io/). The latter also inspired the project page layout. [DM Sans](fonts/LICENSE.txt) is distributed under the SIL Open Font License.
