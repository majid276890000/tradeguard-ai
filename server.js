require("dotenv").config();

const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "100kb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", (req, res) => {
  res.json({
    project: "TradeGuard AI",
    status: "Backend is running"
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`TradeGuard AI running on port ${PORT}`);
});
