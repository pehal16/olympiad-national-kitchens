// Run on the existing Timeweb relay with Node 24. No edits to the primary site.
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve4, resolve6 } from "node:dns/promises";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";

const domain = new URL("https://конструктор.постовит.рф").hostname;
const old = new URL("https://олимпиада.постовит.рф").hostname;
const source = "/etc/nginx/sites-available/olympiad-desktop-relay";
const target = "/etc/nginx/sites-enabled/olympiad-constructor-domain";
const marker = "# Managed by publish-cabinet-domain.mjs\n";
const root = "/var/lib/letsencrypt";
const cert = "/etc/letsencrypt/live/" + domain;
const api = "/api/constructor/v1/health";
const run = (bin, ...args) => execFileSync(bin, args, {
  encoding: "utf8", timeout: 120000, stdio: ["ignore", "pipe", "inherit"],
}).trim();

// Keep the installed organizer, desktop fallback, protected routes and constructor
// locations. The upstream and map definitions are shared, never duplicated.
function makeSite(text) {
  const blocks = text.match(/^server\s*\{[^]*?^\}/gm) || [];
  const [http, tls] = ["80", "443 ssl"].map((listener) => {
    const matches = blocks.filter((block) =>
      block.includes("listen " + listener + ";") && block.includes("server_name " + old + ";"));
    assert.equal(matches.length, 1, "unexpected relay listener " + listener);
    return matches[0].replaceAll(old, domain);
  });
  assert(http.includes("/.well-known/acme-challenge/") && http.includes("root " + root + ";"));
  assert(tls.includes("include /etc/nginx/constructor-olympiad.locations;"));
  assert(tls.includes(cert + "/fullchain.pem") && tls.includes(cert + "/privkey.pem"));
  assert(tls.includes("/organizer") && tls.includes("/demo-teacher/") && tls.includes("return 404;"));
  assert(!/location\s+=\s+\/\s*\{/.test(tls));
  const redirect = '    location = / { return 302 /constructor/$is_args$args; }';
  return {
    challenge: marker + http + "\n",
    full: marker + http + "\n" + tls.slice(0, -1) + redirect + "\n}\n",
  };
}

function install(content) {
  if (content === null) fs.unlinkSync(target);
  else {
    const tmp = "/etc/nginx/sites-available/.cabinet-" + process.pid;
    fs.writeFileSync(tmp, content, { flag: "wx", mode: 0o644 });
    fs.renameSync(tmp, target);
  }
  run("nginx", "-t");
  run("systemctl", "reload", "nginx");
}

function get(host, path, status = false) {
  return run("curl", "--noproxy", "*", "--max-time", "12", "-sS",
    "--resolve", host + ":443:127.0.0.1",
    ...(status ? ["-o", "/dev/null", "-w", "%{http_code}"] : ["-f"]),
    "https://" + host + path);
}

async function publish() {
  assert.deepEqual(await resolve4(domain), ["94.241.170.100"], "confirm public A record");
  assert.deepEqual(await resolve6(domain).catch((e) => {
    if (e.code === "ENODATA") return [];
    throw e;
  }), [], "unexpected AAAA record");
  const baseline = fs.readFileSync(source, "utf8");
  const { challenge, full } = makeSite(baseline);
  const existing = fs.lstatSync(target, { throwIfNoEntry: false });
  assert(!existing || existing.isFile());
  const initial = existing ? fs.readFileSync(target, "utf8") : null;
  assert(!existing || initial.startsWith(marker));
  assert(!run("nginx", "-T").includes("server_name " + domain + ";") || existing);
  const previous = JSON.parse(get(old, api)).data.revision;
  assert(previous);
  try {
    if (!fs.existsSync(cert + "/fullchain.pem")) {
      assert(!initial, "review existing cabinet certificate");
      install(challenge);
      await sleep(1200);
      run("certbot", "certonly", "--webroot", "-w", root, "--non-interactive",
        "--cert-name", domain, "-d", domain);
    }
    assert(fs.readFileSync(source, "utf8") === baseline, "relay changed during activation");
    install(full);
    await sleep(1600);
    assert.equal(get(domain, "/", true), "302");
    for (const path of ["/constructor/", "/constructor/demo/", "/organizer", "/demo-teacher/"])
      assert.equal(get(domain, path, true), "200", path);
    assert.equal(get(domain, "/api/admin/session", true), "404");
    assert.equal(get(domain, "/api/constructor/v1/me", true), "401");
    for (const host of [old, domain])
      assert.equal(JSON.parse(get(host, api)).data.revision, previous);
    console.log("DOMAIN_VERIFIED", domain, previous);
  } catch (e) {
    if (fs.existsSync(target) && [challenge, full].includes(fs.readFileSync(target, "utf8")))
      install(initial);
    throw e;
  }
}

if (process.argv[2] === "--test") {
  const sample = fs.readFileSync(new URL("./relay.nginx.demo-fallback.conf", import.meta.url), "utf8")
    .replace("listen 443 ssl;", "listen 443 ssl;\n    include /etc/nginx/constructor-olympiad.locations;\n    location = /demo-teacher/ { return 200; }\n    location = /organizer { return 200; }");
  const { challenge, full } = makeSite(sample);
  assert(!challenge.includes("443 ssl") && !full.includes("upstream olympiad_public_demo {"));
  assert(full.includes("return 302 /constructor/$is_args$args;") && !full.includes(old));
  assert.throws(() => makeSite(sample.replace("listen 443 ssl;", "")));
  console.log("DOMAIN_TEMPLATE_OK");
} else if (process.argv[2] === "--publish") {
  await publish();
} else throw Error("Use --test or --publish");
