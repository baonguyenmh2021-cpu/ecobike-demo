import { useEffect, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';

interface ReportExportPanelProps {
  from: string;
  to: string;
  channel: string;
  endpointPath: string;
  filePrefix: string;
  requiredPermissions: string[];
  description: string;
}

export default function ReportExportPanel({
  from,
  to,
  channel,
  endpointPath,
  filePrefix,
  requiredPermissions,
  description,
}: ReportExportPanelProps) {
  const session = useOutletContext<AuthSession | undefined>();
  const allowed =
    session?.sessionScope === 'FULL' &&
    requiredPermissions.every((code) => session.permissions.includes(code));

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const active = useRef(true);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      controller.current?.abort();
    };
  }, []);

  async function download(format: 'xlsx' | 'pdf') {
    if (busy) return;
    setBusy(true);
    setMessage('');
    const abort = new AbortController();
    controller.current = abort;

    try {
      const q = new URLSearchParams({ format, from, to, channel });
      const origin = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');
      const response = await fetch(`${origin}${endpointPath}?${q}`, {
        credentials: 'include',
        signal: AbortSignal.any([abort.signal, AbortSignal.timeout(60000)]),
      });
      if (!response.ok) {
        const err = await response.json().catch(() => null);
        throw new Error(err?.message ?? `Không thể xuất báo cáo (${response.status}).`);
      }

      const expected =
        format === 'pdf'
          ? 'application/pdf'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      if (!response.headers.get('content-type')?.includes(expected)) {
        throw new Error('Định dạng file trả về không hợp lệ.');
      }

      const blob = await response.blob();
      if (!active.current) return;

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${filePrefix}-${from}-${to}-${channel}.${format}`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage(
        `Đã tải ${format.toUpperCase()}. Snapshot và trạng thái dữ liệu nằm trong file.`,
      );
    } catch (error) {
      if (active.current) {
        setMessage(
          error instanceof Error ? error.message : 'Không thể xuất báo cáo.',
        );
      }
    } finally {
      if (active.current) setBusy(false);
    }
  }

  if (!allowed) return null;

  return (
    <section className="management-section" aria-label="Xuất báo cáo">
      <h2>Xuất báo cáo</h2>
      <p>{description}</p>
      <div className="report-export-actions">
        <button
          type="button"
          className="primary-button"
          disabled={busy}
          onClick={() => download('xlsx')}
        >
          Tải Excel
        </button>
        <button
          type="button"
          className="primary-button"
          disabled={busy}
          onClick={() => download('pdf')}
        >
          Tải PDF
        </button>
      </div>
      <p role="status" aria-live="polite">
        {busy ? 'Đang tạo file…' : message}
      </p>
    </section>
  );
}
