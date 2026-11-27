# AJ01 benchmark protocol

### 1.3 width comparison fixed before analysis

Use the same pinned files, 85% scatter-density gate, seed 911 and 16,384 simulated triggers as 1.2. Report the 10th, 50th and 90th percentiles and fractions of FSCW and FSCA values at either digitizer rail before and after measured scatter gating. Report width spread (P90 − P10) / P50 on the interior-width population. Include every triggered row in the simulation summary and identify its digitizer boundaries. Compare distributions only if the recorded Cytek xP3+ FSCW convention is equivalent to the simulator’s interpolated absolute-threshold crossing interval. The target is 25% relative error in normalized spread. Otherwise record the empirical width comparison as unqualified and publish the observations. The six existing fluorescence tolerances and fit are frozen.

This protocol is fixed before fitting. Fit only B0001 (33,024 events, sample001.fcs). Test once against BMAX (33,223 events, max/sample002.fcs), a separate acquisition of lot AJ01. Both files come from the FlowCal examples at commit 0212f417a53b2fc76658d83b751b892f2d05f175. Hashes are pinned in the reader. Restrict input to these two bead acquisitions.

Convert the stored FL1 and FL3 logarithmic readings to relative linear detector intensity with the FCS channel's amplification decades, offset and range. Select the densest 85% of scatter events (manifest gate fraction). Identify eight intensity populations in log fluorescence and order by median FL1. Use the fourth peak as the per-run reference. The blank and highest, potentially saturated peak are excluded from acceptance. For ranks 2–7, normalized medians must differ by at most 0.10 log10, and robust CV must differ by at most the larger of 2 percentage points and 25% of the held-out CV. Robust CV is 100 times 1.4826 times the median absolute deviation divided by the median. Report every result, including failures. No coefficients are fitted on BMAX.

Report scatter area and width quantiles separately in native or explicitly normalized units. This test covers observable bead intensity distributions, with a dedicated FL1 response in the blue detector path. Particle transit, merged triggers and collection use separate controlled experiments.

Source: https://github.com/taborlab/FlowCal/tree/0212f417a53b2fc76658d83b751b892f2d05f175/examples

## Reproduction

Acquire the two specified files from the pinned source and place them outside the repository. The script verifies their SHA-256 hashes before decoding the packed integer data. With NumPy and SciPy available, execute the following from the app directory. Replace the two FCS paths with those local copies.

```sh
python3 scripts/benchmark/aj01.py fit /path/to/training.fcs
node_modules/.bin/vite-node scripts/benchmark/simulate.ts /tmp/aj01-simulated.json
python3 scripts/benchmark/aj01.py score /path/to/heldout.fcs /tmp/aj01-simulated.json
```

A two-channel Gaussian mixture initialized at the eight strongest separated density modes assigns bead peaks after scatter gating. The benchmark uses relative linear FL1 intensity and the simulation's blue-channel signal area. Counts, gain settings, normalized medians, robust CVs, scatter quantiles, simulation seed and per-peak errors are bundled in the two AJ01 JSON summaries. Scatter percentiles are descriptive and retain their separate units. Gain-dependent raw scales should be compared through the normalized intensity ratios.

For 1.2, the random-arrival intensity acquisition uses 0.25× concentration, sample flow 3 and seed 911. It retains all 16,384 triggered rows, including resolved and merged events, and reports merged companions separately. The runner replenishes consumables through the instrument service commands as needed. The training fit, measured acquisitions, normalization and pass limits are the 1.1 reference.
