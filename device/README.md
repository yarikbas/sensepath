# SensePath Device

Wearable assistant for fully blind users. Current prototype: laptop + Luxonis OAK-D S2; target: single-board computer, head-mounted camera, compute unit and battery on the belt, five-way joystick, audio output. Works offline.

Planned for M4:
- [`agent/`](agent/README.md) — lets the website in the same network see the device and take it, downloads or imports (`.zip` by cable/USB) signed packages, verifies Ed25519 signatures. **Done.**
- [`runtime/`](runtime/README.md) — OAK-D S2 pipeline (detector on the camera, distance from stereo), spoken output (Piper), offline voice commands (Vosk), keyboard emulation of the joystick, first-start disclaimer. **Done**, own things told from others', reading text aloud.
