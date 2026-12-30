const checks = [];

export function resetChecks() {
  checks.length = 0;
}

export function check(group, name, pass, detail = '') {
  checks.push({ group, name, pass: Boolean(pass), detail: String(detail ?? '') });
  return Boolean(pass);
}

export function allChecks() {
  return checks;
}

export function printReport({ stats, students, startedAt, accounts, notes = [] }) {
  const line = '─'.repeat(92);
  const out = [];
  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  out.push('', line, ' BÁO CÁO KIỂM TOÁN TỰ ĐỘNG — EduPoint Simulator', line);
  out.push(` Sinh viên: ${students} · Request: ${stats.total} · Thời gian: ${elapsed}s · HTTP 5xx: ${stats.serverErrors.length}`);
  out.push(` Phân bố mã HTTP: ${Object.entries(stats.byStatus).map(([k, v]) => `${k}×${v}`).join('  ')}`);
  out.push(line);
  let group = '';
  for (const c of checks) {
    if (c.group !== group) {
      group = c.group;
      out.push(`\n▌ ${group}`);
    }
    out.push(`  ${c.pass ? '✅ PASS' : '❌ FAIL'}  ${c.name}${c.detail && !c.pass ? `\n           ↳ ${c.detail}` : ''}`);
  }
  const passed = checks.filter((c) => c.pass).length;
  const failed = checks.length - passed;
  out.push('', line, ` TỔNG: ${passed}/${checks.length} PASS · ${failed} FAIL`, line);
  if (stats.serverErrors.length) {
    out.push(' Lỗi 5xx / mạng:');
    for (const e of stats.serverErrors.slice(0, 10)) out.push(`   - [${e.status}] ${e.method} ${e.path} (${e.who}) ${e.message}`);
  }
  if (notes.length) {
    out.push(' Ghi chú:');
    for (const n of notes) out.push(`   - ${n}`);
  }
  if (accounts?.length) {
    out.push('', ' Tài khoản mẫu (mật khẩu sau lần đăng nhập đầu: xem cột MK):');
    for (const a of accounts) out.push(`   ${a.role.padEnd(8)} ${a.email.padEnd(34)} MK: ${a.password}  ${a.note ? `· ${a.note}` : ''}`);
  }
  console.log(out.join('\n'));
  return { passed, failed, total: checks.length };
}
