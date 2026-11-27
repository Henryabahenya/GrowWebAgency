const ALLOWED_PAYMENT_FIELDS = new Set(["amount", "provider", "reference"]);

export function validatePaymentPayload(req, res, next) {
  const payload = req.body;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return res.status(400).json({ success: false, message: "Invalid payment payload", code: "BAD_REQUEST" });
  }

  if (Object.keys(payload).some((field) => !ALLOWED_PAYMENT_FIELDS.has(field))) {
    return res.status(400).json({ success: false, message: "Unsupported payment field", code: "BAD_REQUEST" });
  }

  const { amount, provider, reference } = payload;
  if (
    typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0 ||
    Math.round(amount * 100) !== amount * 100 ||
    typeof provider !== "string" || !provider.trim() || provider.trim().length > 80 ||
    typeof reference !== "string" || !reference.trim() || reference.trim().length > 160
  ) {
    return res.status(400).json({ success: false, message: "Invalid payment details", code: "BAD_REQUEST" });
  }

  // Only this admin-only validation middleware creates the trusted payment object.
  req.payment = {
    amount: Math.round(amount * 100) / 100,
    provider: provider.trim(),
    reference: reference.trim(),
  };
  return next();
}
