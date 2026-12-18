import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";

const cargoHome = process.env.CARGO_HOME || path.join(os.homedir(), ".cargo");
const cargoBin = path.join(cargoHome, "bin");
const env = { ...process.env, PATH: `${cargoBin}${path.delimiter}${process.env.PATH || ""}` };
const args = process.argv.slice(2);
const child = spawn(path.join(cargoBin, "cargo-tauri.exe"), args, {
	stdio: "inherit",
	env,
	shell: false,
});
child.on("exit", (code) => process.exit(code ?? 0));
