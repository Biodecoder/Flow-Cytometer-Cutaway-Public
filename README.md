# Flow Cytometer Cutaway

## 1.6 · Follow the drop into the tube

Follow one cell to collection. Choose **Repeat with one change → Collection holder depth → Forward by 0.30**. At arrival, choose **Freeze at tube lip**, then switch between **Side stream** and **Tube mouth**. Reseat the holder on the next repeat. D9 carries the same bead with charge −2 through all three runs. Its arrivals are T1, the catch tray and T1.

The educational capture model uses the circular opening, the drop radius derived from volume, and front–back and lateral clearance. A rim strike sends the entire drop to the tray. Tube contents use the delivered volume in a tapered base and cylindrical barrel. The surface stops at the lip when the depicted tube is full. The displayed total continues to record delivered volume. Setup’s bead-free test pattern uses fresh test tubes and records its five deliveries separately from acquisition. Version 7 archives retain the geometry, holder offset, contact, and volume of each occupied or addressed drop.

## 1.5 · Follow the drop

Choose **Follow one cell** and advance the reference bead to collection. Select **Repeat with one change → Nozzle drive → Weak drive**. In **Nozzle section**, inspect the bead’s drop at breakoff, then use **Collection** to see its arrival. Restore **Stable drive** on the next repeat. The pulse and T1 gate request repeat exactly. The three arrivals are T1, waste and T1.

The fixed-frequency teaching model grows a disturbance along the jet. Weaker drive delays pinch-off and extends the stream. At a fixed strobe phase the monitor compares breakoff position and the first drop’s gap to the calibrated target. A larger deviation inhibits charge and a smaller recovery tolerance releases the hold. Scene distances and response times are educational units. Version 6 archives record the jet history, individual addressed or occupied drops, charge decisions and physical arrivals.

## 1.4 · Follow the flow

Choose **Fluidics bay** in the camera menu to see where the sample and sheath lines meet. **Filter section** exposes the pleated sheath filter and its two pressure taps. **Injector section** faces the other side of the instrument and shows the sample pinch valve. Enable **Display layers → Part labels** to identify the ports.

Choose **Follow one cell**, then step the prepared bead through collection. Under **Repeat with one change**, select **Sheath filter condition → Partially restricted**. Trace the same bead and compare both runs. Tank pressure stays at 9 relative units while outlet pressure falls from 7.2 to 4.8. Sheath flow falls from 9 to 6, the core widens and the bead spends more time in each beam. Select **Fresh filter · prime to waste** to restore the original readings and pulse. **Setup → Service** also lets you introduce the restriction while a bead is between the lasers, or watch a dry line fill with the sample valve closed.

Version 5 run files retain the pressure changes, branch flow at both beam crossings and liquid delivered to each destination. Reopen a run and step a recorded bead to see its readings at the original times. Pressures, flows and settling times use the simulator’s relative units. FCS retains one row per triggered measurement.

## 1.3 · Follow the light

In **Setup → Acquisition**, choose the slow matched transit preset. Close Setup and select **Follow one cell**. Under **Repeat with one change**, double the matched transit speed. Sample and sheath flow scale together. Compare the two laser transit intervals and the FSC waveforms on common axes. The threshold markers show how the software measures pulse width. Restore the slow preset, select **B530 emission filter**, and compare B530 for the 530/24 and 515/16 nm windows. Changing the filter invalidates the compensation calibration.

The **Flow cell** camera exposes the quartz chamber, beam waists and scatter stop. Choose **Detector section** to see the splitter, bandpass, photocathode and dynodes. At **Nozzle section**, freeze the jet or inspect the selected drop at breakoff. Step a quarter phase or one full period to read its occupants and applied charge.

Version 4 runs preserve the fractional crossings, cartridge and jet history. Earlier archives retain their original pulse and collection models. **Setup → QC** includes scatter percentiles, digitizer limits and separate-day fluorescence checks. The measured AJ01 forward-scatter width convention is unknown, and its empirical width agreement is unqualified.

After cloning, run `npm ci` and `npm run build` from the project directory. Then open **Launch Flow Cytometer.command** on macOS. It serves the bundled build at [Cytometry Lab](http://127.0.0.1:5187/) using Python 3. Keep its Terminal window open while using the lab. Fonts, models, the simulation worker and the application are included locally.

## Follow a cell

1. The instrument opens in Cutaway with a prepared bead sample. Choose **Follow one cell**. The gold particle and its number identify the selected event.
2. Choose **Next stage** to step through sample entry, sheath focusing, violet excitation, blue excitation, the gate decision, droplet breakoff and collection. **Play trace** runs the transit automatically. **Track cell camera** switches to close-ups as the cell moves.
3. Select **V450** in Detector signal at the violet intercept. Select **FSC** at the blue intercept. The scope plots the actual sampled pulse. The highlighted scatter point below the instrument appears when the event passes the trigger.
4. At arrival, **Inspect point** opens the same event in Analysis. Its pulse, matching gates, gate revision and destination remain attached to the event. **Replay cell** replays the recorded path.
5. **Finish run** drains the in-flight droplets. Open **Runs** to save the complete run in this browser, export FCS/CSV/JSON, or reopen a saved run. Simulator JSON preserves the complete analysis and event history. FCS contains uncompensated measurements and the applicable spillover matrix.

## Operate the instrument

In **Setup → Sample**, choose **Fresh setup** for manual operation. Load reference beads, prime the line, run bead QC and acquire the unstained and four single-positive controls. Estimate spillover, then load a mixed or doublet-rich sample. Laser, gain and trigger settings apply to the whole acquisition. Gate edits can be previewed against the recorded population and committed to future decisions.

**Sample flow** and **particle concentration** jointly set the arrival rate. Sample and sheath flow also set transit speed and core width. **Playback speed** changes how fast simulation time elapses. **Acquisition** provides a 10,000-record stop and an analyzer-only mode. **Service** offers refill, empty, rinse and fault recovery. At arrival, the simulator counts the landed droplet and each particle delivered to its outlet. Particle movement, normalized signal amplitudes and timing are educational simulations.

The mouse or trackpad rotates and zooms the instrument. The camera menu, zoom buttons, view switch, numeric gate controls and event ledger also work from the keyboard. Reduced motion supports manual stage inspection. Acquisition continues in the labeled process diagram if the WebGL context is lost.

## Develop and verify

Use Node.js 20.19+ or a modern Node.js LTS and npm. In the project directory run:

```sh
npm ci
npm run dev -- --port 5187
npm test
npm run build
```

Run the production server with the launcher, or use `npm run preview -- --port 5187`. Use the same browser profile and origin for access to the same local archive.

The editable model is `model/cytometer.blend`. Its generated browser asset and path anchors are in `public/models/`. To regenerate them from source in Blender, run `blender -b -P model/build.py` in the project directory. The modeling script imports its companion detail script and exports both the Blender file and the browser model.

## 1.1 paired physics experiment

In the prepared cutaway, choose **Follow one cell** and **Track cell camera**. Step to Collection. Particle 1 has its own detected pulse and its drop arrives at T1. Leave **Repeat with one change** on particle concentration, select **3×**, and choose **Start repeat**. The app drains and archives the baseline, restores the specimen sequence and gate revision, and pauses at the same particle in the repeat. At Breakoff, M1 requests T1 and M2 requests T2. Their shared drop receives neutral charge and reaches waste. The paired waveforms and coordinates use the same scales.

Setup → Acquisition also exposes sheath flow and beam alignment. The **Physical collection and purity** summary counts every particle that reaches a tube or waste. A short, unresolved pair can produce one FSC pulse and one FCS row. Both particles retain their IDs and follow their physical droplets. During sustained crowding, a continuous signal can exceed the detector’s integration window. The simulator marks those particles as detector dead time and resumes recording when the signal separates or intake leaves a sufficient gap.

At the end of a run, input particles equal recorded measurements plus merged companions, below-threshold particles, particles in detector dead time and particles whose signals crossed threshold after the recording limit. Only recorded measurements issue sort requests. Physical arrivals include all five groups. Earlier version 2 archives combined unrecorded causes in one counter, so reopening them preserves that uncertainty.

Setup → QC includes offline comparisons with two pinned, measured FlowCal AJ01 bead acquisitions. Load **AJ01 benchmark beads** to run the fitted specimen distribution. The benchmark compares the reference FL1 intensity response using the blue detector path. The cuvette and droplet models use illustrative spatial and time scales. [Benchmark method](docs/physics/bead-protocol.md)

New simulator archives store version 2 particle, trigger, droplet, charge and arrival links. New FCS files add FSC-W as the ninth parameter. Reopening a version 1 file retains its original waveform representation and eight-channel export. In Runs, reopen a run, select its event, and choose **Replay archived cell**.

## 1.2 charge timing and collection

Choose **Follow one cell**, enable **Track cell camera**, and step to Collection. Particle 1 reaches T1. Under **Repeat with one change**, use **Charge delay → One period late**. Step to Breakoff. D9 holds the bead and remains neutral. The command from M1 charges the empty D10, which flies through the plates to T1 while the bead reaches waste. Repeat with **Calibrated** to recover the same bead in T1. Select **Particle concentration → 3×** to reproduce the original two-request conflict.

Select **Nozzle section** from the camera menu to see the cut piezo collar, charge contact and bore. In Setup, Acquisition controls the charge delay and plate field. Optics controls filter transmission. Loading a tube uses seeded Poisson arrivals. The prepared teaching sample supplies a reproducible spacing sequence. The droplet clock groups arrivals at the nozzle, and a separate command clock uses the upstream crossing and bulk transit estimate. Charge drives lateral acceleration within the plate gap, then a straight flight to the plane of the five apertures. A drop can miss every opening. Spatial and timing scales are enlarged for teaching.

**Physical collection and purity** reports targets, particle arrivals, drops, purity and recovery. Empty neutral periods are implicit. Occupied drops and every addressed drop have individual records. New version 3 archives preserve both the bead’s drop and the command’s addressed drop, the applied charge and the actual landing. Runs saved by versions 1 and 2 retain their original waveform and FCS layouts.
