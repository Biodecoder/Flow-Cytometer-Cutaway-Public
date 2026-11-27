# Follow the Physics 1.1 verification

The corrected instrument was tested on 14 November 2026 at application commit `10e5166c1e510b0fe3a518e1ec1fc607f3e441b5`. Protected Vercel preview

## Paired experiment

Native Chrome 157.0.8103.79 and Safari 27.3 completed all seven stages in both runs. At 1×, D9 carried particle 1, received charge −2 and reached T1. At 3×, D9 carried particles 1 and 2. M1 requested T1 and M2 requested T2. The drop received charge 0 and reached waste. In both runs M1 appeared at (47.0, 31.5) on the FSC-A/SSC-A plot. Safari's rendered close-up showed the two colored occupants at breakoff. Hosted observations

## Release checks

| Check | Result |
| --- | --- |
| Detector and recording | 29 automated tests passed. Controls cover dark blue scatter, selective violet suppression, 16× sustained overload and recovery, an isolated merged pulse, two separate triggers in one drop, and a below-threshold passenger. Individual ticks, accelerated batches and manual steps produce identical physical outcomes. |
| Repeat and replay | The scope, close-up and archived replay use the same time-indexed samples. The width becomes available at the end of integration. A merged companion shows its leader's measurement and its own physical drop. Particle 30 retained its decision-time sorting and gate revision in concentration, flow and alignment repeats, and paused on its exact birth tick at 128×. Three-variable repeat |
| Archive integrity | New v2 archives reconcile measurement requests, charge, time, duplicated droplet records and physical arrivals. The corrected importer also read the previous hosted v2 archive with 10,000 measurements and 10,006 particles. The v1 regression reproduced the historical eight-channel FCS byte for byte using the original pulse model. |
| Local 10,000-event FCS | Chrome saved, downloaded and reopened a mixed run with gate revision 2 and X minimum 23. FlowIO 1.4.0 compared every Float32 field including FSC-W. All 90,000 values matched exactly. The ledger counted 10,006 physical arrivals in 8,335 occupied drops. Six particles crossed threshold after closure. Browser · Independent reader · Outlet totals |
| AJ01 holdout | The corrected worker reproduced the bundled 16,384-event simulation, including scatter percentiles. All six interior peaks met the predeclared held-out criteria. Maximum median error was 0.0245 log₁₀ and maximum robust CV difference was 1.721 percentage points. Benchmark · [Protocol](bead-protocol.md) |
| Rendering and readability | A local Chrome build on an Apple M5 Max at 1440 × 900 delivered 60.004 FPS standard and 60.002 FPS reduced over 180 rendered intervals each. Controls met 18 px and labels 16 px on the tested screens at widths 320–1440. Keyboard-only paired tracing passed at 200% zoom with reduced motion. Measurements · Cuvette · Breakoff |

## Hosted 10,000-event acquisition

On the protected preview, Chrome saved the 10,000-event mixed run, exported FCS and JSON, and reopened the run after a page reload. The inspector showed event 10,000, its sampled FSC pulse, gate revision 2, and X minimum 23. FlowIO 1.4.0 independently read the hosted FCS. All 90,000 Float32 values matched the companion JSON exactly. The six particles numbered 10,001–10,006 each have a physical arrival and a recording-closed disposition. Hosted archive, physical ledger and source hashes

Validation began at 10:46:30 UTC. The browser reached the recording limit before the Mac locked. After the operator unlocked it and resumed the task, the final hosted readback finished at 12:40:08 UTC. The total elapsed time was 113 minutes 38 seconds, including the interruption. The 90-minute wall-clock target was exceeded.
