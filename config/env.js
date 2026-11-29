import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

export const MODULE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const WORKSPACE_ROOT = path.resolve(MODULE_ROOT, "../..");
export const MODULE_ENV_FILE = path.join(MODULE_ROOT, ".env");
export const ROOT_ENV_FILE = path.join(WORKSPACE_ROOT, ".env");

const readEnv = (filename) => fs.existsSync(filename) ? dotenv.parse(fs.readFileSync(filename, "utf8")) : {};

function pick(layers, names, fallback, allowEmpty = false) {
  for (const layer of layers) {
    for (const name of names) {
      if (layer[name] !== undefined && (allowEmpty || String(layer[name]).trim() !== "")) {
        return String(layer[name]);
      }
    }
  }
  return fallback;
}

function port(value, name) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > 65535) {
    throw new Error(name + " must be a port from 1 to 65535.");
  }
  return number;
}

function webUrl(value, name) {
  let url;
  try { url = new URL(value); } catch { throw new Error(name + " must be a full http:// or https:// URL."); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error(name + " must be an HTTP(S) URL without credentials, a query, or a fragment.");
  }
  return url.href.replace(/\/+$/, "");
}

// Shell settings win, followed by the workspace .env, then the module .env.
// Resolve aliases within each source so root member.env overrides old module-local defaults.
export function resolveConfiguration(moduleValues = {}, rootValues = {}, shellValues = {}) {
  const layers = [shellValues, rootValues, moduleValues];
  const environment = { ...moduleValues, ...rootValues, ...shellValues };
  const host = pick(layers, ["DB_HOST"], "localhost").trim().replace(/^\[|\]$/g, "");
  if (!host || /[\/\s?#]/.test(host)) throw new Error("DB_HOST must be a hostname or IP address, without http://.");
  const suffix = pick(layers, ["DB_SUFFIX"], "", true);
  if (!/^[A-Za-z0-9_]*$/.test(suffix)) throw new Error("DB_SUFFIX may contain only letters, digits, and underscores.");
  const baseName = pick(layers, ["DB_NAME_CRM", "DB_NAME"], "djs_customer_logs");
  const database = baseName + suffix;
  if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error("DB_NAME must contain only letters, digits, and underscores.");
  const db = {
    host,
    port: port(pick(layers, ["DB_PORT"], "3306"), "DB_PORT"),
    database,
    user: pick(layers, ["DB_USER"], "root"),
    password: pick(layers, ["DB_PASSWORD"], "", true)
  };
  const serverPort = port(pick(layers, ["PORT_CRM", "PORT"], "3004"), "PORT");
  const bindHost = pick(layers, ["BIND_HOST"], "0.0.0.0").trim();
  const isRemoteDatabase = !(host.toLowerCase() === "localhost" || host === "::1" || /^127(?:\.\d{1,3}){3}$/.test(host));
  const syncSetting = pick(layers, ["DB_SYNC_ON_START"], "").trim().toLowerCase();
  if (syncSetting && !["true", "false", "1", "0"].includes(syncSetting)) {
    throw new Error("DB_SYNC_ON_START must be true or false, or empty for automatic selection.");
  }
  const syncOnStart = syncSetting ? ["true", "1"].includes(syncSetting) : !isRemoteDatabase;
  const accountingLayer = layers.find((layer) => layer.ERP_URL_ERP?.trim() || layer.ERP_API_URL?.trim()) || {};
  const apiSetting = accountingLayer.ERP_API_URL?.trim() || "";
  const accountingHost = host.includes(":") ? "[" + host + "]" : host;
  const defaultAccountingUrl = "http://" + accountingHost + ":" + port(pick(layers, ["PORT_ERP"], "3000"), "PORT_ERP");
  const accountingUrl = webUrl(accountingLayer.ERP_URL_ERP?.trim() || (apiSetting ? apiSetting.replace(/\/api\/v1\/?$/, "") : defaultAccountingUrl), "ERP_URL_ERP");
  const accountingApiUrl = webUrl(apiSetting || accountingUrl + "/api/v1", "ERP_API_URL");

  Object.assign(environment, {
    DB_HOST: host, DB_PORT: String(db.port), DB_NAME: database, DB_USER: db.user,
    DB_PASSWORD: db.password, PORT: String(serverPort), BIND_HOST: bindHost,
    DB_SYNC_ON_START: String(syncOnStart), ERP_URL_ERP: accountingUrl, ERP_API_URL: accountingApiUrl
  });
  return { db, baseName, suffix, port: serverPort, bindHost, isRemoteDatabase, syncOnStart, accountingUrl, accountingApiUrl, environment };
}

// Loading from absolute paths also covers direct imports by migrate.js and the API models.
export const configuration = resolveConfiguration(readEnv(MODULE_ENV_FILE), readEnv(ROOT_ENV_FILE), { ...process.env });
for (const [name, value] of Object.entries(configuration.environment)) process.env[name] = value;
