# Local media libraries

The distributed library files are unmodified npm build artifacts with local names. They contain their own dependencies and do not load remote code.

- `h264.js` is [h264-mp4-encoder 1.0.12](https://www.npmjs.com/package/h264-mp4-encoder/v/1.0.12), `embuild/dist/h264-mp4-encoder.web.js`, © 2020 Trevor Sundberg ([MIT](licenses/h264-mp4-encoder.txt)). The [source and build scripts](https://github.com/TrevorSundberg/h264-mp4-encoder) include submodules for minih264 (public domain) and libmp4v2 ([MPL 1.1](licenses/MPL-1.1.txt)).
- `muxer.js` is [mp4-muxer 5.2.2](https://www.npmjs.com/package/mp4-muxer/v/5.2.2), `build/mp4-muxer.mjs`, © 2023 Vanilagy ([MIT](licenses/mp4-muxer.txt)).
- `aac.js` is [@mediabunny/aac-encoder 1.66.7](https://registry.npmjs.org/@mediabunny/aac-encoder/-/aac-encoder-1.66.7.tgz), `dist/bundles/mediabunny-aac-encoder.worker.js`, © 2026 Vanilagy and contributors ([MPL 2.0](licenses/MPL-2.0.txt)). That tarball contains the worker and C bridge sources. The worker includes the AAC encoder from [FFmpeg at 60a2818](https://github.com/FFmpeg/FFmpeg/tree/60a2818f76dcd1fee3155b1791304af104a0fc1b), [LGPL 2.1 or later](licenses/LGPL-2.1.txt). See [FFmpeg licenses](licenses/ffmpeg.md) and [instructions for obtaining, rebuilding and replacing the encoder](licenses/aac-build.md). The application loads the worker as a separate file so it can be replaced with a compatible rebuild.

- `peerjs.min.js` is the locally hosted [PeerJS 1.5.5](https://github.com/peers/peerjs/tree/v1.5.5) browser bundle ([MIT](licenses/peerjs.txt)). It is loaded only for optional computer transfer. The public PeerJS server provides WebRTC signaling. No TURN relay or file hosting is configured.
