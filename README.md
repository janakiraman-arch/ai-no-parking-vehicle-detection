# AI-Based No Parking Vehicle Detection (Software Simulation)

An immersive, animated, **100% software-based** web simulation of the **AI-Based No Parking Vehicle Detection** system — no hardware required!

- **Submitted by:** Mathumitha .K (Reg No: 145510022, MCA)
- **Guided by:** Dr. Tamilselvi P (Internal Guide, Dec 2026)
- **Institution:** Sathyabama Institute of Science and Technology, Dept. of Computer Applications
- **Paper Status:** Presented at ICECMSN 2026 (IEEE)

## Features
- **Live Animated CCTV Simulation** (`index.html` + `app.js`): Real-time 60 FPS canvas with moving vehicles, polygon No-Parking ROI, dwell timer, and YOLO-style bounding boxes.
- **Frame-Difference Motion Heatmap**: Toggleable visualization representing OpenCV consecutive frame differencing.
- **Instant Alerts & Alarms**: Synthesized audio alarm (Web Audio API), simulated 10-second MP4 clip recording progress bar, and simulated WhatsApp notification toasts.
- **Lighting Variation Test**: One-click lighting flash button to demonstrate environmental variation handling.
- **Interactive Workflow Architecture**: Animated data-flow diagram with clickable stages.
- **Analytics & Logs**: Live vehicle-type chart and CSV-exportable violation log table.

## Local Preview
Open `index.html` in any modern browser, or run:
```bash
python3 -m http.server 8000
```

## Deploy to Render
This repository includes a `render.yaml` Blueprint for instant deployment as a **Render Static Site** (free tier).
1. Push this repo to GitHub.
2. In Render Dashboard, click **New + → Blueprint** (or **Static Site**).
3. Select this repository — Render will automatically deploy using `staticPublishPath: .`.
