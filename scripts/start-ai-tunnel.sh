#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
AI_DIR="$ROOT_DIR/apps/ai-service"
PORT="${PORT:-8000}"

if ! command -v cloudflared >/dev/null 2>&1; then
  echo "❌ Chưa cài đặt cloudflared."
  echo "   Hãy cài trên macOS bằng lệnh: brew install cloudflared"
  exit 1
fi

# Nạp biến môi trường từ apps/ai-service/.env nếu tồn tại (không in giá trị secret ra màn hình)
if [[ -f "$AI_DIR/.env" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$AI_DIR/.env"
  set +a
fi

if [[ -z "${AI_PIPELINE_TOKEN:-}" ]]; then
  echo "⚠️  CẢNH BÁO: AI_PIPELINE_TOKEN đang trống khi mở public qua Cloudflare Tunnel!"
  echo "   Nên thêm AI_PIPELINE_TOKEN=<chuoi-bi-mat> vào apps/ai-service/.env và khớp với Render."
fi

# Chọn Python virtualenv nếu có (ưu tiên ./venv/bin/python3 đã cài đủ torch/onnxruntime/vietocr/rapidocr)
PYTHON_BIN="python3"
if [[ -x "$ROOT_DIR/venv/bin/python3" ]]; then
  PYTHON_BIN="$ROOT_DIR/venv/bin/python3"
elif [[ -x "$AI_DIR/.venv/bin/python3" ]]; then
  PYTHON_BIN="$AI_DIR/.venv/bin/python3"
elif [[ -x "$AI_DIR/.venv/bin/python" ]]; then
  PYTHON_BIN="$AI_DIR/.venv/bin/python"
elif [[ -x "$ROOT_DIR/.venv/bin/python3" ]]; then
  PYTHON_BIN="$ROOT_DIR/.venv/bin/python3"
elif [[ -x "$ROOT_DIR/.venv/bin/python" ]]; then
  PYTHON_BIN="$ROOT_DIR/.venv/bin/python"
fi

UVICORN_PID=""
TUNNEL_PID=""

cleanup() {
  echo ""
  echo "🛑 Đang dừng AI Service và Cloudflare Tunnel..."
  [[ -n "$TUNNEL_PID" ]] && kill "$TUNNEL_PID" 2>/dev/null || true
  [[ -n "$UVICORN_PID" ]] && kill "$UVICORN_PID" 2>/dev/null || true
  wait 2>/dev/null || true
  echo "✅ Đã dọn sạch tiến trình con."
}
trap cleanup EXIT INT TERM

echo "🚀 Khởi động EduPoint AI Service tại http://127.0.0.1:${PORT} ..."
(
  cd "$AI_DIR"
  exec "$PYTHON_BIN" -m uvicorn src.main:app --host 127.0.0.1 --port "$PORT"
) &
UVICORN_PID=$!

# Đợi ngắn để uvicorn mở cổng
sleep 2

echo "🌐 Mở Cloudflare Tunnel (nhấn Ctrl+C để dừng)..."
echo "   → Copy đường link https://...trycloudflare.com bên dưới dán vào biến AI_PIPELINE_URL trên Render"
echo "   → Sau đó đổi AI_MODE=ASSIST trên Render và bấm Restart/Manual Deploy."
echo ""

cloudflared tunnel --url "http://127.0.0.1:${PORT}" &
TUNNEL_PID=$!
wait "$TUNNEL_PID"
