# EatCrow2

EatCrow2 is a SCADA-based autoclave control platform developed for the Raider Aerospace Society. It combines a C++ and Python serial backend with an interactive web dashboard for real-time telemetry, tri-mode operation, and automated curing macros.

![Project Titlecard](readme_assets/EatCrow2_Render.png)

## Features

- **Real-time telemetry** — Monitor temperature, pressure, and system state
- **Tri-mode operation** — Support for manual, automated, and monitoring modes
- **Curing macros** — Define and run repeatable automated curing processes
- **Web dashboard** — Interactive browser interface for control and visualization
- **Serial device integration** — C++ and Python backend communication
- **Safety-oriented controls** — Operational safeguards for high-pressure systems

## Technology Stack

| Component | Technology |
|---|---|
| Control backend | C++, Python |
| Dashboard | JavaScript, HTML, CSS |
| Communication | Serial interface |
| Platform role | SCADA and autoclave control |

## Architecture

```text
┌─────────────────────┐
│   Web Dashboard     │
│ HTML / CSS / JS     │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│   Application       │
│ C++ / Python        │
└──────────┬──────────┘
           │ Serial
           ▼
┌─────────────────────┐
│ Autoclave Equipment │
└─────────────────────┘
```

## Getting Started

### Prerequisites

- A compatible C++ compiler
- Python 3
- A modern web browser
- The serial device or supported autoclave interface
- Required serial permissions on the host system

### Installation

1. Download the latest stable release (ZIP file).
2. Unzip the ZIP file to a directory and run RUNME.bat (1 - 3 times).
3. Then click EatCrow2.exe.

## Usage

1. Connect the control computer to the autoclave or serial interface.
2. Configure the serial connection and device parameters (if needed).
3. Run EatCrow2.exe.

## Repository Languages

- C++ 
- JavaScript 
- Python
- HTML 
- CSS 
- COBOL/StarForge
- Batchfile

## Safety Notice

Autoclaves operate under high pressure and temperature and can cause serious injury or death if used incorrectly.

- Only use the system with appropriate training and authorization.
- Verify hardware interlocks and pressure-relief systems before operation.
- Never bypass safety mechanisms or emergency procedures.
- Follow manufacturer instructions and site-specific operating protocols.

This software is intended for a controlled, supervised environment and does not replace physical safety systems or qualified engineering oversight.

## Contributing

Contributions are welcome. Please:

1. Fork the repository.
2. Create a feature branch.
3. Make and test your changes.
4. Submit a pull request with a clear description.

## License

This project is licensed under the [MIT License](LICENSE).

## Acknowledgments

Developed for **Raider Aerospace Society**'s **PigeonWorks** division.