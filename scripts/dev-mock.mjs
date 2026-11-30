// 本地开发：同时起模拟服务器（4020）和 Vite（5174，活体用模拟组件）。Ctrl+C 一起停。
import { spawn } from "node:child_process";

const procs = [
  spawn(process.execPath, ["mock/server.mjs"], { stdio: "inherit" }),
  spawn("pnpm", ["exec", "vite"], { stdio: "inherit", env: { ...process.env, VITE_MOCK_LIVENESS: "1" }, shell: process.platform === "win32" }),
];
const stop = () => procs.forEach((p) => p.kill());
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
procs.forEach((p) => p.on("exit", stop));
