import React from 'react';

export default function Pagination({ total = 0, page = 0, pageSize = 10, onPageChange }) {
  if (total <= pageSize) return null;

  const start = page * pageSize + 1;
  const end = Math.min(total, page * pageSize + pageSize);
  const hasPrev = page > 0;
  const hasNext = (page + 1) * pageSize < total;

  return (
    <div className="rw sp mt">
      <small>
        Showing {start} to {end} of {total}
      </small>
      <span className="rw">
        <button
          className="bt s"
          disabled={!hasPrev}
          onClick={() => onPageChange(page - 1)}
        >
          Previous
        </button>
        <button
          className="bt s"
          disabled={!hasNext}
          onClick={() => onPageChange(page + 1)}
        >
          Next
        </button>
      </span>
    </div>
  );
}
