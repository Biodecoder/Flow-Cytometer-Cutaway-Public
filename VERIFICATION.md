# Flow Cytometer Cutaway 1.0 verification

For the 1.1 upgrade, see [Follow the Physics verification](docs/physics/verification.md).

Tested on an Apple M5 Max Mac on November 8, 2026. The local launcher serves the production files at `http://127.0.0.1:5187/`. The recording limit, archive, chart selections and trace actions below were exercised through the operator interface.

| Milestone | Observed result | Evidence |
| --- | --- | --- |
| One event from intake to collection | Chrome followed Cell 1 through the sample tube, sheath focus, 405 nm intercept, 488 nm intercept, sort decision and breakoff. It arrived at T1 under gate revision 1. Replay and Inspect point opened Event #1. | Operator trace and arrival with the matching pulse and point |
| Detailed instrument | Exterior, cutaway, exploded and component camera views rendered. Opening the inspection hatch changed the 3D canvas. The Blender and GLB deliverables include the sample bay, optics, digitizer and four collection tubes. All 82 exported route anchors matched the runtime route coordinates within 0.000001 scene units. | Model alignment, cutaway, optics and collection |
| Acquisition and analysis | Manual setup passed four bead QC channels, acquired five compensation controls, recorded a mixed sample, recovered from four fluidics faults, drained the stream and parked. Numeric gate revision, parent-relative statistics, signed fluorescence axes, event selection and pulse inspection passed. | Manual operation and analysis checks |
| Run storage and export | Chrome recorded 10,000 events, exported FCS/CSV/JSON, reloaded, reopened the indexed archive and inspected event 10,000. Both FlowIO and the independent Swift CytometryCore reader recovered all 80,000 raw FCS values exactly to Float32 precision. | Production run, FlowIO and Swift |

The production Chrome 157 check at 1440 × 900 sampled 180 animation-frame intervals per detail setting. Both settings averaged 60 fps. The 95th-percentile interval was 16.8 ms at standard detail and 16.7 ms at reduced detail. Native Safari 27.3 displayed the cutaway, tracked particle and detector pulse at collection. The Safari record identifies the build checked and the limits of its timing coverage. Chrome results · Safari results

Chrome supported keyboard operation with reduced motion at a 390-pixel viewport. After forced WebGL context loss it displayed the process diagram, preserved the selected event, advanced to T1 and sealed the run. The magnified layout was also checked at real 200% browser zoom. Keyboard and context loss · Browser zoom

All 12 automated tests passed. They cover reproducible timing and arrival accounting, doublets and coincidence, trigger and gain behavior, calibration, in-flight gate revisions, setup controls, session files and FCS export. The instrument uses synthetic samples and illustrative timing. Frame-rate measurements apply to the recorded machine and browser.
