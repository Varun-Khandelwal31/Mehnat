# Mehnat — Pitch-Deck Outline & 2–3 Minute Demo Script

## Concise Pitch-Deck Content Outline

1. **Title & Problem**: **Mehnat** — Voice-first piece-rate work diary for India's home-based garment workers. Millions of women stitch, embroider, and finish garments per piece for multiple contractors, relying on paper scraps or memory — leading to lost batch counts, unrecorded partial payments, and confusion between promises and money actually received.
2. **Target User & Scope Discipline**: Built specifically for adult home-based piece-rate garment workers. Focused strictly on work batches, rates (per piece / per dozen), partial payments, promises, and shareable summaries — no lending, no payment transfers, no employer surveillance, and no automated collection messages.
3. **Product Walkthrough (Voice → Verify → Record)**:
   - Speak naturally in Hindi or Hinglish (*"Aaj Ramesh ko 120 piece diye..."*).
   - Hear natural Hindi readback before anything is saved.
   - Speak a correction (*"120 nahi, 110 piece"*) or resolve ambiguities (per piece vs. dozen, matching contractors, relative dates).
   - Confirm to save into local IndexedDB; ask for pending balance anytime; export PDF or plain-text statement.
4. **Safety & Trust Architecture**:
   - **LLM proposes, code calculates**: All money stored in integer paise; deterministic rounding and idempotent commits; promises never inflate received totals; returned pieces flagged without auto-deduction.
   - **Privacy-first**: Server does not log raw audio or transcripts by default; records live on the worker's device with JSON export/import and delete-all control; clearly labelled worker-reported.
5. **Tech Stack**: React + TypeScript + Vite + Tailwind CSS + Node/Express + Zod + IndexedDB + Sarvam AI (`saaras:v4` STT, `sarvam-105b` extraction, `bulbul:v3` TTS) + Docker Compose.
6. **Honest Limitations & Next Validation Step**: Current prototype stores records locally per browser (requires periodic JSON backup), live voice depends on network + configured provider keys, and usability testing is planned with classmates first before structured field interviews with target garment workers.

---

## 2–3 Minute Demonstration Script (< 3:00)

- **0:00–0:20 — Who Mehnat Serves & The Problem**:
  - Show the Home screen (`मेहनत`). Explain that home-based garment workers work per piece across multiple contractors and often lose track of piece counts, partial cash payments, and verbal promises like *"baaki kal denge"*.
- **0:20–1:10 — Real Hindi/Hinglish Work Entry, Spoken Correction & Confirm**:
  - Tap **बोलकर लिखें (Tap to Speak)** and say: *"Aaj Ramesh ko 120 piece diye, dhai rupaye per piece. Do sau rupaye mile, baaki kal denge."*
  - Show the Review screen displaying ₹300 earned, ₹200 received, ₹100 pending, and the separate promise for tomorrow, plus play the Hindi readback.
  - Tap **बोलकर सुधारें (Correct by Voice)** and say: *"120 nahi, 110 piece."*
  - Point out that the same draft updates to ₹275 earned / ₹75 pending without creating a duplicate.
  - Say *"Haan, save karo"* (or tap **हाँ, सेव करें**) and show Home totals updating.
- **1:10–1:40 — Balance Query & Final ₹75 Payment**:
  - Speak: *"Ramesh se kitna baaki hai?"* → App answers ₹75 from saved records and shows the supporting batch.
  - Speak: *"Ramesh se baaki 75 rupaye mil gaye."* → Review shows ₹75 payment draft → Confirm → Ramesh's pending balance becomes ₹0.
- **1:40–2:10 — Unclear / Ambiguous Input Guardrail**:
  - Demonstrate *"Meena ke 50 piece, dhai rupaye rate"* (missing unit). Show that Mehnat does **not** guess per piece vs. per dozen — it retains Meena and 50 pieces and asks the user to choose **प्रति पीस** or **प्रति दर्जन**.
- **2:10–2:35 — History, Corrections & Statement Preview**:
  - Open **History** to show contractor grouping, work vs. payment badges, source transcript, and correction history.
  - Open **Share** to preview the itemized contractor statement, export PDF/text, and highlight the worker-reported disclaimer.
- **2:35–2:55 — Limitations & Next User Test**:
  - Explain honestly: records are local to the browser (so JSON export is provided), voice requires server API keys and connectivity (with offline read/manual support), and our immediate next step is usability testing with classmates followed by opt-in pilot sessions with home-based workers.
