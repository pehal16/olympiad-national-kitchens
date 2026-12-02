"use strict";

const http = require("node:http");
const path = require("node:path");
const { createSqliteD1 } = require("./src/sqlite-d1");

const STATIC_FILES = new Set([
  '/usability.css',
  '/demo-analytics.js',
  '/olympiad-ready.css', '/olympiad-device.js','/admin-console.css',
  '/attempt-reserve.js',
  '/story-dialogue.js','/restaurant-comic.css','/story-banquet.js','/story-banquet.css',
  '/restaurant-layout.js', '/restaurant-layout.css', '/restaurant-media.js', '/restaurant-atlas.js',
  "/", "/olympiad-story.js", "/olympiad-story.css", "/t5-photo-model.js", "/t5-photo-kitchen.js", "/t5-photo-kitchen.css", "/t5-dish-service.js", "/t5-dish-service.css", "/certificate.html", "/certificate.js", "/certificate.css", "/index.html", "/app.js", "/t2-country-match.js", "/t3-detective.js", "/t4-guest-order.js", "/t5-final-kitchen.js", "/t5-final-kitchen.css", "/styles.css", "/admin.html", "/admin.js",
  "/content-admin.html", "/content-admin.js", "/visual-demo.html",
  "/visual-demo.js", "/sw.js", "/manifest.webmanifest",
  "/brand-prof-tourism.png", "/brand-prof-2024.jpg", "/brand-gkts-shield.jpg"
]);

function isOlympiadApi(pathname) {
  return require('./src/demo-analytics').analyticsRoute(pathname) || pathname === "/api/public/olympiad" ||
    pathname === "/api/public/register" ||
    pathname === "/api/public/attempts/start" ||
    /^\/api\/public\/attempts\/[^/]+(?:\/(?:certificate|story-result|current|pulse|answer|draft|tour\/start|dish-selection|finish|integrity))?$/.test(pathname) ||
    pathname.startsWith("/api/admin/story-runs") ||
    pathname.startsWith('/api/admin/participants') ||
    pathname === "/api/admin/login" ||
    pathname === "/api/admin/session" ||
    pathname === "/api/admin/summary" ||
    pathname === "/api/admin/attempts" ||
    /^\/api\/admin\/attempts\/[^/]+(?:\/(?:certificate|protocol))?$/.test(pathname) ||
    /^\/api\/admin\/exports\/(?:csv|json)$/.test(pathname) ||
    /^\/api\/admin\/exports\/(?:csv|json)\/download$/.test(pathname) ||
    pathname.startsWith("/api/admin/content/");
}

function isOlympiadStatic(pathname) {
  return STATIC_FILES.has(pathname) ||
    pathname.startsWith("/assets/olympiad/") ||
    pathname.startsWith("/assets/runtime/") ||
    pathname.startsWith("/icons/");
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(JSON.stringify(data));
}

function createOlympiadServer(options = {}) {
  const publicApiOrigin=options.publicApiOrigin||'';
  if(publicApiOrigin&&publicApiOrigin!=='https://olympiad-gkts.pages.dev')throw new Error('Unsupported shared API origin.');
  const adminPassword = String(options.adminPassword || process.env.ADMIN_PASSWORD || "");
  const attemptIdSecret = String(options.attemptIdSecret || process.env.ATTEMPT_ID_SECRET || "");
  if (adminPassword.length < 16 || attemptIdSecret.length < 32) {
    throw new Error("ADMIN_PASSWORD (16+ characters) and ATTEMPT_ID_SECRET (32+ characters) are required.");
  }

  const dbPath = options.dbPath || process.env.OLYMPIAD_DB_PATH;
  if (!dbPath || !path.isAbsolute(dbPath)) {
    throw new Error("OLYMPIAD_DB_PATH must be an absolute path outside the public directory.");
  }
  const publicDir = path.resolve(__dirname, "public");
  const relativeToPublic = path.relative(publicDir, path.resolve(dbPath));
  if (relativeToPublic === "" || (
    !path.isAbsolute(relativeToPublic) &&
    relativeToPublic !== ".." &&
    !relativeToPublic.startsWith(`..${path.sep}`)
  )) {
    throw new Error("OLYMPIAD_DB_PATH must not be inside the public directory.");
  }

  const db = createSqliteD1(dbPath, {demoAnalytics:String(options.demoMode)==='true'});
  const { configureCloudflareStorage } = require("./src/store");
  configureCloudflareStorage({ OLYMPIAD_DEMO_MODE:options.demoMode, STORY_ENABLED:options.storyEnabled, STORY_ANYTIME_ENTRY:options.storyAnytimeEntry, DB: db, ADMIN_PASSWORD: adminPassword, ATTEMPT_ID_SECRET: attemptIdSecret });
  const { handleApi, serveStatic } = require("./server");
  const appVersion = require("./package.json").version;

  const server = http.createServer(async (req, res) => {
    let pathname;
    let url;
    try {
      url = new URL(req.url, "http://localhost");
      pathname = url.pathname;
    } catch (error) {
      sendJson(res, 400, { ok: false, message: "Некорректный адрес запроса." });
      return;
    }

    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-Frame-Options", "DENY");

    try {
      if(publicApiOrigin&&(pathname==='/api/health'||(pathname.startsWith('/api/public/')&&isOlympiadApi(pathname)))){
        await require('./src/shared-olympiad-api').relayParticipantApi(req,res,url,options.sharedApiFetch||fetch);
      }else if(require('./src/demo-analytics').analyticsRoute(pathname)){
        const webRequest=new Request(url,{method:req.method,headers:req.headers,...(!['GET','HEAD'].includes(req.method)?{body:require('node:stream').Readable.toWeb(req),duplex:'half'}:{})});
        const result=await require('./src/demo-analytics').handleDemoAnalytics(webRequest,{DB:db,OLYMPIAD_DEMO_MODE:options.demoMode});
        res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));
      }else if(publicApiOrigin&&pathname==='/admin.html'&&req.method==='GET'){
        res.writeHead(302,{Location:publicApiOrigin+'/admin.html','Cache-Control':'no-store'});res.end();
      }else if (pathname === "/api/health" && req.method === "GET") {
        sendJson(res, 200, { ok: true, appVersion, mode: "olympiad-only", storage: "sqlite", ...(String(options.demoMode)==='true'?{demonstration:true}:{}) });
      } else if (pathname.startsWith("/api/")) {
        if (!isOlympiadApi(pathname)) {
          sendJson(res, 404, { ok: false, message: "Маршрут недоступен на сервере олимпиады." });
          return;
        }
        await handleApi(req, res, url);
      } else if (isOlympiadStatic(pathname) && (req.method === "GET" || req.method === "HEAD")) {
        serveStatic(req, res, pathname);
      } else {
        sendJson(res, 404, { ok: false, message: "Страница не найдена." });
      }
    } catch (error) {
      if (!res.headersSent && !res.destroyed) {
        sendJson(res, 500, { ok: false, message: "Внутренняя ошибка сервера." });
      }
      // Keep details in server logs, never in public HTTP responses.
      console.error("Olympiad request failed", { pathname, error });
    }
  });

  server.on("close", () => db.close());
  return { server, db };
}

if (require.main === module) {
  const { server } = createOlympiadServer();
  const host = process.env.HOST || "127.0.0.1";
  const port = Number(process.env.PORT) || 3100;
  server.listen(port, host, () => {
    console.log(`Olympiad-only server listening on ${host}:${port}`);
  });
}

module.exports = { createOlympiadServer, isOlympiadApi, isOlympiadStatic };
