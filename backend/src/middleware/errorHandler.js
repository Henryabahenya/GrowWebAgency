export default function errorHandler(err, req, res, next) {
  const statusCode = err.statusCode || err.status || 500;
  const code = statusCode >= 500
    ? "INTERNAL_SERVER_ERROR"
    : err.code || "BAD_REQUEST";

  const message =
    statusCode >= 500 && process.env.NODE_ENV === "production"
      ? "Internal server error"
      : err.message || "Something went wrong";

  if (process.env.NODE_ENV !== "production" && err.stack) {
    console.error(err.stack);
  }

  return res.status(statusCode).json({
    success: false,
    message,
    code,
  });
}
