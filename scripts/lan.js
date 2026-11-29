import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import mysql from "mysql2/promise";
import dotenv from "dotenv";
import { configuration, resolveConfiguration, MODULE_ENV_FILE, ROOT_ENV_FILE } from "../config/env.js";

const TIMEOUT_MS = 4000;
const SETTINGS = [
  "DB_HOST", "DB_PORT", "DB_NAME", "DB_NAME_CRM", "DB_SUFFIX", "DB_USER", "DB_PASSWORD",
  "PORT", "PORT_CRM", "PORT_ERP", "BIND_HOST", "DB_SYNC_ON_START", "SESSION_SECRET",
  "ERP_INTERNAL_KEY", "ERP_URL_ERP", "ERP_API_URL", "ERP_URL_POS", "ERP_URL_HR", "ERP_URL_SCM", "ERP_URL_CRM"
];

function fail(message) {
  const error = new Error(message);
  error.safeMessage = message;
  return error;
}

function reason(error) {
  const code = error.cause?.code || error.code;
  const messages = {
    ECONNREFUSED: "Connection refused. Check that CJ's host and service are running.",
    ETIMEDOUT: "No response in time. Check the shared Wi-Fi/hotspot and firewall.",
    ENOTFOUND: "Host not found. Check the host IP in the connect file.",
    EHOSTUNREACH: "Host unreachable. Connect to the same Wi-Fi/hotspot as CJ.",
    ENETUNREACH: "Network unreachable. Connect to the same Wi-Fi/hotspot as CJ.",
    ER_ACCESS_DENIED_ERROR: "Access denied. Copy DB_USER and DB_PASSWORD from CJ's connect file.",
    ER_BAD_DB_ERROR: "Unknown database. Copy DB_NAME from CJ's connect file.",
    TimeoutError: "No response in time. Check the shared Wi-Fi/hotspot and firewall."
  };
  return error.safeMessage || messages[code] || messages[error.name] || "Connection failed (" + (code || error.name || "unknown error") + ").";
}

export function testTcp(host, port) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    socket.setTimeout(TIMEOUT_MS);
    socket.once("connect", () => { socket.destroy(); resolve(); });
    socket.once("error", (error) => { socket.destroy(); reject(error); });
    socket.once("timeout", () => { socket.destroy(); reject(Object.assign(new Error(), { code: "ETIMEDOUT" })); });
  });
}

export async function testDatabase(config) {
  const connection = await mysql.createConnection({ ...config.db, connectTimeout: TIMEOUT_MS });
  try {
    // Checks credentials and the selected database without creating tables or changing records.
    await connection.query({ sql: "SELECT 1", timeout: TIMEOUT_MS });
  } finally {
    await connection.end();
  }
}

export async function testAccountingApi(config) {
  const response = await fetch(config.accountingApiUrl + "/health", {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: "error"
  });
  if (!response.ok) throw fail("Accounting API returned HTTP " + response.status + ". Check ERP_API_URL.");
  const body = await response.json().catch(() => null);
  if (body?.data?.status !== "ok" && body?.status !== "ok") {
    throw fail("Accounting did not return a valid health response. Check ERP_API_URL.");
  }
}

async function report(label, operation) {
  try { await operation(); return { label, ok: true, detail: "" }; }
  catch (error) { return { label, ok: false, detail: reason(error) }; }
}

export async function checkConnections(config = configuration, dependencies = {}) {
  const database = dependencies.database || testDatabase;
  const tcp = dependencies.tcp || testTcp;
  const api = dependencies.api || testAccountingApi;
  const url = new URL(config.accountingUrl);
  const accountingPort = Number(url.port || (url.protocol === "https:" ? 443 : 80));
  const reports = await Promise.all([
    report("Database (MySQL) reachable on port " + config.db.port, () => database(config)),
    report("Accounting reachable on port " + accountingPort, () => tcp(url.hostname.replace(/^\[|\]$/g, ""), accountingPort)),
    report("Accounting API answers", () => api(config))
  ]);
  if (!config.environment.ERP_INTERNAL_KEY?.trim()) {
    reports.push({ label: "ERP_INTERNAL_KEY", ok: false, detail: "Not configured. Import CJ's connect-crm.txt; Accounting needs the same shared key to read Customer Logs." });
  }
  return reports;
}

// Verify round-tripping so passwords with #, whitespace, or quotes are preserved.
export function encodeSetting(name, value) {
  const text = String(value);
  for (const quote of ["", '"', "'", "\x60"]) {
    const line = name + "=" + quote + text + quote;
    if (dotenv.parse(line)[name] === text) return line;
  }
  throw new Error("Could not preserve " + name + " in .env. Keep its original quoted line from the connect file.");
}

export function mergeEnvSettings(current, updates) {
  const encoded = Object.fromEntries(Object.entries(updates).map(([name, value]) => [name, encodeSetting(name, value)]));
  const seen = new Set();
  const lines = current.split(/\r?\n/).flatMap((line) => {
    const name = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/)?.[1];
    if (!Object.hasOwn(encoded, name)) return [line];
    if (seen.has(name)) return [];
    seen.add(name);
    return [encoded[name]];
  });
  for (const [name, line] of Object.entries(encoded)) if (!seen.has(name)) lines.push(line);
  return lines.join("\n").replace(/\n*$/, "\n");
}

export function importConnection(filename) {
  if (!filename) throw new Error('Usage: npm run lan -- import "C:\\path\\connect-crm.txt"');
  const source = path.resolve(filename);
  const supplied = dotenv.parse(fs.readFileSync(source, "utf8"));
  const values = Object.fromEntries(SETTINGS.filter((name) => Object.hasOwn(supplied, name)).map((name) => [name, supplied[name]]));
  for (const name of ["DB_HOST", "DB_USER", "DB_PASSWORD"]) {
    if (!Object.hasOwn(values, name) || (name !== "DB_PASSWORD" && !values[name].trim())) {
      throw new Error("The connect file is missing " + name + ". Ask CJ for connect-crm.txt or member.env.");
    }
  }
  if (!values.DB_NAME?.trim() && !values.DB_NAME_CRM?.trim()) {
    throw new Error("The connect file is missing DB_NAME or DB_NAME_CRM.");
  }
  if (!values.ERP_INTERNAL_KEY?.trim()) throw new Error("The connect file is missing ERP_INTERNAL_KEY. Ask CJ for the shared ERP key.");
  const config = resolveConfiguration({}, values);
  const target = fs.existsSync(ROOT_ENV_FILE) ? ROOT_ENV_FILE : MODULE_ENV_FILE;
  const current = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : "";
  const existing = dotenv.parse(current);
  const updates = {
    ...values,
    DB_HOST: config.db.host, DB_PORT: String(config.db.port), DB_USER: config.db.user, DB_PASSWORD: config.db.password,
    DB_NAME: config.baseName, DB_NAME_CRM: config.baseName, DB_SUFFIX: config.suffix,
    PORT: String(config.port), PORT_CRM: String(config.port), BIND_HOST: config.bindHost,
    DB_SYNC_ON_START: String(config.syncOnStart), ERP_URL_ERP: config.accountingUrl, ERP_API_URL: config.accountingApiUrl,
    SESSION_SECRET: values.SESSION_SECRET || existing.SESSION_SECRET || crypto.randomBytes(32).toString("base64url")
  };
  const next = mergeEnvSettings(current, updates);
  fs.writeFileSync(target, next, "utf8");
  return target;
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirectRun) {
  try {
    const [action = "check", filename] = process.argv.slice(2);
    if (action === "import") {
      const target = importConnection(filename);
      console.log("Customer Logs settings saved to " + target + ".");
      console.log("Restart Customer Logs, then run: npm run lan -- check");
    } else if (action === "check") {
      console.log("Customer Logs -> DJ's ERP host");
      console.log("Database: " + configuration.db.host + ":" + configuration.db.port + " / " + configuration.db.database);
      console.log("Accounting: " + configuration.accountingUrl);
      const results = await checkConnections();
      for (const result of results) {
        console.log((result.ok ? "OK    " : "FAIL  ") + result.label + (result.detail ? " - " + result.detail : ""));
      }
      process.exitCode = results.every((result) => result.ok) ? 0 : 1;
      if (!process.exitCode) console.log("Ready. Start Customer Logs and give your Wi-Fi IPv4 address to CJ for Enterprise Overview.");
    } else if (["help", "--help", "-h"].includes(action)) {
      console.log('npm run lan -- import "C:\\path\\connect-crm.txt"');
      console.log("npm run lan -- check");
    } else {
      throw new Error("Unknown LAN command. Use check, import, or help.");
    }
  } catch (error) {
    console.error("FAIL  " + (error.safeMessage || error.message));
    process.exitCode = 1;
  }
}
