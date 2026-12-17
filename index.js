const express = require("express");
const { resolve } = require("node:path");
const { openDatabase } = require("./database");
const { accounts } = require("./accounts");
const { matches } = require("./matches");
const { ratings } = require("./ratings");

const app = express();
const db = openDatabase(
  process.env.MATCHDAY_DB || resolve(__dirname, "matchday.sqlite"),
);
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  // Browser forms from other origins cannot send JSON without a CORS preflight.
  if (!["GET", "HEAD"].includes(req.method) && !req.is("application/json")) {
    return res.status(415).json({ error: "JSON veri gönderin." });
  }
  next();
});
app.use("/api", express.json(), (req, res, next) => {
  if (
    !["GET", "HEAD"].includes(req.method) &&
    (!req.body || Array.isArray(req.body))
  ) {
    return res.status(400).json({ error: "Bir JSON nesnesi gönderin." });
  }
  next();
});
const requireUser = accounts(app, db);
matches(app, db, requireUser);
ratings(app, db, requireUser);
app.use(express.static(resolve(__dirname, "public")));
app.use("/api", (req, res) =>
  res.status(404).json({ error: "Adres bulunamadı." }),
);
app.use((error, req, res, next) => {
  if (error.status >= 400 && error.status < 500) {
    return res
      .status(error.status)
      .json({ error: error.publicMessage || "Geçersiz istek." });
  }
  console.error(error);
  res.status(500).json({ error: "Sunucu hatası." });
});

const port = process.env.PORT || 3000;
const host = process.env.HOST || "127.0.0.1";
app.listen(port, host, () => console.log(`MatchDay http://localhost:${port}`));
