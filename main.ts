/**
 * PNG squeeze optimizer: losslessly rewrite screenshots for the make.fun entry.
 * Node 22 entrypoint; input and output roots can be overridden with environment variables.
 */
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join, relative, dirname } from 'node:path';
import { decodePng, encodePng } from './png.mjs';

function* findImages(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const filename = join(directory, entry.name);
    if (entry.isDirectory()) yield* findImages(filename);
    else if (entry.isFile() && entry.name === 'image.png') yield filename;
  }
}

try {
  const inputDir = resolve(process.env.MAKEFUN_INPUT_DIR || '/input');
  const outputDir = resolve(process.env.MAKEFUN_OUTPUT_DIR || '/output');
  // Discover all inputs before creating output directories inside a possible input root.
  const images = [...findImages(inputDir)];
  for (const filename of images) {
    const relativePath = relative(inputDir, filename);
    const input = readFileSync(filename);
    const { width, height, rgba } = decodePng(input);
    const output = encodePng(width, height, rgba);
    const destination = join(outputDir, relativePath);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, output);
    console.log(`${relativePath}: ${input.length} -> ${output.length} bytes`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.stack || error.message : error);
  process.exitCode = 1;
}
