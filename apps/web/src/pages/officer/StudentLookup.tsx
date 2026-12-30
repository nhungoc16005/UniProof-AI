import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { EvaluationBoard } from '../../components/EvaluationBoard';

export const StudentLookup: React.FC = () => {
  const { activeTerm } = useAuth();
  const [params] = useSearchParams();
  const termId = params.get('termId') || activeTerm.id;
  const returnTo = params.get('returnTo');
  const backHref = returnTo?.startsWith('/officer/evaluations?')
    ? returnTo
    : `/officer/evaluations${termId ? `?termId=${encodeURIComponent(termId)}` : ''}`;

  return (
    <div className="space-y-4 font-sans">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <Link
            to={backHref}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D6FC2] hover:underline"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Quay lại Chấm điểm theo lớp
          </Link>
          <h1 className="text-xl font-bold font-heading text-slate-900 tracking-tight">
            Danh sách đánh giá sinh viên
          </h1>
          <p className="text-xs text-slate-500">
            Theo dõi tiến độ từng sinh viên, chốt điểm tiêu chí và gửi kết quả đã hoàn tất đến CTSV.
          </p>
        </div>
      </div>
      <EvaluationBoard />
    </div>
  );
};
