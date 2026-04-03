const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 3000;

function loadEnv() {
  const envPath = path.join(__dirname, ".env");
  if (!fs.existsSync(envPath)) return;

  const raw = fs.readFileSync(envPath, "utf8");
  const lines = raw.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const value = trimmed.slice(eqIndex + 1).trim();
    if (key && !process.env[key]) process.env[key] = value;
  }
}

loadEnv();

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(JSON.stringify(payload));
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk.toString();
      if (body.length > 1_000_000) {
        reject(new Error("Payload too large"));
      }
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

function serveStatic(req, res) {
  const filePath = path.join(__dirname, "index.html");
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Could not load index.html");
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(content);
  });
}

async function handleSync(req, res) {
  if (!process.env.GEMINI_API_KEY) {
    sendJson(res, 500, { error: "Missing GEMINI_API_KEY in .env" });
    return;
  }

  const rawBody = await readRequestBody(req);
  let parsedBody = {};
  try {
    parsedBody = JSON.parse(rawBody || "{}");
  } catch {
    sendJson(res, 400, { error: "Invalid JSON body" });
    return;
  }

  const ingredients = Array.isArray(parsedBody.ingredients) ? parsedBody.ingredients : [];
  if (ingredients.length < 2) {
    sendJson(res, 400, { error: "Please provide at least two ingredients" });
    return;
  }

  const prompt =
    "Create one quick recipe idea using these ingredients: " +
    ingredients.join(", ") +
    ". Keep it short and practical.";

  const geminiUrl =
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=" +
    encodeURIComponent(process.env.GEMINI_API_KEY);

  const geminiRes = await fetch(geminiUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
    }),
  });

  const geminiData = await geminiRes.json();
  if (!geminiRes.ok) {
    sendJson(res, geminiRes.status, {
      error: "Gemini request failed",
      details: geminiData,
    });
    return;
  }

  const reply =
    geminiData &&
    geminiData.candidates &&
    geminiData.candidates[0] &&
    geminiData.candidates[0].content &&
    geminiData.candidates[0].content.parts &&
    geminiData.candidates[0].content.parts[0] &&
    geminiData.candidates[0].content.parts[0].text;

  sendJson(res, 200, {
    reply: reply || "No recipe text returned by Gemini.",
  });
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "OPTIONS") {
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
      serveStatic(req, res);
      return;
    }

    if (req.method === "POST" && req.url === "/api/ingredients/sync") {
      await handleSync(req, res);
      return;
    }

    sendJson(res, 404, { error: "Not found" });
  } catch (error) {
    sendJson(res, 500, { error: "Server error", details: error.message });
  }
});

server.listen(PORT, () => {
  console.log(`Fridge Hero backend running at http://localhost:${PORT}`);
});
