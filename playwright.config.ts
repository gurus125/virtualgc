import { defineConfig } from "@playwright/test";
import path from "node:path";

const fakeVideo = process.env.FAKE_VIDEO; // optional .y4m file for a more realistic camera

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: process.env.BASE_URL ?? "http://localhost:3000",
    trace: "off",
    launchOptions: {
      args: [
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        "--auto-select-tab-capture-source-by-title=Fake Game",
        "--autoplay-policy=no-user-gesture-required",
        ...(fakeVideo ? [`--use-file-for-fake-video-capture=${path.resolve(fakeVideo)}`] : []),
      ],
    },
    permissions: ["camera", "microphone"],
  },
});
