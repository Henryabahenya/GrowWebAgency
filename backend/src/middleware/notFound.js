export default function notFound(req, res) {
  return res.status(404).json({
    success: false,
    message: "Route not found",
    code: "NOT_FOUND",
  });
}
