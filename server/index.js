import { requestUrl } from "./http-boundary.js";
import { CATALOG_PROTOCOL } from "../public/config/exercise-library.js";
import { SESSION_ID, SET_ID, UUID } from "../public/lib/entity-contract.js";
import { createReadStream, existsSync, realpathSync } from "node:fs";
import { stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createGymDatabase } from "./db.js";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicRoot = path.resolve(projectRoot, process.env.STATIC_DIR || "public");
const compatibilityRoot = process.env.GYM_COMPAT_SHELL === "1" ? path.join(publicRoot, "compat") : publicRoot;
if (compatibilityRoot !== publicRoot && !existsSync(path.join(compatibilityRoot, "sw.js"))) {
  throw new Error("Compatible PWA entry points are missing");
}
const legacyRoot = path.join(projectRoot, "legacy-static");
const hasLegacyShell = existsSync(path.join(legacyRoot, "index.html")) &&
  existsSync(path.join(legacyRoot, "sw.js"));
const databasePath = path.resolve(
  process.env.DATABASE_PATH || path.join(projectRoot, "data/gym_app_working.sqlite")
);
const databaseLocation = existsSync(databasePath) ? realpathSync(databasePath) : databasePath;
const staticRoots = [publicRoot,legacyRoot,path.join(projectRoot,"public"),path.join(projectRoot,"dist")];
if (staticRoots.filter(existsSync).some(root=>databaseLocation.startsWith(realpathSync(root)+path.sep))) {
  throw new Error("Gym SQLite must be outside the static trees");
}
const port = Number(process.env.PORT || 5173);
const host = "127.0.0.1";
const publicOrigin = `http://${host}:${port}`;
const secureCookies =
  process.env.COOKIE_SECURE === "false" ? false : publicOrigin.startsWith("https://");
const sessionCookieName = secureCookies ? "__Host-gym_session" : "gym_session";
const v2Writes = process.env.GYM_SYNC_V2_WRITES === "1";
const uuidEnabled = v2Writes && process.env.GYM_UUID_CREATION === "1";
const pullMode = process.env.GYM_PULL_MODE || "off";
if (!["off","version"].includes(pullMode)) throw new Error("Invalid GYM_PULL_MODE");
const gymDatabase = createGymDatabase(databasePath, { v2Writes, uuidEnabled, pullMode });
const calculatedE1rm = () => null;

const mimeTypes = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".png", "image/png"],
  [".webp", "image/webp"],
  [".jpeg", "image/jpeg"],
  [".jpg", "image/jpeg"],
  [".json", "application/json; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".webmanifest", "application/manifest+json; charset=utf-8"],
  [".txt", "text/plain; charset=utf-8"]
]);

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow"
  });
  response.end(JSON.stringify(payload));
}

function sendRedirect(response, location) {
  response.writeHead(303, {
    Location: location,
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow"
  });
  response.end();
}

function parseCookies(request) {
  const cookies = {};
  for (const part of String(request.headers.cookie || "").split(";")) {
    const separator = part.indexOf("=");
    if (separator < 1) continue;
    const name = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    try {
      cookies[name] = decodeURIComponent(value);
    } catch {
      cookies[name] = value;
    }
  }
  return cookies;
}

function sessionCookie(sessionToken) {
  const attributes = [
    `${sessionCookieName}=${encodeURIComponent(sessionToken)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    "Max-Age=7776000"
  ];
  if (secureCookies) attributes.push("Secure");
  return attributes.join("; ");
}

function expiredSessionCookie() {
  const attributes = [
    `${sessionCookieName}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    "Max-Age=0"
  ];
  if (secureCookies) attributes.push("Secure");
  return attributes.join("; ");
}

function validOrigin(request) {
  return request.headers.origin === publicOrigin;
}

function hasJsonContentType(request) {
  return String(request.headers["content-type"] || "")
    .split(";", 1)[0]
    .trim()
    .toLowerCase() === "application/json";
}

function isDirectLoopback(request) {
  const address = request.socket.remoteAddress;
  return (
    !request.headers["x-forwarded-for"] &&
    (address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1")
  );
}

function isPublicAsset(pathname) {
  return (
    pathname === "/manifest.webmanifest" ||
    pathname === "/robots.txt" ||
    pathname === "/auth/login.css" ||
    pathname === "/auth/login.js" ||
    pathname.startsWith("/icons/") ||
    /^\/assets\/[0-9a-f]{20}\/(?:icons\/[a-z0-9.-]+|auth\/login\.(?:css|js)|manifest\.webmanifest)$/.test(pathname)
  );
}

function acceptsHtml(request) {
  return String(request.headers.accept || "").includes("text/html");
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 2_000_000) {
      throw new Error("Request body is too large");
    }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

async function staticFile(root, pathname) {
  const filePath = path.resolve(root, `.${pathname}`);
  if (!filePath.startsWith(root + path.sep)) return null;
  try {
    return (await stat(filePath)).isFile() ? filePath : null;
  } catch (error) {
    if (!["ENOENT", "ENOTDIR"].includes(error.code)) throw error;
    return null;
  }
}

async function serveStatic(requestPath, request, response) {
  const pathname = requestPath === "/" ? "/index.html" : requestPath;
  const immutable = pathname.startsWith("/assets/");
  const legacyShell = !immutable && hasLegacyShell && gymDatabase.legacyWritesAllowed();
  let filePath = legacyShell ? await staticFile(legacyRoot, pathname) : null;
  filePath ??= await staticFile(immutable ? publicRoot : compatibilityRoot, pathname);
  if (!filePath && hasLegacyShell && !legacyShell && !immutable &&
    pathname !== "/index.html" && pathname !== "/sw.js") {
    filePath = await staticFile(legacyRoot, pathname);
  }
  if (!filePath && !immutable && !path.extname(pathname) && acceptsHtml(request) &&
    !/^\/(api|auth|sso)(\/|$)/.test(pathname)) {
    filePath = await staticFile(legacyShell ? legacyRoot : compatibilityRoot, "/index.html");
  }
  if (!filePath) {
    sendJson(response, 404, { error: "Asset not found" });
    return;
  }

  const extension = path.extname(filePath);
  const noCache = !immutable && (extension === ".html" || path.basename(filePath) === "sw.js");
  response.writeHead(200, {
    "Content-Type": mimeTypes.get(extension) || "application/octet-stream",
    "Cache-Control": noCache ? "no-cache" : immutable ? "private, max-age=31536000, immutable" : "public, max-age=300",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow"
  });
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  const stream = createReadStream(filePath);
  stream.once("error",()=>response.destroy());
  stream.pipe(response);
}

const server = http.createServer(async (request, response) => {
  let phase = "request";
  try {
    if (!isDirectLoopback(request) || request.headers.host !== new URL(publicOrigin).host) {
      sendJson(response, 403, { error: "Local loopback access only" });
      return;
    }
    const url = requestUrl(request,publicOrigin);
    phase = "auth";
    const shared = false;
    let authSession = gymDatabase.getAuthSession(parseCookies(request)[sessionCookieName]);
    // Start an isolated browser session only from a local page navigation.
    // Existing origin and CSRF checks still apply to state-changing requests.
    const site = request.headers["sec-fetch-site"];
    if (!authSession && request.method === "GET" && url.pathname === "/" &&
        request.headers["sec-fetch-mode"] === "navigate" &&
        (site === "none" || site === "same-origin")) {
      const session = gymDatabase.createAuthSession("local", request.headers["user-agent"] || "");
      response.setHeader("Set-Cookie", sessionCookie(session.sessionToken));
      authSession = gymDatabase.getAuthSession(session.sessionToken);
    }
    phase = "route";

    if (
      request.method === "GET" &&
      url.pathname === "/api/health" &&
      (isDirectLoopback(request) || authSession)
    ) {
      sendJson(response, 200, gymDatabase.getHealth());
      return;
    }

    if (request.method === "GET" && url.pathname === "/auth/status") {
      if (!authSession) {
        sendJson(response, 401, { authenticated: false });
        return;
      }
      sendJson(response, 200, {
        authenticated: true,
        username: authSession.username,
        csrf_token: gymDatabase.issueCsrfToken(authSession.session_id_hash),
        mode: shared ? "gins" : "local"
      });
      return;
    }

    if (request.method === "POST" && url.pathname === "/auth/logout") {
      if (
        !authSession ||
        !validOrigin(request) ||
        !gymDatabase.verifyCsrfToken(authSession, request.headers["x-csrf-token"])
      ) {
        sendJson(response, 403, { error: "Invalid authentication request" });
        return;
      }
      gymDatabase.revokeAuthSession(authSession.session_id_hash);
      response.setHeader("Set-Cookie", expiredSessionCookie());
      sendJson(response, 200, { authenticated: false, scope: shared ? "gym" : "local" });
      return;
    }

    if (["GET", "HEAD"].includes(request.method) && url.pathname === "/login") {
      sendRedirect(response, "/");
      return;
    }

    if (["GET", "HEAD"].includes(request.method) && isPublicAsset(url.pathname)) {
      await serveStatic(url.pathname, request, response);
      return;
    }

    if (!authSession) {
      if (["GET", "HEAD"].includes(request.method) && acceptsHtml(request)) {
        sendRedirect(response, "/");
      } else {
        sendJson(response, 401, { error: "Authentication required" });
      }
      return;
    }

    const upgrade = () => sendJson(response, 426, { code: "UPGRADE_REQUIRED", error: "Обновите Gins Gym. Локальная очередь будет сохранена." });
    if (request.method === "GET" && url.pathname === "/api/capabilities") {
      const pull = gymDatabase.pull;
      const fitnessArchive = gymDatabase.fitnessArchive(authSession.username);
      const fitnessJournal = gymDatabase.fitnessJournal(authSession.username);
      const calculation = calculatedE1rm(authSession.username);
      sendJson(response, 200, { ...gymDatabase.capabilities(),
        ...(pull ? {pull:{mode:pull.mode,version:pull.version(),...(pull.recentDelta?{recent:1}:{})}} : {}),
        ...(fitnessArchive ? {fitness_archive_version:fitnessArchive.version} : {}),
        ...(fitnessJournal ? {fitness_journal_version:fitnessJournal.version} : {}),
        ...(calculation ? {calculated_e1rm_version:calculation.version} : {}) });
      return;
    }
    if (url.pathname === "/api/v2/calculated-e1rm") {
      if (request.method !== "GET") { sendJson(response,405,{error:"Method not allowed"}); return; }
      const calculation = calculatedE1rm(authSession.username, true);
      if (!calculation) { sendJson(response,404,{error:"Calculation unavailable"}); return; }
      sendJson(response,200,calculation);
      return;
    }
    if (url.pathname === "/api/v2/fitness-journal") {
      const fitnessJournal = gymDatabase.fitnessJournal(authSession.username);
      if (!fitnessJournal) { sendJson(response,404,{error:"Historical journal unavailable"}); return; }
      if (request.method !== "GET") { sendJson(response,405,{error:"Method not allowed"}); return; }
      sendJson(response,200,fitnessJournal);
      return;
    }
    if (url.pathname === "/api/v2/fitness-archive") {
      const fitnessArchive = gymDatabase.fitnessArchive(authSession.username);
      if (!fitnessArchive) { sendJson(response,404,{error:"Archive unavailable"}); return; }
      if (request.method !== "GET") { sendJson(response,405,{error:"Method not allowed"}); return; }
      sendJson(response,200,fitnessArchive);
      return;
    }
    const catalogClient = !gymDatabase.hasExtendedCatalog || request.headers["x-gym-catalog-protocol"] === CATALOG_PROTOCOL;
    if (request.method === "GET" && url.pathname === "/api/v2/bootstrap") {
      if (!catalogClient) { upgrade(); return; }
      sendJson(response, 200, gymDatabase.bootstrapV2(url.searchParams.get("pull") === "1"));
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/v2/changes") {
      if (!catalogClient) { upgrade(); return; }
      const recent = gymDatabase.pull?.recentDelta;
      if (gymDatabase.pull?.mode !== "delta" && !(recent && url.searchParams.has("after"))) {
        sendJson(response, 404, {code:"PULL_UNAVAILABLE"});
        return;
      }
      let expected;
      try { expected = JSON.parse(url.searchParams.get("after")); } catch { /* use a full snapshot */ }
      const delta = recent ? recent(expected) : gymDatabase.pull.delta(expected);
      sendJson(response, delta.kind === "delta" ? 200 : 409, delta);
      return;
    }

    const v2History = url.pathname.match(/^\/api\/v2\/exercises\/(ex_[a-z0-9_]+)\/history$/);
    if (request.method === "GET" && v2History) {
      if (!catalogClient) { upgrade(); return; }
      sendJson(response, 200, gymDatabase.historyV2(v2History[1], {
        limit:Number(url.searchParams.get("limit") || 1),
        before:url.searchParams.get("before"),
        cursor:url.searchParams.get("cursor")
      }));
      return;
    }
    if (request.method === "POST" && ["/api/v2/sync","/api/v2/legacy-check"].includes(url.pathname)) {
      if (!validOrigin(request) || !gymDatabase.verifyCsrfToken(authSession, request.headers["x-csrf-token"])) {
        sendJson(response, 403, { error:"Invalid CSRF token" });
        return;
      }
      if (!hasJsonContentType(request)) {
        sendJson(response, 415, { error:"JSON content type is required" });
        return;
      }
      if (!v2Writes) { upgrade(); return; }
      const body = await readJson(request);
      if (url.pathname === "/api/v2/legacy-check") {
        if (body.operations?.length !== 1) throw new Error("Ожидалась одна legacy-операция");
        sendJson(response,200,gymDatabase.legacyBridge(body.operations,{dryRun:true}));
      } else {
        if (body.protocol !== 2 || typeof body.client_id !== "string" || !UUID.test(body.client_id)) throw new Error("Некорректный протокол синхронизации");
        if (body.expected_pull !== undefined && !gymDatabase.pull) {
          sendJson(response,409,{code:"PULL_REQUIRED"});
          return;
        }
        sendJson(response,200,gymDatabase.syncV2(body.operations,body.expected_pull));
      }
      return;
    }
    if (request.method === "GET" && url.pathname === "/api/bootstrap") {
      if (gymDatabase.hasExtendedCatalog || gymDatabase.hasUuid()) { upgrade(); return; }
      sendJson(response, 200, gymDatabase.getBootstrap());
      return;
    }

    const historyMatch = url.pathname.match(/^\/api\/exercises\/(ex_[a-z0-9_]+)\/history$/);
    if (request.method === "GET" && historyMatch) {
      if (gymDatabase.hasExtendedCatalog || gymDatabase.hasUuid()) { upgrade(); return; }
      sendJson(
        response,
        200,
        gymDatabase.getExerciseHistory(historyMatch[1], {
          limit: Number(url.searchParams.get("limit") || 1),
          beforeSessionId: url.searchParams.get("beforeSessionId"),
          cursor: url.searchParams.get("cursor")
        })
      );
      return;
    }

    const deleteSessionMatch = url.pathname.match(
      /^\/api\/sessions\/([^/]+)$/
    );
    if (request.method === "DELETE" && deleteSessionMatch && SESSION_ID.test(deleteSessionMatch[1])) {
      if (
        !validOrigin(request) ||
        !gymDatabase.verifyCsrfToken(authSession, request.headers["x-csrf-token"])
      ) {
        sendJson(response, 403, { error: "Invalid CSRF token" });
        return;
      }
      if (!gymDatabase.legacyWritesAllowed()) { upgrade(); return; }
      sendJson(
        response,
        200,
        gymDatabase.deleteWorkoutSession(deleteSessionMatch[1])
      );
      return;
    }

    const deleteSetMatch = url.pathname.match(
      /^\/api\/sets\/([^/]+)$/
    );
    if (request.method === "DELETE" && deleteSetMatch && SET_ID.test(deleteSetMatch[1])) {
      if (
        !validOrigin(request) ||
        !gymDatabase.verifyCsrfToken(authSession, request.headers["x-csrf-token"])
      ) {
        sendJson(response, 403, { error: "Invalid CSRF token" });
        return;
      }
      if (!gymDatabase.legacyWritesAllowed()) { upgrade(); return; }
      sendJson(response, 200, gymDatabase.deleteWorkoutSet(deleteSetMatch[1]));
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/sync") {
      if (
        !validOrigin(request) ||
        !gymDatabase.verifyCsrfToken(authSession, request.headers["x-csrf-token"])
      ) {
        sendJson(response, 403, { error: "Invalid CSRF token" });
        return;
      }
      if (!hasJsonContentType(request)) {
        sendJson(response, 415, { error: "JSON content type is required" });
        return;
      }
      const body = await readJson(request);
      sendJson(response, 200, gymDatabase.sync(body.operations));
      return;
    }

    if (!["GET", "HEAD"].includes(request.method)) {
      sendJson(response, 405, { error: "Method not allowed" });
      return;
    }

    await serveStatic(url.pathname, request, response);
  } catch (error) {
    if (response.headersSent) { response.destroy(); return; }
    if (phase === "request") { sendJson(response,400,{error:"Invalid HTTP request"}); return; }
    if (phase === "auth" || String(error.code || "").startsWith("ERR_SQLITE")) {
      console.error("Gym storage unavailable",error.code || error.name);
      sendJson(response,503,{error:"Gym storage unavailable"});
      return;
    }
    if (error.protocolCode !== "PULL_REQUIRED") console.error(error);
    sendJson(response, error.status || 400, { error: error.message || "Request failed", ...(error.protocolCode ? {code:error.protocolCode} : {}) });
  }
});

server.listen(port, host, () => {
  console.log(`Gym 0.3.0 is running at http://${host}:${port}`);

});

function shutdown() {
  server.close(() => {
    gymDatabase.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
