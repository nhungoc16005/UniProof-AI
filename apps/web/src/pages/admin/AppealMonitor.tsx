import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { apiClient } from '../../lib/apiClient';
import type { Appeal } from '../../types';

const labels = {
  PENDING: 'Chờ Khoa xét',
  REGRADING: 'Cần chấm lại',
  GRADED: 'Chờ Khoa gửi',
  SENT: 'Chờ CTSV công bố',
  REPUBLISHED: 'Đã công bố lại',
  REJECTED: 'Đã bác',
};
const blocks = (a: Appeal) => !!a.stage && !['REPUBLISHED', 'REJECTED'].includes(a.stage);

export function AppealMonitor() {
  const [params] = useSearchParams();
  const { activeTerm } = useAuth();
  const termId = params.get('termId') || activeTerm.id;
  return <Monitor key={termId} termId={termId} />;
}

function Monitor({ termId }: { termId: string }) {
  const [rows, setRows] = useState<Appeal[]>();
  const [faculty, filter] = useState('');
  const [stage, select] = useState('');
  const [notice, show] = useState('');
  const [page, go] = useState(1);
  const [version, refresh] = useState(0);
  useEffect(() => {
    let live = true;
    setRows(undefined);
    show('');
    apiClient
      .appealHistory(termId)
      .then((all) => {
        if (live) setRows(all);
      })
      .catch(() => {
        if (live) show('Không tải được thống kê. Hãy thử lại.');
      });
    return () => {
      live = false;
    };
  }, [termId, version]);
  const faculties = [...new Set(rows?.map((a) => a.facultyName || 'Chưa phân Khoa'))];
  const scoped = (rows || []).filter((a) => !faculty || (a.facultyName || 'Chưa phân Khoa') === faculty);
  const filtered = scoped.filter((a) => !stage || (stage === 'BLOCKED' ? blocks(a) : a.stage === stage));
  const count = scoped.filter(blocks).length;
  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">Giám sát phúc khảo</h1>
        <Link className="text-blue-700" to={'/admin/results?termId=' + termId}>
          Tiếp nhận và công bố →
        </Link>
        <button
          onClick={() => {
            go(1);
            refresh(version + 1);
          }}
        >
          Làm mới
        </button>
      </header>
      {notice && <p role="status">{notice}</p>}
      {!rows ? (
        !notice && <p>Đang tải đơn…</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-3 items-center">
            <select
              aria-label="Khoa"
              className="border rounded-lg p-2 max-w-full"
              value={faculty}
              onChange={(e) => {
                filter(e.target.value);
                go(1);
              }}
            >
              <option value="">Toàn trường</option>
              {faculties.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
            <button
              className="rounded-lg border p-2"
              onClick={() => {
                select('');
                go(1);
              }}
            >
              Tất cả ({scoped.length})
            </button>
            <button
              className="rounded-lg bg-amber-50 text-amber-900 p-2"
              onClick={() => {
                select('BLOCKED');
                go(1);
              }}
            >
              {count} đơn đang chặn đóng kỳ
            </button>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
            {Object.entries(labels).map(([k, v]) => (
              <button
                key={k}
                aria-pressed={stage === k}
                className={
                  'flex justify-between rounded-lg border p-3 text-sm ' +
                  (stage === k ? 'bg-blue-100' : 'bg-white')
                }
                onClick={() => {
                  select(k);
                  go(1);
                }}
              >
                {v}
                <strong>{scoped.filter((a) => a.stage === k).length}</strong>
              </button>
            ))}
          </div>
          {!filtered.length && <p>Không có đơn phù hợp.</p>}
          {filtered.slice((page - 1) * 20, page * 20).map((a) => (
            <details key={a.id} className="rounded-xl border bg-white p-4 text-sm">
              <summary className="cursor-pointer font-semibold">
                {a.student?.studentCode} · {a.student?.fullName} · {a.facultyName} · Mục {a.criterion?.code} ·{' '}
                {labels[a.stage!]}
              </summary>
              <div className="space-y-2 pt-3 break-words">
                <p>
                  {a.classCode} · {new Date(a.createdAt!).toLocaleString('vi-VN')} · Bản{' '}
                  {a.publicationRevision} · {a.publishedScore} điểm
                </p>
                <p>{a.content}</p>
                {a.attachments?.map((f) => (
                  <button
                    className="block text-blue-700"
                    key={f.id}
                    onClick={() =>
                      apiClient.downloadAppealFile(a.id, f).catch(() => show('Không tải được tệp'))
                    }
                  >
                    Tải {f.name}
                  </button>
                ))}
                {a.resolvedAt && (
                  <p>
                    {a.resolver?.fullName} · {new Date(a.resolvedAt).toLocaleString('vi-VN')} ·{' '}
                    {a.resolutionNote}
                  </p>
                )}
                {a.comparison && (
                  <p>
                    Bản {a.comparison.revision} · {a.comparison.score} điểm
                  </p>
                )}
                {a.status === 'PENDING' && (
                  <button
                    className="rounded-lg border p-2"
                    onClick={async () => {
                      try {
                        const result = await apiClient.remindAppeal(a.id);
                        show(result.count ? 'Đã nhắc Khoa xem xét.' : 'Đã gửi nhắc trước đó.');
                      } catch {
                        show('Không gửi được nhắc nhở. Tải lại danh sách để kiểm tra trạng thái.');
                      }
                    }}
                  >
                    Nhắc Khoa xem xét
                  </button>
                )}
              </div>
            </details>
          ))}
          {filtered.length > 20 && (
            <div className="flex gap-4">
              <button disabled={page === 1} onClick={() => go(page - 1)}>
                Trước
              </button>
              Trang {page}/{Math.ceil(filtered.length / 20)}
              <button disabled={page * 20 >= filtered.length} onClick={() => go(page + 1)}>
                Sau
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
