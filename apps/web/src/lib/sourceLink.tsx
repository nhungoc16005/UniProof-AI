import React from 'react';

const URL_REGEX = /(https?:\/\/[^\s)]+)/i;

export function renderGroundingSource(source?: string | null): React.ReactNode {
  const trimmed = source?.trim();
  if (!trimmed) return null;

  const match = trimmed.match(URL_REGEX);
  if (match) {
    const url = match[1];
    const label = trimmed === url ? 'Xem nguồn' : trimmed.replace(url, '').trim().replace(/[:\-–]+$/, '').trim() || 'Xem nguồn';
    return (
      <>
        {' '}
        (Nguồn:{' '}
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="underline font-medium text-[#1D6FC2] hover:text-[#175A9E]"
        >
          {label}
        </a>
        )
      </>
    );
  }

  return <> (Nguồn: {trimmed})</>;
}
