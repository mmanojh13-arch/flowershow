# flower · three.js

Interactive 3D blooming flower rendered from 22,000 instances of `"I love you"` across 120 languages using Three.js and custom instanced WebGL shaders.

## Run Locally

```bash
npm install
npm start
```

Then open http://127.0.0.1:4173/ in your browser.

To open it on a phone, connect the phone and computer to the same Wi-Fi and use the
network URL printed by the server. If it does not load, allow Node.js through
Windows Defender Firewall on private networks.

## Controls

- **Drag**: Orbit around the flower
- **Scroll**: Zoom in to read individual phrases
- **Replay** (`R`): Restart the scatter → bud → bloom animation
- **Bud / Bloom**: Toggle between closed bud and open bloom
- **Auto-Spin**: Toggle gentle rotation
