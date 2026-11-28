# png-squeeze-optimizer

[![make.fun · png-squeeze-01-run-20261127](https://make.fun/badge/png-squeeze-01-run-20261127.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)
[![rank](https://make.fun/badge/png-squeeze-01-run-20261127/Luecria/png-squeeze-optimizer/rank.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)
[![reward](https://make.fun/badge/png-squeeze-01-run-20261127/Luecria/png-squeeze-optimizer/reward.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)

A lossless PNG optimizer for 1280x720 screenshots, built with pure Node.js and its standard library. It uses a palette for <=256 colours, chooses grey/RGB/RGBA by content otherwise (including grey+alpha when needed), selects the best filter per row, and compresses with zlib level 9. Content-aware colour reduction and adaptive filtering target smaller files than the fixed-Paeth house baseline; actual savings depend on the image.

## Run it

```sh
MAKEFUN_INPUT_DIR=in MAKEFUN_OUTPUT_DIR=out node main.ts
```

Requires Node.js 22. Reads `in/iNNN/image.png` and writes `out/iNNN/image.png`, preserving relative paths. Any nested input layout is supported. The defaults are `/input` and `/output`. Every image is re-encoded, even when the output is larger, and one size comparison is logged per image.

## How it works

1. Decode the PNG, inflate its IDAT stream, and unfilter its scanlines into exact RGBA pixels. Supports 8-bit, non-interlaced grey, RGB, palette, grey+alpha, and RGBA inputs with all five PNG filters.
2. Make one analysis pass to track opacity, greyscale content, and distinct colours. Stop tracking colours once there are more than 256.
3. Choose palette first when it fits; otherwise choose grey, grey+alpha, RGB, or RGBA according to the pixels. Preserve every colour and alpha value, including RGB values in transparent pixels.
4. Try None, Sub, Up, Average, and Paeth for each row. Choose the lowest sum of absolute signed-byte values, using the colour type's bytes per pixel.
5. Compress the filtered rows into a single IDAT with zlib level 9. Emit only IHDR/PLTE/tRNS/IDAT/IEND chunks, with PLTE and tRNS included only when needed for the palette, and compute each chunk's CRC-32.

[Discover make.fun](https://make.fun/?ref=t2m0zqpw&utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)
