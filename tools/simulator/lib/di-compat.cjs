// Tương thích DI (chỉ nằm trong tools/simulator, KHÔNG sửa apps/backend).
//
// Lỗi của dự án gốc: EvidenceProcessingWorker khai báo `mockAdapter: AiMockAdapter = new AiMockAdapter()`
// ở tham số thứ 3 của constructor. TypeScript phát ra metadata design:paramtypes gồm 3 kiểu, nên Nest cố inject
// AiMockAdapter nhưng EvidenceModule không có provider này => backend KHÔNG khởi động được.
// Preload này cắt tham số kiểu AiMockAdapter khỏi metadata để Nest dùng giá trị mặc định `new AiMockAdapter()`.
const path = require('node:path');

if (process.env.SIM_NO_DI_PATCH !== '1') {
  const backendDir = process.env.SIM_BACKEND_DIR;
  require(path.join(backendDir, 'node_modules', 'reflect-metadata'));
  const original = Reflect.metadata;
  Reflect.metadata = function patchedMetadata(key, value) {
    if (key === 'design:paramtypes' && Array.isArray(value) && value.length && value[value.length - 1]?.name === 'AiMockAdapter') {
      value = value.slice(0, -1);
    }
    return original.call(this, key, value);
  };
}
