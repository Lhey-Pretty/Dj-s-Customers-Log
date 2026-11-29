import crypto from "node:crypto";

// Other DJ's ERP modules (e.g. POS) call /api with the shared X-ERP-Key from CJ's connection settings.
export function requireErpKey(req, res, next) {
  const expected = process.env.ERP_INTERNAL_KEY || "";
  const given = String(req.get("X-ERP-Key") || "");
  if (!expected) {
    return res.status(503).json({ success: false, message: "ERP_INTERNAL_KEY is not configured. Copy it from CJ's connect-crm.txt or member.env, then restart Customer Logs." });
  }
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ success: false, message: "Missing or invalid X-ERP-Key" });
  }
  next();
}
